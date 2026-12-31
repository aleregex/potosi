import { describe, expect, it } from "vitest";
import type { Operation } from "../client";
import { DEMO_EPOCH, INITIAL_NAV, MockWorld, VAULT_ADDRESS } from "../mock/world";
import { DAY, DEFAULT_PARAMS, HOUR } from "../params";
import { SCALE } from "../units";
import { expectReject, prng, units, worldWithAlice } from "./helpers";

function aliceIndebted(): MockWorld {
  const world = worldWithAlice();
  world.execute("alice", { kind: "deposit", user: "alice", amount: units(1_000) });
  world.execute("alice", { kind: "mint", user: "alice", amount: units(500) });
  return world;
}

describe("the demo clock and rule 4 over a weekend", () => {
  it("opens on a Friday evening with fresh data and a 90% limit", () => {
    const world = new MockWorld();
    expect(new Date(world.now() * 1000).getUTCDay()).toBe(5);
    expect(world.price()).toMatchObject({ stalenessSecs: HOUR, maxLtvBps: 9000, nav: INITIAL_NAV });
  });

  it("lowers the limit through Saturday and Sunday and restores it after Monday's report", () => {
    const world = new MockWorld();
    world.advanceToWeekday(6);
    expect(world.price()).toMatchObject({ stalenessSecs: 18 * HOUR, maxLtvBps: 8900, nav: INITIAL_NAV });
    world.advanceToWeekday(0);
    expect(world.price()).toMatchObject({ stalenessSecs: 42 * HOUR, maxLtvBps: 8500, nav: INITIAL_NAV });
    world.advanceToWeekday(1);
    expect(world.price()).toMatchObject({ stalenessSecs: 66 * HOUR, maxLtvBps: 8100 });
    world.advance(6 * HOUR); // Monday 21:00 UTC: the issuer publishes
    const monday = world.price();
    expect(monday).toMatchObject({ stalenessSecs: 0, maxLtvBps: 9000 });
    expect(monday.nav).toBeGreaterThan(INITIAL_NAV);
  });

  it("accrues the price between reports and never above the next official value", () => {
    const world = new MockWorld();
    world.advanceToWeekday(1); // Monday 15:00, before the report
    const before = world.price();
    expect(before.navAccrued).toBeGreaterThan(before.nav);
    world.advance(6 * HOUR);
    expect(before.navAccrued).toBeLessThanOrEqual(world.price().nav);
  });

  it("only moves forward", () => {
    const world = new MockWorld();
    expect(() => world.advance(-1)).toThrow(RangeError);
    world.advanceToWeekday(5); // already Friday: goes to next Friday
    expect(world.now() - DEMO_EPOCH).toBe(7 * DAY - 7 * HOUR);
  });

  it("a healthy position ends up above the limit when the data ages, without anyone touching it", () => {
    const world = worldWithAlice();
    world.execute("alice", { kind: "deposit", user: "alice", amount: units(1_000) });
    world.execute("alice", { kind: "mint", user: "alice", amount: 9_765_000_000n });
    world.advanceToWeekday(0);
    expect(world.limit("alice")).toMatchObject({ overLimit: true, available: 0n });
    expectReject(() => world.execute("alice", { kind: "mint", user: "alice", amount: 1n }), "AboveLimit");
    world.execute("alice", { kind: "repay", user: "alice", amount: units(100) });
    expect(world.limit("alice").overLimit).toBe(false);
  });

  it("pays an invoice on a Sunday within the lower limit", () => {
    const world = worldWithAlice();
    world.execute("alice", { kind: "deposit", user: "alice", amount: units(1_000) });
    world.advanceToWeekday(0);
    const available = world.limit("alice").available;
    expect(available).toBe(9_222_500_000n); // 1,085.00 x 85%
    world.execute("alice", { kind: "pay", user: "alice", to: "supplier", amount: available });
    expectReject(() => world.execute("alice", { kind: "pay", user: "alice", to: "supplier", amount: 1n }), "AboveLimit");
  });

  it("pauses new minting on data older than 96 hours, while repaying still works", () => {
    const world = aliceIndebted();
    world.setReporterHalted(true);
    world.advance(95 * HOUR); // data is 96 h old: still allowed
    expect(world.price().maxLtvBps).toBe(8000);
    world.execute("alice", { kind: "mint", user: "alice", amount: 1n });
    world.advance(1);
    expect(world.price()).toMatchObject({ stalenessSecs: 96 * HOUR + 1, maxLtvBps: 0 });
    for (const operation of [
      { kind: "mint", user: "alice", amount: 1n },
      { kind: "pay", user: "alice", to: "bob", amount: 1n },
      { kind: "sell", user: "alice", bondAmount: units(1) },
      { kind: "withdraw", user: "alice", amount: 1n },
    ] as const) {
      expectReject(() => world.execute("alice", operation), "StalePrice");
    }
    world.execute("alice", { kind: "repay", user: "alice", amount: units(500) + 1n });
    world.execute("alice", { kind: "withdraw", user: "alice", amount: units(1_000) });
    expect(world.position("alice")).toMatchObject({ collateral: 0n, debt: 0n });
  });

  it("resumes when the issuer publishes again", () => {
    const world = aliceIndebted();
    world.setReporterHalted(true);
    world.advance(100 * HOUR);
    world.setReporterHalted(false);
    world.advance(DAY);
    expect(world.price().maxLtvBps).toBe(9000);
    world.execute("alice", { kind: "mint", user: "alice", amount: 1n });
  });
});

describe("official price reports", () => {
  it("accepts a later, plausible value", () => {
    const world = new MockWorld();
    world.advance(HOUR);
    world.reportNav(INITIAL_NAV + 100n, world.now());
    expect(world.price()).toMatchObject({ nav: INITIAL_NAV + 100n, stalenessSecs: 0 });
  });

  it("rejects a future time, a repeated or earlier time, a jump above 1% and a non-positive value", () => {
    const world = new MockWorld();
    const last = world.price().navTimestamp;
    expectReject(() => world.reportNav(INITIAL_NAV, world.now() + 1), "InvalidReport");
    expectReject(() => world.reportNav(INITIAL_NAV, last), "InvalidReport");
    expectReject(() => world.reportNav(INITIAL_NAV, last - 1), "InvalidReport");
    expectReject(() => world.reportNav((INITIAL_NAV * 101n) / 100n + 1n, world.now()), "InvalidReport");
    expectReject(() => world.reportNav(0n, world.now()), "InvalidReport");
    world.reportNav((INITIAL_NAV * 101n) / 100n, world.now()); // exactly 1% passes
  });

  it("rejects a second report within an hour, by its time or by its arrival", () => {
    const world = new MockWorld();
    world.advance(2 * HOUR);
    const last = world.price().navTimestamp;
    expectReject(() => world.reportNav(INITIAL_NAV, last + HOUR - 1), "ReportTooSoon");
    world.reportNav(INITIAL_NAV, last + HOUR);
    expectReject(() => world.reportNav(INITIAL_NAV, world.now()), "ReportTooSoon");
    world.advance(HOUR - 1);
    expectReject(() => world.reportNav(INITIAL_NAV, world.now()), "ReportTooSoon");
    world.advance(1);
    world.reportNav(INITIAL_NAV, world.now());
  });

  it("does not let small steps add up to more than 1% in 24 hours, either way", () => {
    for (const [limit, beyond] of [[9_900n, -1n], [10_100n, 1n]]) {
      const world = new MockWorld();
      world.setReporterHalted(true);
      const end = (INITIAL_NAV * limit) / 10_000n;
      world.reportNav((INITIAL_NAV + end) / 2n, world.now());
      world.advance(HOUR);
      expectReject(() => world.reportNav(end + beyond, world.now()), "InvalidReport");
      world.reportNav(end, world.now());
      world.advance(23 * HOUR - 1);
      expectReject(() => world.reportNav(end + beyond, world.now()), "InvalidReport");
      world.advance(1);
      world.reportNav(end + beyond, world.now());
    }
  });

  it("skips the scheduled report when it comes within an hour of another", () => {
    const world = new MockWorld();
    world.advanceToWeekday(1, 20);
    world.advance(30 * 60);
    world.reportNav(world.price().nav, world.now());
    const reported = world.now();
    world.advance(HOUR);
    expect(world.price().navTimestamp).toBe(reported);
    world.advance(DAY);
    expect(world.price().navTimestamp).toBe(reported + DAY + HOUR / 2);
  });
});

describe("oracles", () => {
  it("ignores one oracle that reports double: the price does not move", () => {
    const world = new MockWorld();
    const before = world.price();
    world.tamperOracle("RedStone", { multiplierBps: 20_000 });
    const after = world.price();
    expect(after.oracles.find((o) => o.name === "RedStone")?.status).toBe("out_of_range");
    expect(after.mintPrice).not.toBeNull();
    expect(after.mintPrice as bigint).toBeLessThanOrEqual(before.mintPrice as bigint);
    expect(world.limit("desk-alpha").maxDebt).toBeLessThanOrEqual(new MockWorld().limit("desk-alpha").maxDebt);
  });

  it("stops minting when too few oracles are valid, but not repaying", () => {
    const world = aliceIndebted();
    world.tamperOracle("Reflector", { failing: true });
    world.tamperOracle("Chainlink", { stalled: true });
    world.advance(DEFAULT_PARAMS.oracleMaxAgeSecs + HOUR);
    expect(world.price()).toMatchObject({ mintPrice: null, mintPriceError: "NotEnoughOracles" });
    expectReject(() => world.execute("alice", { kind: "mint", user: "alice", amount: 1n }), "NotEnoughOracles");
    world.execute("alice", { kind: "repay", user: "alice", amount: units(100) });
  });

  it("stops minting when accrual and median are more than 0.50% apart", () => {
    const world = aliceIndebted();
    const high = (INITIAL_NAV * 102n) / 100n;
    world.tamperOracle("Reflector", { price: high });
    world.tamperOracle("RedStone", { price: high });
    expect(world.price().mintPriceError).toBe("PriceDeviation");
    expectReject(() => world.execute("alice", { kind: "mint", user: "alice", amount: 1n }), "PriceDeviation");
    world.execute("alice", { kind: "repay", user: "alice", amount: units(100) });
    world.tamperOracle("Reflector", { price: null });
    world.tamperOracle("RedStone", { price: null });
    world.execute("alice", { kind: "mint", user: "alice", amount: 1n });
  });

  it("rejects an unknown oracle name", () => {
    expect(() => new MockWorld().tamperOracle("nope", { failing: true })).toThrow(RangeError);
  });
});

describe("rule 6: freeze handling", () => {
  it("halts only the frozen position; it can still repay; the others carry on", () => {
    const world = aliceIndebted();
    world.faucet("bob");
    world.execute("bob", { kind: "deposit", user: "bob", amount: units(1_000) });
    world.issuerFreeze("alice");
    world.execute("mallory", { kind: "sync_freeze", user: "alice" }); // anyone can call it
    expect(world.position("alice").state).toBe("frozen");
    expect(world.limit("alice").available).toBe(0n);
    for (const operation of [
      { kind: "deposit", user: "alice", amount: 1n },
      { kind: "mint", user: "alice", amount: 1n },
      { kind: "pay", user: "alice", to: "bob", amount: 1n },
      { kind: "sell", user: "alice", bondAmount: units(1) },
      { kind: "withdraw", user: "alice", amount: 1n },
    ] as const) {
      expectReject(() => world.execute("alice", operation), "PositionFrozen");
    }
    world.execute("alice", { kind: "repay", user: "alice", amount: units(100) });
    world.execute("bob", { kind: "mint", user: "bob", amount: units(100) });
    expect(world.position("bob").state).toBe("active");
  });

  it("is halted even before anyone calls sync_freeze", () => {
    const world = aliceIndebted();
    world.issuerFreeze("alice");
    expect(world.position("alice").state).toBe("frozen");
    expectReject(() => world.execute("alice", { kind: "mint", user: "alice", amount: 1n }), "PositionFrozen");
  });

  it("works again after the issuer unfreezes, with nothing lost", () => {
    const world = aliceIndebted();
    world.issuerFreeze("alice");
    world.execute("alice", { kind: "sync_freeze", user: "alice" });
    world.issuerUnfreeze("alice");
    world.execute("alice", { kind: "sync_freeze", user: "alice" });
    expect(world.position("alice")).toEqual({ collateral: units(1_000), debt: units(500), state: "active" });
    world.execute("alice", { kind: "mint", user: "alice", amount: 1n });
  });

  /** alice (500 owed) and bob with 1,000 bonds each, and `reserve` bonds sold to the vault. */
  function clawbackWorld(reserve = 0): MockWorld {
    const world = aliceIndebted();
    world.faucet("bob");
    world.execute("bob", { kind: "deposit", user: "bob", amount: units(1_000) });
    if (reserve > 0) world.execute("bob", { kind: "sell", user: "bob", bondAmount: units(reserve) });
    return world;
  }

  const sync = (world: MockWorld, user: string) => world.execute("anyone", { kind: "sync_freeze", user });
  const books = (world: MockWorld, user = "alice") => ({
    collateral: world.position(user).collateral,
    reserve: world.reserve(),
    shortfall: world.health().shortfall,
    unbooked: world.health().unbooked,
  });
  const split = (collateral: number, reserve: number, shortfall: number, unbooked: number) => ({
    collateral: units(collateral),
    reserve: units(reserve),
    shortfall: units(shortfall),
    unbooked: units(unbooked),
  });

  /** Everything that lets bonds leave or issues PTSI, as bob would send it. */
  const stopped: Operation[] = [
    { kind: "withdraw", user: "bob", amount: 1n },
    { kind: "mint", user: "bob", amount: 1n },
    { kind: "pay", user: "bob", to: "carol", amount: 1n },
    { kind: "sell", user: "bob", bondAmount: units(1) },
    { kind: "redeem", caller: "alice", ptsiAmount: units(1) },
    { kind: "redeem_from", caller: "alice", ptsiAmount: units(1), target: "alice" },
  ];
  const signerOf = (operation: Operation) => ("caller" in operation ? operation.caller : operation.user);

  it.each([
    ["a frozen user pays a clawback within their collateral", true, 400, split(600, 100, 0, 0), split(600, 100, 0, 0)],
    ["a clawback above the collateral waits for the admin", true, 1_250, split(0, 100, 0, 250), split(0, 0, 150, 0)],
    ["a clawback with nobody frozen is not booked by a sync", false, 40, split(1_000, 100, 0, 40), split(1_000, 60, 0, 0)],
    ["a write-off above the reserve is shortfall", false, 150, split(1_000, 100, 0, 150), split(1_000, 0, 50, 0)],
  ] as const)("%s", (_name, freeze, taken, synced, writtenOff) => {
    const world = clawbackWorld(100);
    if (freeze) world.issuerFreeze("alice");
    world.issuerClawback(units(taken));
    sync(world, "alice");
    sync(world, "alice"); // twice in a row: no double count
    expect(books(world)).toEqual(synced);
    expect(world.position("bob").collateral).toBe(units(1_000));
    world.adminWriteOffLoss();
    expect(books(world)).toEqual(writtenOff);
    expect(world.position("alice").debt).toBe(units(500));
  });

  it("stops every exit and every issuance while a loss is unbooked, but not repaying or depositing", () => {
    const world = clawbackWorld();
    world.issuerClawback(1n);
    expect(world.health().unbooked).toBe(1n);
    expect(world.limit("bob").available).toBe(0n);
    for (const operation of stopped) {
      expectReject(() => world.execute(signerOf(operation), operation), "UnbookedLoss");
    }
    world.execute("alice", { kind: "repay", user: "alice", amount: units(100) });
    world.execute("bob", { kind: "deposit", user: "bob", amount: units(1) });
    sync(world, "bob"); // bob is not frozen, so nothing is booked
    expect(world.health().unbooked).toBe(1n);
    world.adminWriteOffLoss();
    world.execute("bob", { kind: "withdraw", user: "bob", amount: units(1) });
  });

  it("does not let a stranger synced first save the frozen holder, and opens exits once they paid", () => {
    const world = clawbackWorld();
    world.issuerFreeze("alice");
    world.issuerClawback(units(400));
    sync(world, "bob");
    expect(books(world)).toEqual(split(1_000, 0, 0, 400));
    expectReject(() => world.execute("bob", { kind: "withdraw", user: "bob", amount: 1n }), "UnbookedLoss");
    sync(world, "alice");
    expect(books(world)).toEqual(split(600, 0, 0, 0));
    world.execute("bob", { kind: "withdraw", user: "bob", amount: units(1_000) });
  });

  it("keeps a position that lost collateral frozen until the admin releases it", () => {
    const world = clawbackWorld();
    world.issuerFreeze("alice");
    world.issuerClawback(units(400));
    sync(world, "alice");
    expectReject(() => world.adminReleasePosition("alice"), "PositionFrozen");
    world.issuerUnfreeze("alice");
    sync(world, "alice");
    expect(world.position("alice").state).toBe("frozen");
    expectReject(() => world.execute("alice", { kind: "withdraw", user: "alice", amount: 1n }), "PositionFrozen");
    world.execute("alice", { kind: "repay", user: "alice", amount: units(100) });
    world.adminReleasePosition("alice");
    sync(world, "alice");
    expect(world.position("alice")).toEqual({ collateral: units(600), debt: units(400), state: "active" });
    // An ordinary position again: with debt, the limit applies.
    expectReject(() => world.execute("alice", { kind: "withdraw", user: "alice", amount: units(500) }), "AboveLimit");
    world.adminReleasePosition("bob"); // nothing lost, nothing done
    expect(world.position("bob").state).toBe("active");
  });

  it("counts returned bonds against the unbooked loss, then the shortfall, then the reserve", () => {
    const world = clawbackWorld();
    world.issuerClawback(units(150));
    world.issuerReturn(units(120));
    expect(world.health().unbooked).toBe(units(30));
    world.adminWriteOffLoss();
    expect(books(world)).toEqual(split(1_000, 0, 30, 0));
    world.issuerReturn(units(40));
    sync(world, "bob");
    expect(books(world)).toEqual(split(1_000, 10, 0, 0));
  });

  it("pays an old shortfall with what the reserve gains later", () => {
    const world = clawbackWorld();
    world.issuerClawback(units(150));
    world.adminWriteOffLoss();
    world.execute("bob", { kind: "sell", user: "bob", bondAmount: units(60) });
    sync(world, "bob");
    expect(books(world)).toEqual(split(1_000, 0, 90, 0));
  });

  it("leaves a shortfall to whoever withdraws last", () => {
    const world = clawbackWorld();
    world.execute("alice", { kind: "repay", user: "alice", amount: units(500) });
    world.issuerClawback(units(150));
    world.adminWriteOffLoss();
    world.execute("alice", { kind: "withdraw", user: "alice", amount: units(1_000) });
    expectReject(() => world.execute("bob", { kind: "withdraw", user: "bob", amount: units(1_000) }), "VaultShort");
    expect(world.position("bob").collateral).toBe(units(1_000));
    world.execute("bob", { kind: "withdraw", user: "bob", amount: units(850) });
  });

  it("in exit-only mode refuses what brings value in, and lets people leave", () => {
    const world = clawbackWorld(100);
    world.adminSetExitOnly(true);
    for (const operation of [
      { kind: "deposit", user: "bob", amount: 1n },
      { kind: "mint", user: "bob", amount: 1n },
      { kind: "pay", user: "bob", to: "carol", amount: 1n },
      { kind: "sell", user: "bob", bondAmount: units(1) },
    ] as const) {
      expectReject(() => world.execute("bob", operation), "ExitOnly");
    }
    world.execute("alice", { kind: "repay", user: "alice", amount: units(100) });
    world.execute("alice", { kind: "redeem", caller: "alice", ptsiAmount: units(10) });
    world.execute("bob", { kind: "withdraw", user: "bob", amount: units(1) });
    world.adminSetExitOnly(false);
    world.execute("bob", { kind: "deposit", user: "bob", amount: units(1) });
  });

  it("changes nothing when sync is called and nothing happened", () => {
    const world = aliceIndebted();
    const before = { position: world.position("alice"), health: world.health() };
    world.execute("bob", { kind: "sync_freeze", user: "alice" });
    expect({ position: world.position("alice"), health: world.health() }).toEqual(before);
  });

  it("when the issuer freezes the vault, bonds stop moving but repaying works", () => {
    const world = aliceIndebted();
    world.issuerFreeze(VAULT_ADDRESS);
    expect(world.health().frozen).toBe(true);
    for (const operation of [
      { kind: "deposit", user: "alice", amount: 1n },
      { kind: "mint", user: "alice", amount: 1n },
      { kind: "pay", user: "alice", to: "bob", amount: 1n },
      { kind: "sell", user: "alice", bondAmount: units(1) },
      { kind: "withdraw", user: "alice", amount: 1n },
      { kind: "redeem", caller: "alice", ptsiAmount: units(1) },
    ] as const) {
      expectReject(() => world.execute("alice", operation), "VaultFrozen");
    }
    world.execute("alice", { kind: "repay", user: "alice", amount: units(500) });
    world.issuerUnfreeze(VAULT_ADDRESS);
    world.execute("alice", { kind: "withdraw", user: "alice", amount: units(1_000) });
  });

  it("rejects a clawback of zero or of more than the vault holds", () => {
    const world = aliceIndebted();
    expectReject(() => world.issuerClawback(0n), "InvalidAmount");
    expectReject(() => world.issuerClawback(units(1_000) + 1n), "InvalidAmount");
  });
});

describe("agent permissions", () => {
  const PER_OP = units(100);
  const PER_DAY = units(250);
  const limits = { maxPerOp: PER_OP, maxPerDay: PER_DAY, expiresAt: DEMO_EPOCH + 7 * DAY };
  const JOBS = ["agent_topup", "agent_repay"] as const;
  type Job = (typeof JOBS)[number];

  /** alice: 1,000 bonds in, 9,000 in the wallet, 500 PTSI owed and held, `keeper` as agent. */
  function withAgent(): MockWorld {
    const world = aliceIndebted();
    world.execute("alice", { kind: "set_agent", user: "alice", agent: "keeper", limits });
    world.execute("alice", { kind: "approve_topups", user: "alice", amount: units(9_000), expiresAt: DEMO_EPOCH + 30 * DAY });
    return world;
  }

  const run = (world: MockWorld, kind: Job, amount: bigint) =>
    world.execute("keeper", { kind, agent: "keeper", user: "alice", amount });
  const reject = (world: MockWorld, kind: Job, amount: bigint) =>
    expectReject(() => run(world, kind, amount), "AgentLimitExceeded");

  function useUpTheDay(world: MockWorld, job: Job): void {
    run(world, job, PER_OP);
    run(world, job, PER_OP);
    const left = PER_DAY - 2n * PER_OP;
    reject(world, job, left + 1n);
    run(world, job, left);
    reject(world, job, 1n);
  }

  it("moves the user's own bonds and PTSI, and gives the agent nothing", () => {
    const world = withAgent();
    run(world, "agent_topup", PER_OP);
    run(world, "agent_repay", PER_OP);
    expect(world.position("alice")).toMatchObject({ collateral: units(1_100), debt: units(400) });
    expect(world.balances("alice")).toEqual({ bond: units(8_900), ptsi: units(400) });
    expect(world.balances("keeper")).toEqual({ bond: 0n, ptsi: 0n });
  });

  it.each(JOBS)("%s: at the limit per operation, and not one unit over", (job) => {
    const world = withAgent();
    reject(world, job, PER_OP + 1n);
    run(world, job, PER_OP);
  });

  it.each(JOBS)("%s: up to the daily limit, and not one unit over", (job) => {
    useUpTheDay(withAgent(), job);
  });

  it("counts top-ups and repayments apart", () => {
    const world = withAgent();
    useUpTheDay(world, "agent_topup");
    useUpTheDay(world, "agent_repay");
  });

  it.each(JOBS)("%s starts again at midnight UTC and not before", (job) => {
    const world = withAgent();
    const midnight = (Math.floor(DEMO_EPOCH / DAY) + 1) * DAY;
    useUpTheDay(world, job);
    world.advance(midnight - 1 - world.now());
    reject(world, job, 1n);
    world.advance(1);
    // Only what is owed counts, so there has to be more debt than one day's limit.
    world.execute("alice", { kind: "mint", user: "alice", amount: PER_OP });
    useUpTheDay(world, job);
  });

  it("counts what a repayment takes, not what it offers", () => {
    const world = withAgent();
    world.execute("alice", { kind: "repay", user: "alice", amount: units(490) });
    run(world, "agent_repay", PER_OP + 1n);
    expect(world.position("alice").debt).toBe(0n);
    expectReject(() => run(world, "agent_repay", 1n), "RepayExceedsDebt");
    world.execute("alice", { kind: "mint", user: "alice", amount: units(400) });
    run(world, "agent_repay", PER_OP);
    run(world, "agent_repay", PER_OP);
    reject(world, "agent_repay", PER_DAY - 2n * PER_OP - units(10) + 1n);
    run(world, "agent_repay", PER_DAY - 2n * PER_OP - units(10));
  });

  it("does not add up what was not used", () => {
    const world = withAgent();
    world.advance(5 * DAY);
    useUpTheDay(world, "agent_topup");
  });

  it.each(JOBS)("%s works through the last second and not after it", (job) => {
    const world = withAgent();
    world.advance(limits.expiresAt - world.now());
    run(world, job, 1n);
    world.advance(1);
    expectReject(() => run(world, job, 1n), "AgentExpired");
    // The grant is checked before the amount.
    expectReject(() => run(world, job, 0n), "AgentExpired");
  });

  it("starts both counters from zero when the grant is replaced, and ends the old agent", () => {
    const world = withAgent();
    useUpTheDay(world, "agent_topup");
    useUpTheDay(world, "agent_repay");
    world.execute("alice", { kind: "set_agent", user: "alice", agent: "keeper", limits });
    run(world, "agent_topup", PER_OP);
    world.execute("alice", { kind: "set_agent", user: "alice", agent: "other", limits });
    expectReject(() => run(world, "agent_topup", 1n), "NotAuthorized");
  });

  it("stops at once when the user revokes, and only the user can", () => {
    const world = withAgent();
    expectReject(() => world.execute("keeper", { kind: "revoke_agent", user: "alice" }), "NotAuthorized");
    world.execute("alice", { kind: "revoke_agent", user: "alice" });
    for (const job of JOBS) expectReject(() => run(world, job, 1n), "NotAuthorized");
    world.execute("alice", { kind: "revoke_agent", user: "alice" }); // without an agent it does nothing
  });

  it("allows nothing with limits of zero", () => {
    const world = withAgent();
    world.execute("alice", { kind: "set_agent", user: "alice", agent: "keeper", limits: { ...limits, maxPerOp: 0n, maxPerDay: 0n } });
    for (const job of JOBS) reject(world, job, 1n);
  });

  it("needs the bond allowance for top-ups only, and a rejected one uses nothing", () => {
    const world = withAgent();
    world.execute("alice", { kind: "approve_topups", user: "alice", amount: 0n, expiresAt: 0 });
    expectReject(() => run(world, "agent_topup", PER_OP), "InsufficientAllowance");
    run(world, "agent_repay", PER_OP);
    const approve = (amount: bigint, expiresAt: number) =>
      world.execute("alice", { kind: "approve_topups", user: "alice", amount, expiresAt });
    approve(PER_DAY, world.now());
    useUpTheDay(world, "agent_topup"); // the rejected top-up did not count
    world.advance(DAY);
    expectReject(() => run(world, "agent_topup", 1n), "InsufficientAllowance"); // used up and expired
    approve(units(1), world.now() + DAY);
    expectReject(() => run(world, "agent_topup", units(1) + 1n), "InsufficientAllowance");
    run(world, "agent_topup", units(1));
    expectReject(() => run(world, "agent_topup", 1n), "InsufficientAllowance");
    expectReject(() => approve(-1n, world.now()), "InvalidAmount");
    expectReject(() => approve(1n, world.now() - 1), "InvalidAmount");
    expectReject(() => world.execute("keeper", { kind: "approve_topups", user: "alice", amount: 1n, expiresAt: world.now() }), "NotAuthorized");
  });

  it("never lets the agent key take value out", () => {
    const world = withAgent();
    for (const operation of [
      { kind: "withdraw", user: "alice", amount: units(1) },
      { kind: "mint", user: "alice", amount: units(1) },
      { kind: "pay", user: "alice", to: "keeper", amount: units(1) },
      { kind: "send", user: "alice", to: "keeper", amount: units(1) },
      { kind: "sell", user: "alice", bondAmount: units(1) },
      { kind: "set_agent", user: "alice", agent: "keeper", limits: { ...limits, maxPerDay: units(9_000) } },
    ] as const) {
      expectReject(() => world.execute("keeper", operation), "NotAuthorized");
    }
    expectReject(() => world.execute("keeper", { kind: "redeem", caller: "alice", ptsiAmount: units(1) }), "NotAuthorized");
    expect(world.position("alice")).toMatchObject({ collateral: units(1_000), debt: units(500) });
  });

  it("rejects a key that is not the registered agent, and an agent acting for someone else", () => {
    const world = withAgent();
    world.faucet("bob");
    expectReject(() => world.execute("mallory", { kind: "agent_topup", agent: "mallory", user: "alice", amount: 1n }), "NotAuthorized");
    expectReject(() => world.execute("mallory", { kind: "agent_topup", agent: "keeper", user: "alice", amount: 1n }), "NotAuthorized");
    expectReject(() => world.execute("keeper", { kind: "agent_topup", agent: "keeper", user: "bob", amount: 1n }), "NotAuthorized");
  });

  it("rejects amounts and limits that make no sense, and oneself or the vault as agent", () => {
    const world = withAgent();
    const grant = (agent: string, changed: Partial<typeof limits>) =>
      world.execute("alice", { kind: "set_agent", user: "alice", agent, limits: { ...limits, ...changed } });
    for (const job of JOBS) expectReject(() => run(world, job, 0n), "InvalidAmount");
    expectReject(() => grant("keeper", { maxPerOp: -1n }), "InvalidAmount");
    expectReject(() => grant("keeper", { maxPerDay: PER_OP - 1n }), "InvalidAmount");
    expectReject(() => grant("alice", {}), "InvalidRecipient");
    expectReject(() => grant(VAULT_ADDRESS, { maxPerOp: -1n }), "InvalidRecipient");
  });
});

describe("invariants under random sequences", () => {
  const users = ["u0", "u1", "u2", "u3"];

  function check(world: MockWorld, bondsIssued: bigint): void {
    const health = world.health();
    // 2. Bonds held equal collateral plus reserve.
    expect(health.bondsHeld).toBe(health.bondsExpected);
    let bonds = health.bondsHeld;
    let ptsi = 0n;
    for (const address of [...users, "payee"]) {
      const balance = world.balances(address);
      expect(balance.bond >= 0n && balance.ptsi >= 0n).toBe(true);
      bonds += balance.bond;
      ptsi += balance.ptsi;
      const position = world.position(address);
      expect(position.collateral >= 0n && position.debt >= 0n).toBe(true);
    }
    // No bond is created or lost.
    expect(bonds).toBe(bondsIssued);
    // 1. PTSI in circulation is exactly what people hold.
    expect(ptsi).toBe(world.ptsiSupply());
    // 5. The collateral is worth at least the PTSI in circulation.
    expect(health.bondsHeld * world.price().navAccrued).toBeGreaterThanOrEqual(world.ptsiSupply() * SCALE);
  }

  /** After every operation the bonds held match the books, no bond or PTSI appears or is lost, and no loan passes its limit. */
  it("holds after every step of 150 sequences of 60 random operations", () => {
    for (let sequence = 0; sequence < 150; sequence += 1) {
      const random = prng(1000 + sequence);
      const world = new MockWorld({ seed: false });
      for (const user of users) world.faucet(user);
      const bondsIssued = BigInt(users.length) * units(10_000);
      const amount = () => BigInt(Math.floor(random() * 3_000 * 1e7)) + 1n;

      for (let step = 0; step < 60; step += 1) {
        const user = users[Math.floor(random() * users.length)];
        const roll = Math.floor(random() * 10);
        const operation: Operation | null =
          roll === 0 ? { kind: "deposit", user, amount: amount() }
          : roll === 1 ? { kind: "mint", user, amount: amount() }
          : roll === 2 ? { kind: "repay", user, amount: amount() }
          : roll === 3 ? { kind: "withdraw", user, amount: amount() }
          : roll === 4 ? { kind: "pay", user, to: random() < 0.5 ? "payee" : users[0], amount: amount() }
          : roll === 5 ? { kind: "sell", user, bondAmount: amount() }
          : roll === 6 ? { kind: "redeem", caller: user, ptsiAmount: amount() }
          : roll === 7 ? { kind: "redeem_from", caller: user, ptsiAmount: amount(), target: users[Math.floor(random() * users.length)] }
          : roll === 8 ? { kind: "send", user, to: random() < 0.5 ? "payee" : users[0], amount: amount() }
          : null;
        if (operation === null) {
          world.advance(Math.floor(random() * 30 * HOUR));
        } else {
          const debtBefore = world.position(user).debt;
          try {
            world.execute(user, operation);
            if (operation.kind === "send") expect(world.position(user).debt).toBe(debtBefore);
            // 3. A successful mint, pay or withdrawal never leaves the position above the limit.
            if (operation.kind === "mint" || operation.kind === "pay" || operation.kind === "withdraw") {
              if (world.position(user).debt > 0n) expect(world.limit(user).overLimit).toBe(false);
            }
          } catch (error) {
            expect((error as Error).name).toBe("PotosiError");
            expect(world.position(user).debt).toBe(debtBefore);
          }
        }
        check(world, bondsIssued);
      }
    }
  });
});

describe("the books under random issuer actions", () => {
  const users = ["u0", "u1", "u2"];

  /** Whatever the issuer freezes, takes or returns, the books explain every bond that is held or missing. */
  it("keeps collateral + reserve == bonds held + shortfall + unbooked in 100 sequences", () => {
    for (let sequence = 0; sequence < 100; sequence += 1) {
      const random = prng(5000 + sequence);
      const pick = () => users[Math.floor(random() * users.length)];
      const amount = (most: number) => BigInt(Math.floor(random() * most * 1e7)) + 1n;
      const world = new MockWorld({ seed: false });
      for (const user of users) world.faucet(user);
      // Kept apart from the world: what the issuer took and nobody has settled. Below zero it is an excess.
      let open = 0n;

      for (let step = 0; step < 80; step += 1) {
        const user = pick();
        const before = world.position(user);
        const attempt = (action: () => void) => {
          try {
            action();
            return true;
          } catch (error) {
            expect((error as Error).name).toBe("PotosiError");
            return false;
          }
        };
        const run = (operation: Operation) => attempt(() => void world.execute(user, operation));
        switch (Math.floor(random() * 14)) {
          case 0:
            run({ kind: "deposit", user, amount: amount(2_000) });
            break;
          case 1:
            run({ kind: "mint", user, amount: amount(1_000) });
            break;
          case 2:
            run({ kind: "repay", user, amount: amount(500) });
            break;
          case 3:
            if (run({ kind: "withdraw", user, amount: amount(1_000) })) expect(open <= 0n).toBe(true);
            break;
          case 4:
            run({ kind: "sell", user, bondAmount: amount(200) });
            break;
          case 5:
            if (run({ kind: "redeem", caller: user, ptsiAmount: amount(200) })) expect(open <= 0n).toBe(true);
            break;
          case 6:
            world.issuerFreeze(user);
            break;
          case 7:
            world.issuerUnfreeze(user);
            break;
          case 8: {
            const taken = amount(800);
            if (attempt(() => world.issuerClawback(taken))) open += taken;
            break;
          }
          case 9: {
            const returned = amount(300);
            world.issuerReturn(returned);
            open -= returned;
            break;
          }
          case 10: {
            run({ kind: "sync_freeze", user });
            const charged = before.collateral - world.position(user).collateral;
            open = open < 0n ? 0n : open - charged;
            break;
          }
          case 11:
            world.adminWriteOffLoss();
            if (open > 0n) open = 0n;
            break;
          case 12:
            attempt(() => world.adminReleasePosition(user));
            break;
          default:
            world.adminSetExitOnly(random() < 0.3);
        }

        const health = world.health();
        const collateral = users.reduce((sum, owner) => sum + world.position(owner).collateral, 0n);
        expect(health.bondsExpected).toBe(collateral + world.reserve());
        // An excess is bonds held above the books, which `unbooked` does not count.
        expect(health.bondsExpected - health.bondsHeld - health.shortfall).toBe(open);
        expect(health.unbooked).toBe(open > 0n ? open : 0n);
      }
    }
  });
});
