import { describe, expect, it, vi } from "vitest";
import { expectReject, prng, units, worldWithAlice } from "./__tests__/helpers";
import type { Address } from "./client";
import { PotosiError } from "./errors";
import { exitQuote, mostToExit, readExit } from "./exiting";
import { MockClient } from "./mock/client";
import { MockWorld, ORACLE_NAMES, VAULT_ADDRESS } from "./mock/world";
import { DAY } from "./params";

/*
 * By hand, as contracts/price and contracts/vault work it out. The official
 * value is 1.0850000 and an hour old:
 *   grown  10,850,000 + floor(10,850,000 x 800 x 3,600 / (10^7 x 86,400)) = 10,850,036
 *   price  ceil(10,850,036 x 10,050 / 10,000)                            = 10,904,287
 *   gross  floor(100 x 10^7 x 10^7 / 10,904,287)                         = 917,070,506
 *   out    floor(917,070,506 x 9,990 / 10,000)                           = 916,153,435
 */
const PRICE = 10_904_287n;
const GROSS = 917_070_506n;
const OUT = 916_153_435n;

const exit = (world: MockWorld, caller: Address, ptsiAmount: bigint, target: Address | null = null) =>
  world.execute(caller, { kind: "exit", caller, ptsiAmount, target });
const failAll = (world: MockWorld) => ORACLE_NAMES.forEach((name) => world.tamperOracle(name, { failing: true }));

/** alice sold 1,000 bonds, which are the whole reserve. */
function withReserve(): MockWorld {
  const world = worldWithAlice();
  world.execute("alice", { kind: "sell", user: "alice", bondAmount: units(1_000) });
  return world;
}

/** No reserve. alice owes 866 against 1,000 bonds, and carol has them. */
function withoutReserve(): MockWorld {
  const world = worldWithAlice();
  world.execute("alice", { kind: "deposit", user: "alice", amount: units(1_000) });
  world.execute("alice", { kind: "pay", user: "alice", to: "carol", amount: units(866) });
  return world;
}

describe("the emergency exit", () => {
  it("pays the bonds worked out by hand, and leaves the fee in the reserve", () => {
    const world = withReserve();
    const { bond, ptsi } = world.balances("alice");
    const supply = world.ptsiSupply();
    const { effects } = exit(world, "alice", units(100));
    expect(effects).toMatchObject({ subject: "alice", ptsiDelta: -units(100), bondDelta: OUT, fee: GROSS - OUT, feeAsset: "BOND", priceUsed: PRICE });
    expect(world.balances("alice")).toEqual({ bond: bond + OUT, ptsi: ptsi - units(100) });
    expect(world.ptsiSupply()).toBe(supply - units(100));
    expect(world.reserve()).toBe(units(1_000) - OUT);
    expect(world.health().bondsHeld).toBe(world.health().bondsExpected);
  });

  it("goes on, at the same price, when the sources are silent or lie and the normal way is refused", () => {
    const silent = withReserve();
    failAll(silent);
    const lying = withReserve();
    for (const name of ORACLE_NAMES) lying.tamperOracle(name, { multiplierBps: 10_200 });
    for (const [world, why] of [[silent, "NotEnoughOracles"], [lying, "PriceDeviation"]] as const) {
      expectReject(() => world.execute("alice", { kind: "redeem", caller: "alice", ptsiAmount: units(100) }), why);
      expect(exit(world, "alice", units(100)).effects.bondDelta).toBe(OUT);
    }
  });

  /** Whatever is reported, and however long nobody reports, a bond never costs less at the exit than at the normal redemption. */
  it("is never cheaper than the normal way, whatever is reported and however long nobody reports", () => {
    const random = prng(11);
    const world = withReserve();
    world.setReporterHalted(true);
    let both = 0;
    for (let step = 0; step < 300; step += 1) {
      world.advance(Math.floor(random() * (random() < 0.1 ? 40 : 2) * DAY) + DAY);
      const { nav } = world.price();
      world.reportNav((nav * BigInt(9_901 + Math.floor(random() * 200))) / 10_000n, world.now());
      world.advance(Math.floor(random() * 10 * DAY));
      const { price, normalPrice } = world.exitTerms();
      expect(price).toBeGreaterThan(0n);
      if (normalPrice === null) continue;
      both += 1;
      expect(price).toBeGreaterThanOrEqual(normalPrice);
    }
    expect(both).toBeGreaterThan(200);
  });

  it("refuses what the contract refuses, in its order", () => {
    const world = withReserve();
    const { ptsi } = world.balances("alice");
    expectReject(() => world.execute("mallory", { kind: "exit", caller: "alice", ptsiAmount: 1n, target: null }), "NotAuthorized");
    expectReject(() => exit(world, "alice", 0n), "InvalidAmount");
    expectReject(() => exit(world, "alice", 1n), "AmountTooSmall");
    expectReject(() => exit(world, "alice", ptsi + 1n), "InsufficientBalance");
    expectReject(() => exit(world, "alice", units(1), "alice"), "ReserveSufficient");
    world.issuerFreeze("alice");
    expectReject(() => exit(world, "alice", units(1)), "PositionFrozen");
    world.issuerFreeze(VAULT_ADDRESS);
    expectReject(() => exit(world, "alice", units(1)), "VaultFrozen");
    world.issuerUnfreeze(VAULT_ADDRESS);
    world.issuerUnfreeze("alice");
    world.issuerClawback(units(1));
    expectReject(() => exit(world, "alice", units(1)), "UnbookedLoss");
  });

  it("measures the 80% of a target at the lowest value of thirty days, and takes its bonds at the price of the exit", () => {
    const world = withoutReserve();
    expectReject(() => exit(world, "carol", units(100)), "NotEnoughBacking");
    // 866 is under 80% of 1,085.00, and over 80% of what the bonds were worth a month ago.
    expectReject(() => world.execute("carol", { kind: "redeem_from", caller: "carol", ptsiAmount: units(100), target: "alice" }), "TargetNotEligible");
    expect(exit(world, "carol", units(100), "alice").effects).toMatchObject({ bondDelta: OUT, priceUsed: PRICE, debtDelta: 0n });
    // floor(917,070,506 x 10,904,287 / 10^7) = 999,999,999: one unit less than was burned.
    expect(world.position("alice")).toMatchObject({ collateral: units(1_000) - GROSS, debt: units(866) - 999_999_999n });
    expect(world.reserve()).toBe(GROSS - OUT);
  });

  it("is listed as the redemption it is", async () => {
    const world = withReserve();
    exit(world, "alice", units(100));
    const [last] = (await new MockClient(world, "alice").activityOf("alice")).items;
    expect(last).toMatchObject({ kind: "redeem", amount: units(100), other: OUT });
  });
});

describe("what a screen shows of it", () => {
  const terms = { price: PRICE, normalPrice: 10_850_036n, maxExtraBps: 50, reserve: units(1_000) };

  it("quotes what is received and what the normal way would add", () => {
    // The normal way: floor(10^16 / 10,850,036) = 921,655,928, less its fee 920,734,272.
    expect(exitQuote(units(100), terms)).toEqual({ out: OUT, extra: 920_734_272n - OUT });
    expect(exitQuote(units(100), { ...terms, normalPrice: null })).toEqual({ out: OUT, extra: null });
    expect(exitQuote(units(100), { ...terms, price: null, normalPrice: null })).toEqual({ out: 0n, extra: null });
  });

  it("offers no more than the reserve pays, to the last unit", () => {
    const world = withReserve();
    world.execute("alice", { kind: "sell", user: "alice", bondAmount: units(1) });
    world.execute("alice", { kind: "deposit", user: "alice", amount: units(1_000) });
    world.execute("alice", { kind: "mint", user: "alice", amount: units(900) });
    const { ptsi } = world.balances("alice");
    const most = mostToExit(ptsi, world.exitTerms());
    expect(most).toBeLessThan(ptsi);
    expectReject(() => exit(world, "alice", most + 1n), "NotEnoughBacking");
    exit(world, "alice", most);
    expect(mostToExit(5n, terms)).toBe(5n);
  });

  it("says what stands in the way", async () => {
    const reads = (world: MockWorld, account = "alice") => readExit(new MockClient(world, account), account);
    const world = withReserve();
    expect(await reads(world)).toEqual({ terms: world.exitTerms(), most: world.balances("alice").ptsi, lacks: null });
    failAll(world);
    expect(await reads(world)).toMatchObject({ lacks: null, terms: { normalPrice: null } });
    expect(await reads(world, "nobody")).toMatchObject({ lacks: "dollars", most: 0n });
    expect((await reads(withoutReserve(), "carol")).lacks).toBe("empty");
    world.issuerFreeze("alice");
    expect((await reads(world)).lacks).toBe("stopped");
    world.issuerFreeze(VAULT_ADDRESS);
    expect((await reads(world)).lacks).toBe("halted");
  });

  it("holds nothing back when the dry run itself fails", async () => {
    const client = new MockClient(withReserve(), "alice");
    vi.spyOn(client, "simulate").mockRejectedValue(new PotosiError("NetworkUnavailable"));
    expect((await readExit(client, "alice")).lacks).toBeNull();
    vi.spyOn(client, "exitTerms").mockResolvedValue({ ...terms, price: null });
    expect((await readExit(client, "alice")).lacks).toBe("halted");
  });
});
