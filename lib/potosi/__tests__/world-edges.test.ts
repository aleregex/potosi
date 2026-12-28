/** The edges of the simulated world: exact boundaries, and what happens on each side of them. */
import { describe, expect, it } from "vitest";
import type { LendingKind } from "../lending";
import { DEMO_EPOCH, INITIAL_NAV, MockWorld, REAL_RATE_PER_DAY, REPORT_HOUR_UTC, VAULT_ADDRESS } from "../mock/world";
import { DAY, HOUR, RATE_SCALE } from "../params";
import { MEMORY_DAYS } from "../pricing";
import { SCALE } from "../units";
import { expectReject, units, worldWithAlice } from "./helpers";

const deposit = (world: MockWorld, user: string, amount: bigint) => world.execute(user, { kind: "deposit", user, amount });
const mint = (world: MockWorld, user: string, amount: bigint) => world.execute(user, { kind: "mint", user, amount });
const sync = (world: MockWorld, user: string) => world.execute("anyone", { kind: "sync_freeze", user });

function indebted(collateral = 1_000, debt = 500, options = {}): MockWorld {
  const world = worldWithAlice(options);
  deposit(world, "alice", units(collateral));
  mint(world, "alice", units(debt));
  return world;
}

describe("the world as it opens", () => {
  it("holds what the other participants did, and nothing is left in their wallets", () => {
    const world = new MockWorld();
    expect(world.position("desk-alpha")).toMatchObject({ collateral: units(40_000), debt: units(30_000) });
    expect(world.balances("desk-alpha")).toEqual({ bond: 0n, ptsi: units(30_000) });
    expect(world.position("desk-beta")).toMatchObject({ collateral: units(25_000), debt: units(12_000) });
    expect(world.balances("desk-beta")).toEqual({ bond: 0n, ptsi: units(12_000) });
    expect(world.balances("market-maker").bond).toBe(0n);
    expect(world.reserve()).toBe(units(5_000));
    expect(world.marketPrice()).toMatchObject({ ptsiReserve: units(500), usdcReserve: units(500) });
    expect(world.lending(null)).toMatchObject({
      account: null,
      totals: { ptsiSupplied: units(200), usdcSupplied: units(500), usdcBorrowed: 0n },
    });
  });

  it("has 45 days of official values, on business days at 21:00 UTC, that grow at the simulated rate", () => {
    // A Monday, so that the 45th day before it is a Friday and has a report.
    const timestamp = Date.UTC(2026, 11, 21, 14, 30) / 1000;
    const world = new MockWorld({ seed: false, startTime: timestamp + HOUR, official: { nav: 11_234_567n, timestamp } });
    const { values, now } = world.officialValues();
    expect(now).toBe(timestamp + HOUR);
    expect(values.at(-1)).toEqual({ nav: 11_234_567n, timestamp, since: timestamp });
    expect(values[0].timestamp).toBe(Date.UTC(2026, 10, 6, REPORT_HOUR_UTC) / 1000);
    expect(values).toHaveLength(32); // 31 business days and the first value
    const day = RATE_SCALE * BigInt(DAY);
    for (let index = 0; index < values.length - 1; index += 1) {
      const [value, next] = [values[index], values[index + 1]];
      const date = new Date(value.timestamp * 1000);
      expect([1, 2, 3, 4, 5]).toContain(date.getUTCDay());
      expect(date.toISOString()).toContain("T21:00:00");
      expect(value.since).toBe(value.timestamp);
      // Rounded down: this one grown is not above the next, and one unit more would be.
      const growth = day + REAL_RATE_PER_DAY * BigInt(next.timestamp - value.timestamp);
      expect(value.nav * growth).toBeLessThanOrEqual(next.nav * day);
      expect((value.nav + 1n) * growth).toBeGreaterThan(next.nav * day);
    }
  });

  it("labels each operation with the same simulated hash every time", () => {
    const world = worldWithAlice();
    expect(deposit(world, "alice", 1n).hash).toBe("sim-0001-083bb9c6a9468427");
    expect(deposit(world, "alice", 1n).hash).not.toContain("0001");
  });
});

describe("a saved world", () => {
  it("comes back whole, and anything else does not", () => {
    const world = indebted();
    const text = world.save();
    expect(MockWorld.restore(text)?.save()).toBe(text);
    expect(MockWorld.restore("")).toBeNull();
    expect(MockWorld.restore("{}")).toBeNull();
    const without = (path: "receipts" | "lending") => {
      const saved = JSON.parse(text) as { state: Record<string, unknown>; receipts?: unknown };
      if (path === "receipts") delete saved.receipts;
      else delete saved.state[path];
      return JSON.stringify(saved);
    };
    expect(MockWorld.restore(without("receipts"))).toBeNull();
    expect(MockWorld.restore(without("lending"))).toBeNull();
  });
});

describe("time and the issuer's reports", () => {
  it("names a value that is not positive before anything else", () => {
    const world = worldWithAlice();
    world.advance(2 * HOUR);
    for (const nav of [0n, -1n]) expect(() => world.reportNav(nav, world.now())).toThrow("The value must be positive.");
  });

  it("may stand still, and goes to the hour asked for on the same day when it is still to come", () => {
    const world = worldWithAlice();
    world.advance(0);
    expect(world.now()).toBe(DEMO_EPOCH);
    world.advanceToWeekday(5, 23); // Friday 22:00 now
    expect(world.now() - DEMO_EPOCH).toBe(HOUR);
    world.advanceToWeekday(5, 23); // exactly then: the next one
    expect(world.now() - DEMO_EPOCH).toBe(HOUR + 7 * DAY);
  });

  it("publishes the value grown at the simulated rate, rounded down", () => {
    const world = worldWithAlice();
    world.advanceToWeekday(1, 22);
    const elapsed = 3n * BigInt(DAY);
    expect(world.price().nav).toBe(INITIAL_NAV + (INITIAL_NAV * REAL_RATE_PER_DAY * elapsed) / (RATE_SCALE * BigInt(DAY)));
  });

  it("publishes no more than 1% above the last value after a long silence", () => {
    const world = worldWithAlice();
    world.setReporterHalted(true);
    world.advance(120 * DAY);
    world.setReporterHalted(false);
    world.advance(4 * DAY);
    const first = world.officialValues().values.find(({ timestamp }) => timestamp > DEMO_EPOCH);
    expect(first?.nav).toBe(INITIAL_NAV + INITIAL_NAV / 100n);
  });

  it("does not publish in the past when the issuer resumes, at its hour or after it", () => {
    for (const hour of [21, 23]) {
      const world = worldWithAlice();
      world.setReporterHalted(true);
      world.advanceToWeekday(1, hour);
      world.setReporterHalted(false);
      world.advance(HOUR / 2);
      expect(world.price().nav).toBe(INITIAL_NAV);
    }
  });

  it("changes only what is asked about a price source, and undoes it", () => {
    const world = worldWithAlice();
    const [name] = world.price().oracles.map((oracle) => oracle.name);
    const read = () => world.price().oracles[0];
    const before = read();
    world.tamperOracle(name, { stalled: true });
    world.advance(3 * HOUR);
    const stalledAt = read().timestamp;
    expect(stalledAt).toBe(DEMO_EPOCH);
    world.tamperOracle(name, { failing: true });
    expect(read().price).toBeNull();
    world.tamperOracle(name, { multiplierBps: 20_000 });
    expect(read().price).toBeNull();
    world.tamperOracle(name, { failing: false });
    expect(read()).toMatchObject({ price: INITIAL_NAV * 2n, timestamp: stalledAt });
    world.tamperOracle(name, { multiplierBps: null, stalled: false });
    expect(read()).toMatchObject({ price: before.price, timestamp: world.now() });
    world.advance(HOUR);
    expect(read().timestamp).toBe(world.now());
  });
});

describe("faucet and pool", () => {
  it("gives nothing for zero or less, and numbers what it gave", () => {
    const world = new MockWorld({ seed: false });
    expectReject(() => world.faucet("alice", 0n), "InvalidAmount");
    expectReject(() => world.faucet("alice", -1n), "InvalidAmount");
    world.faucet("alice", 1n);
    world.faucet("bob", 1n);
    expect([...world.grantsTo("alice"), ...world.grantsTo("bob")].map(({ hash }) => hash)).toEqual(["sim-faucet-1", "sim-faucet-2"]);
  });

  it("can be emptied and holds no negative amount", () => {
    const world = new MockWorld();
    world.movePool({ ptsi: 0n, usdc: 0n });
    expectReject(() => world.movePool({ ptsi: -1n, usdc: 0n }), "InvalidAmount");
    expectReject(() => world.movePool({ ptsi: 0n, usdc: -1n }), "InvalidAmount");
  });
});

describe("what an account may do", () => {
  it("is frozen before it ever used the vault, if the issuer froze it", () => {
    const world = worldWithAlice();
    world.issuerFreeze("alice");
    expect(world.position("alice")).toEqual({ collateral: 0n, debt: 0n, state: "frozen" });
  });

  it("has no limit while there is no price", () => {
    const world = indebted();
    for (const { name } of world.price().oracles) world.tamperOracle(name, { failing: true });
    expect(world.price()).toMatchObject({ mintPrice: null, maxLtvBps: 9_000 });
    expect(world.limit("alice")).toMatchObject({ maxDebt: 0n, available: 0n, overLimit: true });
  });

  it("is told what each operation changes, and not what there was", () => {
    const world = indebted();
    expect(deposit(world, "alice", units(3)).effects).toMatchObject({ bondDelta: -units(3), collateralDelta: units(3), debtDelta: 0n });
    expect(mint(world, "alice", units(2)).effects).toMatchObject({ ptsiDelta: units(2), collateralDelta: 0n, debtDelta: units(2) });
  });

  it("may use the agent's allowance until its last second", () => {
    const world = worldWithAlice();
    const expiresAt = world.now() + HOUR;
    const limits = { maxPerOp: units(10), maxPerDay: units(100), expiresAt: expiresAt + DAY };
    world.execute("alice", { kind: "set_agent", user: "alice", agent: "bot", limits });
    world.execute("alice", { kind: "approve_topups", user: "alice", amount: units(50), expiresAt });
    const topUp = () => world.execute("bot", { kind: "agent_topup", agent: "bot", user: "alice", amount: units(1) });
    world.advance(HOUR);
    expect(world.agentOf("alice")?.allowance).toBe(units(50));
    topUp();
    world.advance(1);
    expect(world.agentOf("alice")?.allowance).toBe(0n);
    expectReject(topUp, "InsufficientAllowance");
  });

  it("cannot sell so little that it is worth nothing", () => {
    const start = DEMO_EPOCH;
    const world = worldWithAlice({ official: { nav: 9_000_000n, timestamp: start - HOUR } });
    expectReject(() => world.execute("alice", { kind: "sell", user: "alice", bondAmount: 1n }), "AmountTooSmall");
  });
});

describe("swapping dollars for bonds", () => {
  const redeem = (world: MockWorld, caller: string, ptsiAmount: bigint) => world.execute(caller, { kind: "redeem", caller, ptsiAmount });
  const redeemFrom = (world: MockWorld, ptsiAmount: bigint) =>
    world.execute("alice", { kind: "redeem_from", caller: "alice", ptsiAmount, target: "alice" });
  /** A bond worth exactly `nav` now, so that no accrual has to be counted. */
  const priced = (world: MockWorld, nav: bigint) => {
    world.advance(HOUR);
    world.reportNav(nav, world.now());
  };
  const ANY_JUMP = { params: { maxNavJumpBps: 10_000 } };

  it("is refused to a frozen account, and to one without the dollars whatever the reserve holds", () => {
    const world = indebted();
    expectReject(() => redeem(world, "bob", units(1)), "InsufficientBalance");
    world.issuerFreeze("alice");
    expectReject(() => redeem(world, "alice", units(1)), "PositionFrozen");
  });

  it("takes from a position up to exactly what its debt is worth", () => {
    const world = indebted(1_000, 950);
    world.execute("alice", { kind: "repay", user: "alice", amount: units(50) });
    mint(world, "alice", units(50));
    world.faucet("bob");
    deposit(world, "bob", units(1_000));
    world.execute("bob", { kind: "pay", user: "bob", to: "alice", amount: units(100) });
    // More than the debt is worth, though the position holds that many bonds.
    expectReject(() => redeemFrom(world, units(960)), "NotEnoughBacking");
    expect(world.position("alice").debt).toBe(units(950));
    redeemFrom(world, units(950));
    expect(world.position("alice").debt).toBeLessThanOrEqual(2n);
  });

  it("takes from a position up to its last bond", () => {
    // For thirty days the value from before the fall is the one charged, so bonds are left.
    const remembering = indebted(1_000, 900, ANY_JUMP);
    priced(remembering, SCALE / 2n);
    redeemFrom(remembering, units(501));
    expect(remembering.position("alice").collateral).toBeGreaterThan(units(500));

    const world = indebted(1_000, 900, ANY_JUMP);
    priced(world, SCALE / 2n);
    world.advance((MEMORY_DAYS + 1) * DAY);
    priced(world, SCALE / 2n);
    // What the reports of the month after the fall leave as the highest.
    const every = 1_000n * world.price().redeemPrice!;
    expect(every).toBeLessThan(units(503));
    expectReject(() => redeemFrom(world, every + units(1)), "NotEnoughBacking");
    redeemFrom(world, every);
    expect(world.position("alice")).toMatchObject({ collateral: 0n, debt: units(900) - every });
  });

  it("does not choose a position with no bonds left", () => {
    const world = indebted();
    world.issuerFreeze("alice");
    world.issuerClawback(units(1_000));
    sync(world, "alice");
    world.issuerUnfreeze("alice");
    world.adminReleasePosition("alice");
    expect(world.position("alice")).toEqual({ collateral: 0n, debt: units(500), state: "active" });
    expectReject(() => redeemFrom(world, units(1)), "TargetNotEligible");
  });
});

describe("what the issuer and the admin do", () => {
  it("lets the issuer take every bond of the vault", () => {
    const world = indebted();
    world.issuerClawback(units(1_000));
    expect(world.health()).toMatchObject({ bondsHeld: 0n, unbooked: units(1_000) });
  });

  it("does nothing, and tells nobody, when there is no loss to write off", () => {
    const world = indebted();
    let changes = 0;
    world.subscribe(() => (changes += 1));
    world.adminWriteOffLoss();
    expect(changes).toBe(0);
  });

  it("does not release a frozen position that lost nothing: a sync does", () => {
    const world = indebted();
    world.issuerFreeze("alice");
    sync(world, "alice");
    world.issuerUnfreeze("alice");
    world.adminReleasePosition("alice");
    expect(world.position("alice").state).toBe("frozen");
    sync(world, "alice");
    expect(world.position("alice").state).toBe("active");
  });

  it("does not mark an account that had no bonds to lose", () => {
    const world = indebted();
    world.issuerFreeze("bob");
    world.issuerClawback(units(10));
    sync(world, "bob");
    expect(world.health().unbooked).toBe(units(10));
    world.issuerUnfreeze("bob");
    sync(world, "bob");
    expect(world.position("bob").state).toBe("active");
    expect(world.health().frozen).toBe(false);
    expect(world.position(VAULT_ADDRESS).collateral).toBe(0n);
  });
});

describe("the simulated lending pool at its edges", () => {
  function lender(supplied: number) {
    const world = indebted(10_000, 5_000);
    const act = (kind: LendingKind, amount: bigint) => world.lend("alice", { kind, user: "alice", amount });
    act("supply", units(supplied));
    const account = () => {
      const lending = world.lending("alice");
      if (!lending.available) throw new Error("no pool");
      return lending.account!;
    };
    return { world, act, account };
  }

  it("lends up to exactly 90% of the USDC it holds", () => {
    const { act, account } = lender(1_000);
    act("borrow", units(450)); // of 500
    expect(() => act("borrow", 1n)).toThrow("InvalidUtilRate, 1207");
    expect(account().owed).toBe(units(450));
  });

  it("takes a part of a repayment as a part, and no more than is owed", () => {
    const { act, account } = lender(1_000);
    act("borrow", units(300));
    act("repay", units(100));
    expect(account()).toMatchObject({ owed: units(200), supplied: units(1_000) });
    act("repay", units(200));
    expect(account()).toMatchObject({ owed: 0n, supplied: units(1_000) });
    act("borrow", units(450)); // all that was given back can be lent again
    expect(account().owed).toBe(units(450));
  });

  it("leaves the loan and what backs it alone when XLM is swapped for its interest", () => {
    const { world, act, account } = lender(1_000);
    act("borrow", units(300));
    const [before, ptsi] = [account(), world.balances("alice").ptsi];
    act("interest", units(5));
    expect(account()).toMatchObject({ owed: before.owed, supplied: before.supplied });
    expect(world.balances("alice").ptsi).toBe(ptsi);
  });

  it("gives back no more than was supplied", () => {
    const { world, act, account } = lender(100);
    act("withdraw", units(500));
    expect(account().supplied).toBe(0n);
    expect(world.balances("alice").ptsi).toBe(units(5_000));
  });

  it("keeps the least that may back a loan: 1 after its factor", () => {
    const { act, account } = lender(100);
    act("borrow", SCALE / 2n);
    act("withdraw", units(100) - 14_000_000n); // 1.40 stay, worth 1.05
    expect(account().supplied).toBe(14_000_000n);
    expect(() => act("withdraw", 1_000_000n)).toThrow("MinCollateralNotMet, 1224"); // 1.30, worth 0.975
    act("withdraw", 666_666n); // 1.3333334, worth exactly 1
    act("repay", SCALE / 2n);
    act("withdraw", 13_333_334n);
    expect(account().supplied).toBe(0n);
  });

  it("tells how much USDC a swap of test XLM gives", () => {
    const { world } = lender(100);
    const changes = world.simulateLending("alice", { kind: "interest", user: "alice", amount: units(50) });
    expect(changes.map(({ unit, delta }) => [unit, delta])).toEqual([["XLM", -units(50)], ["USDC", 10n]]);
  });
});

describe("one price without the other", () => {
  it("refuses new dollars and still redeems when an older reading is low and the newest one agrees", () => {
    const world = indebted();
    world.tamperOracle("Chainlink", { failing: true });
    world.tamperOracle("RedStone", { multiplierBps: 9_800, stalled: true });
    world.advance(60);
    expect(world.price()).toMatchObject({ mintPrice: null, mintPriceError: "PriceDeviation", sellPrice: null, redeemPriceError: null });
    expect(world.price().redeemPrice).toBeGreaterThanOrEqual(INITIAL_NAV);
  });
});
