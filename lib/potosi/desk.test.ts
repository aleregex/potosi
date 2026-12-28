import { describe, expect, it } from "vitest";
import { activityText } from "./activity";
import { TEST_USDC, TEST_USDC_CAP, bondsFor, deskQuote, leastBonds, mostToSpend, type DeskTerms } from "./desk";
import { earnedSinceArrival } from "./earned";
import type { ErrorName } from "./errors";
import { MockClient } from "./mock/client";
import { DESK_STOCK, INITIAL_NAV, MockWorld } from "./mock/world";
import { DAY, HOUR } from "./params";
import { TEST_WALLET_BONDS, testBondsLeft } from "./statement";
import { SCALE } from "./units";

const ME = "visitor";
const units = (whole: number) => BigInt(whole) * SCALE;
const terms = (over: Partial<DeskTerms> = {}): DeskTerms => ({ price: INITIAL_NAV, stock: units(1_000), usdc: units(500), ...over });

describe("what the desk sells for an amount", () => {
  it("rounds the bonds down, so that they never cost more than was paid", () => {
    expect(bondsFor(units(1_000), INITIAL_NAV)).toBe(9_216_589_861n);
    expect(bondsFor(10n, 3n * SCALE)).toBe(3n);
    for (const usdc of [1n, 2n, 7n, 10_849_999n, 10_850_001n, units(1_000) + 1n]) {
      const bonds = bondsFor(usdc, INITIAL_NAV);
      expect(bonds * INITIAL_NAV).toBeLessThanOrEqual(usdc * SCALE);
      expect((bonds + 1n) * INITIAL_NAV).toBeGreaterThan(usdc * SCALE);
    }
  });

  it("accepts a tenth of a percent less than what was shown", () => {
    expect(leastBonds(units(1_000))).toBe(units(999));
    expect(leastBonds(1n)).toBe(0n);
  });

  it("offers to spend what there is, or what the last bonds cost", () => {
    expect(mostToSpend(terms())).toBe(units(500));
    const short = terms({ stock: units(10) });
    expect(mostToSpend(short)).toBe(10n * INITIAL_NAV);
    expect(deskQuote(short, mostToSpend(short))).toBe(units(10));
    expect(mostToSpend(terms({ price: null }))).toBe(0n);
  });

  it.each<[ErrorName, Partial<DeskTerms>, bigint, bigint]>([
    ["InvalidAmount", {}, 0n, 0n],
    ["InvalidAmount", {}, -1n, 0n],
    ["StalePrice", { price: null }, SCALE, 0n],
    ["AmountTooSmall", {}, 1n, 0n],
    ["DeskShort", { stock: units(10) }, 10n * INITIAL_NAV + 2n, 0n],
    ["BelowMinimum", {}, INITIAL_NAV, SCALE + 1n],
    ["InsufficientBalance", {}, units(500) + 1n, 0n],
  ])("refuses with %s", (name, over, usdc, least) => {
    expect(() => deskQuote(terms(over), usdc, least)).toThrow(expect.objectContaining({ errorName: name }));
  });
});

describe("the simulated desk", () => {
  const visit = () => {
    const world = new MockWorld();
    return { world, client: new MockClient(world, ME) };
  };

  it("sells at the official value of the moment and tells it as an operation of the account", async () => {
    const { world, client } = visit();
    await client.takeTestUsdc(ME, TEST_USDC);
    const { navAccrued } = await client.price();
    expect(await client.desk(ME)).toEqual({ available: true, contract: "sim-desk", simulated: true, price: navAccrued, stock: DESK_STOCK, usdc: TEST_USDC });
    const bonds = bondsFor(units(400), navAccrued);
    const bought = await client.buyBonds(ME, units(400), bonds);
    expect(bought).toMatchObject({ buyer: ME, usdc: units(400), bonds, simulated: true, explorerUrl: null });
    expect((await client.balances(ME)).bond).toBe(bonds);
    expect(await client.desk(ME)).toMatchObject({ stock: DESK_STOCK - bonds, usdc: units(600) });
    const { items } = await client.activityOf(ME);
    expect(items).toMatchObject([{ kind: "buy", amount: bonds, other: units(400), hash: bought.hash }]);
    expect(activityText(items[0])).toBe("Bought 368.66 test bonds with 400.00 test USDC");
    // The vault did nothing, so its own list and its receipts do not have it.
    expect((await client.recentActivity(10)).items).toEqual([]);
    expect(world.history()).toEqual([]);
  });

  it("keeps purchases, gifts and operations in the order in which they happened, also after a reload", async () => {
    const { world, client } = visit();
    await client.takeTestUsdc(ME, TEST_USDC);
    await client.buyBonds(ME, units(100), 0n);
    world.faucet(ME, units(10));
    await client.deposit(ME, units(5));
    await client.buyBonds(ME, units(100), 0n);
    const again = new MockClient(MockWorld.restore(world.save())!, ME);
    for (const reader of [client, again]) expect((await reader.activityOf(ME)).items.map(({ kind }) => kind)).toEqual(["buy", "deposit", "faucet", "buy"]);
    expect(await again.desk(ME)).toEqual(await client.desk(ME));
  });

  it("does not count bought bonds against what the bond's faucet gives", async () => {
    const { world, client } = visit();
    await client.takeTestUsdc(ME, TEST_USDC_CAP);
    await client.buyBonds(ME, TEST_USDC_CAP, 0n);
    expect(testBondsLeft((await client.activityOf(ME)).items, TEST_WALLET_BONDS)).toBe(true);
    expect(() => world.faucet(ME)).not.toThrow();
  });

  it("counts what bought bonds earned since they were bought", async () => {
    const { world, client } = visit();
    await client.takeTestUsdc(ME, TEST_USDC);
    await client.buyBonds(ME, TEST_USDC, 0n);
    world.advance(2 * DAY);
    const [{ items }, history, price, { bond }] = await Promise.all([client.activityOf(ME), client.officialValues(), client.price(), client.balances(ME)]);
    expect(earnedSinceArrival(items, bond, history, price.accrual)).toBeGreaterThan(0n);
  });

  it("gives test USDC up to an amount, and no more than the cap in all", async () => {
    const { client } = visit();
    await client.takeTestUsdc(ME, TEST_USDC);
    await client.takeTestUsdc(ME, TEST_USDC);
    expect(await client.desk(ME)).toMatchObject({ usdc: TEST_USDC });
    await client.buyBonds(ME, TEST_USDC, 0n);
    await client.takeTestUsdc(ME, TEST_USDC_CAP - TEST_USDC);
    await expect(client.takeTestUsdc(ME, TEST_USDC_CAP)).rejects.toMatchObject({ errorName: "FaucetCapReached" });
  });

  it("moves nothing when it refuses", async () => {
    const { world, client } = visit();
    await client.takeTestUsdc(ME, TEST_USDC);
    const before = world.save();
    await expect(client.buyBonds(ME, TEST_USDC + 1n, 0n)).rejects.toMatchObject({ errorName: "InsufficientBalance" });
    await expect(client.buyBonds(ME, TEST_USDC, units(1_000))).rejects.toMatchObject({ errorName: "BelowMinimum" });
    await expect(client.buyBonds("somebody else", SCALE, 0n)).rejects.toMatchObject({ errorName: "NotAuthorized" });
    await expect(client.takeTestUsdc("somebody else", SCALE)).rejects.toMatchObject({ errorName: "NotAuthorized" });
    expect(() => world.usdcFaucet(ME, 0n)).toThrow(expect.objectContaining({ errorName: "InvalidAmount" }));
    expect(world.save()).toBe(before);
    world.issuerFreeze(ME);
    await expect(client.buyBonds(ME, SCALE, 0n)).rejects.toMatchObject({ errorName: "AccountFrozen" });
  });

  it("stops selling when the official value is too old, as the vault stops lending", async () => {
    const { world, client } = visit();
    await client.takeTestUsdc(ME, TEST_USDC);
    world.setReporterHalted(true);
    world.advance(96 * HOUR);
    expect(await client.desk(ME)).toMatchObject({ price: null });
    await expect(client.buyBonds(ME, SCALE, 0n)).rejects.toMatchObject({ errorName: "StalePrice" });
  });
});
