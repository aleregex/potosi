import { describe, expect, it } from "vitest";
import { activityText } from "./activity";
import { TEST_USDC, TEST_USDC_CAP, bondsFor, deskQuote, leastBonds, mostToSpend, type DeskTerms } from "./desk";
import { earnedSinceArrival } from "./earned";
import type { ErrorName } from "./errors";
import { MockClient } from "./mock/client";
import { DESK_STOCK, FAUCET_AMOUNT, INITIAL_NAV, MockWorld } from "./mock/world";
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

  it("sells at each limit, and says which one is passed first", () => {
    // Exactly the last bonds, exactly the least accepted, exactly all the USDC.
    expect(deskQuote(terms({ stock: SCALE }), INITIAL_NAV)).toBe(SCALE);
    expect(deskQuote(terms(), INITIAL_NAV, SCALE)).toBe(SCALE);
    expect(deskQuote(terms({ usdc: INITIAL_NAV }), INITIAL_NAV)).toBe(SCALE);
    // The smallest part of a bond.
    expect(deskQuote(terms(), 2n)).toBe(1n);
    // What the last bonds cost, when it is no whole number, is rounded so that they still pay for no more than there are.
    expect(mostToSpend(terms({ stock: 1n }))).toBe(1n);
    expect(mostToSpend(terms({ usdc: 10n * INITIAL_NAV, stock: units(10) }))).toBe(10n * INITIAL_NAV);
    expect(leastBonds(9_999n)).toBe(9_989n);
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

describe("what moves in the simulated world", () => {
  /** The first official value, 1.0850000, with what it earned in the hour since. */
  const VALUE = 10_850_036n;
  const OTHER = "another visitor";
  const at = (world: MockWorld, account: string) => ({ usdc: world.desk(account).usdc, bonds: world.balances(account).bond, stock: world.desk(account).stock });

  it("takes from the buyer exactly what was paid and from the desk exactly the bonds, and touches nobody else", () => {
    const world = new MockWorld();
    world.usdcFaucet(ME, units(1_000));
    world.usdcFaucet(OTHER, units(300));
    expect(world.desk(ME).price).toBe(VALUE);

    // 100 / 1.0850036 is 92.165592814…: rounded down.
    expect(world.buyBonds(ME, ME, units(100), 921_655_928n)).toEqual({ buyer: ME, usdc: units(100), bonds: 921_655_928n, time: world.now(), hash: "sim-buy-1", simulated: true, explorerUrl: null });
    expect(at(world, ME)).toEqual({ usdc: units(900), bonds: 921_655_928n, stock: units(100_000) - 921_655_928n });
    expect(at(world, OTHER)).toEqual({ usdc: units(300), bonds: 0n, stock: units(100_000) - 921_655_928n });

    // The numbers go on across gifts, so that no two operations share a hash.
    world.faucet(OTHER, units(5));
    const second = world.buyBonds(OTHER, OTHER, VALUE + 1n, 0n);
    expect(second).toMatchObject({ bonds: SCALE, hash: "sim-buy-3" });
    expect(at(world, OTHER)).toEqual({ usdc: units(300) - (VALUE + 1n), bonds: units(6), stock: units(99_999) - 921_655_928n });
    expect(at(world, ME)).toEqual({ usdc: units(900), bonds: 921_655_928n, stock: units(99_999) - 921_655_928n });
    expect(world.grantsTo(ME)).toEqual([{ account: ME, amount: 921_655_928n, paid: units(100), time: world.now(), hash: "sim-buy-1", after: 0 }]);
    expect(world.grantsTo(OTHER).map(({ amount, paid, hash }) => ({ amount, paid, hash }))).toEqual([
      { amount: units(5), paid: null, hash: "sim-faucet-2" },
      { amount: SCALE, paid: VALUE + 1n, hash: "sim-buy-3" },
    ]);
  });

  it("sells for everything the buyer has, and for not one unit more", () => {
    const world = new MockWorld();
    world.usdcFaucet(ME, units(10));
    expect(() => world.buyBonds(ME, ME, units(10) + 1n, 0n)).toThrow(expect.objectContaining({ errorName: "InsufficientBalance" }));
    world.buyBonds(ME, ME, units(10), 0n);
    expect(world.desk(ME).usdc).toBe(0n);
    expect(() => world.buyBonds(ME, ME, SCALE, 0n)).toThrow(expect.objectContaining({ errorName: "InsufficientBalance" }));
  });

  it("gives test USDC up to exactly the cap, which counts what was spent, and each account has its own", () => {
    const world = new MockWorld();
    const refused = (account: string, amount: bigint) => expect(() => world.usdcFaucet(account, amount)).toThrow(expect.objectContaining({ errorName: "FaucetCapReached" }));
    refused(ME, TEST_USDC_CAP + 1n);
    world.usdcFaucet(ME, units(4_000));
    world.buyBonds(ME, ME, units(1_500), 0n);
    refused(ME, units(6_000) + 1n);
    expect(world.desk(ME).usdc).toBe(units(2_500));
    world.usdcFaucet(ME, units(6_000));
    expect(world.desk(ME).usdc).toBe(units(8_500));
    refused(ME, 1n);
    world.usdcFaucet(OTHER, TEST_USDC_CAP);
    expect(world.desk(OTHER).usdc).toBe(TEST_USDC_CAP);
  });

  it("keeps the bond faucet's own cap to the unit, whatever was bought", () => {
    const world = new MockWorld();
    world.usdcFaucet(ME, units(1_000));
    world.buyBonds(ME, ME, units(1_000), 0n);
    world.faucet(ME, FAUCET_AMOUNT - 1n);
    expect(() => world.faucet(ME, 2n)).toThrow(expect.objectContaining({ errorName: "FaucetCapReached" }));
    world.faucet(ME, 1n);
    expect(world.balances(ME).bond).toBe(FAUCET_AMOUNT + 9_216_559_281n);
  });

  it("asks at the desk for the signature of the buyer", () => {
    const world = new MockWorld();
    world.usdcFaucet(ME, units(10));
    expect(() => world.buyBonds(OTHER, ME, SCALE, 0n)).toThrow(expect.objectContaining({ errorName: "NotAuthorized" }));
    expect(at(world, ME)).toEqual({ usdc: units(10), bonds: 0n, stock: DESK_STOCK });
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
