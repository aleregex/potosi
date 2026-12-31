import { describe, expect, it } from "vitest";
import { closeSeizes } from "../close-line";
import { runClosing } from "../closing";
import { MockWorld, VAULT_ADDRESS } from "../mock/world";
import { DAY, LIVE_PARAMS } from "../params";
import { SCALE } from "../units";
import { expectReject, units } from "./helpers";

/** The first price in docs/vault.md, and the one two or more reports later: 2.30% lower in all. */
const PRICE = 10_850_000n;
const FALLEN = 10_600_000n;

/** 1,000 bonds at 1.0850000 with the largest loan, and somebody with dollars. Nobody reports by themselves. */
function scene(): MockWorld {
  const world = new MockWorld({ seed: false });
  world.setReporterHalted(true);
  for (const who of ["owner", "closer"]) world.faucet(who);
  world.execute("closer", { kind: "deposit", user: "closer", amount: units(5_000) });
  world.execute("closer", { kind: "mint", user: "closer", amount: units(2_000) });
  world.execute("owner", { kind: "deposit", user: "owner", amount: units(1_000) });
  world.execute("owner", { kind: "mint", user: "owner", amount: world.limit("owner").available });
  return world;
}

/** The value goes to `target`, by reports that the price contract takes. */
function fallTo(world: MockWorld, target: bigint): void {
  while (world.price().nav > target) {
    world.advance(DAY);
    const lowest = world.price().nav - world.price().nav / 100n;
    world.reportNav(lowest > target ? lowest : target, world.now());
  }
}

describe("closing a loan over the line", () => {
  it("pays and gives what docs/vault.md says, to the unit", () => {
    const world = scene();
    expect(world.position("owner")).toMatchObject({ collateral: units(1_000), debt: 976_5000000n });
    fallTo(world, FALLEN);
    const before = world.balances("closer");
    expect(world.close("closer", "owner")).toEqual({ result: "reported", since: world.now() });
    world.advance(DAY - 1);
    expectReject(() => world.close("closer", "owner"), "NotClosable");
    world.advance(1);
    const supply = world.ptsiSupply();
    expect(world.close("closer", "owner")).toEqual({ result: "closed", paid: 976_5000000n, seized: 939_6509433n, price: FALLEN });
    expect(world.position("owner")).toEqual({ collateral: 60_3490567n, debt: 0n, state: "active" });
    expect(world.balances("closer")).toEqual({ bond: before.bond + 939_6509433n, ptsi: before.ptsi - 976_5000000n });
    expect(world.ptsiSupply()).toBe(supply - 976_5000000n);
    expect(world.health()).toMatchObject({ unbooked: 0n, bondsHeld: units(5_000) + 60_3490567n });
    // What is left is the owner's, and nothing remains to be closed.
    world.execute("owner", { kind: "withdraw", user: "owner", amount: 60_3490567n });
    expect(world.close("closer", "owner")).toEqual({ result: "healthy" });
  });

  it("leaves a loan under the line alone, however old the price is", () => {
    const world = scene();
    expect(world.close("closer", "owner")).toEqual({ result: "healthy" });
    world.advance(5 * DAY);
    expect(world.limit("owner").overLimit).toBe(true);
    expect(world.close("closer", "owner")).toEqual({ result: "healthy" });
    expect(world.position("owner").debt).toBe(976_5000000n);
  });

  it("starts the wait again when the loan was found under the line in between", () => {
    const world = scene();
    fallTo(world, FALLEN);
    world.close("closer", "owner");
    world.execute("owner", { kind: "repay", user: "owner", amount: units(5) });
    expect(world.close("closer", "owner")).toEqual({ result: "healthy" });
    world.execute("closer", { kind: "pay", user: "closer", to: "owner", amount: 1n });
    fallTo(world, 10_500_000n);
    expect(world.close("closer", "owner")).toEqual({ result: "reported", since: world.now() });
    expectReject(() => world.close("closer", "owner"), "NotClosable");
  });

  it("needs a price, a caller with the whole debt, and nobody frozen", () => {
    const world = scene();
    fallTo(world, FALLEN);
    world.close("closer", "owner");
    world.advance(DAY);
    expectReject(() => world.close("stranger", "owner"), "InsufficientBalance");
    for (const who of ["owner", "closer"]) {
      world.issuerFreeze(who);
      expectReject(() => world.close("closer", "owner"), "PositionFrozen");
      world.issuerUnfreeze(who);
    }
    world.issuerFreeze(VAULT_ADDRESS);
    expectReject(() => world.close("closer", "owner"), "VaultFrozen");
    world.issuerUnfreeze(VAULT_ADDRESS);
    world.issuerClawback(1n);
    expectReject(() => world.close("closer", "owner"), "UnbookedLoss");
    world.issuerReturn(1n);
    for (const name of ["Reflector", "RedStone"]) world.tamperOracle(name, { failing: true });
    expectReject(() => world.close("closer", "owner"), "NotEnoughOracles");
    for (const name of ["Reflector", "RedStone"]) world.tamperOracle(name, { failing: false });
    // A refused call changed nothing: the wait that had started still counts.
    expect(world.close("closer", "owner").result).toBe("closed");
  });

  it("never gives more bonds than the loan has", () => {
    // Worth 1,000.00 with 990.00 owed: 2% more than the debt would be 1,009.80.
    expect(closeSeizes({ collateral: units(1_000), debt: units(990) }, SCALE)).toBe(units(1_000));
    expect(closeSeizes({ collateral: units(1_000), debt: units(900) }, SCALE)).toBe(units(918));
  });

  it("survives a reload of the page while the wait runs", () => {
    const world = scene();
    fallTo(world, FALLEN);
    world.close("closer", "owner");
    const again = MockWorld.restore(world.save())!;
    again.advance(DAY);
    expect(again.close("closer", "owner").result).toBe("closed");
  });
});

describe("the case on Break It", () => {
  const run = runClosing();

  it("changes no rule: the wait is the deployed one and each report falls 1% at most", () => {
    expect(run.delaySecs).toBe(LIVE_PARAMS.closeDelaySecs);
    expect(run.early).toEqual({ errorName: "NotClosable", code: 306 });
    // Three falls of 1%, because after two the loan is still under 92%.
    expect(run.reports).toBe(3);
    expect(run.priceBefore).toBe(PRICE);
    expect(run.priceAfter).toBeGreaterThanOrEqual((PRICE * 970_299n) / 1_000_000n);
    expect(run.borrowed).toBeGreaterThan(run.line);
  });

  it("says who paid what and who got which bonds as the ledger has it", () => {
    const { borrower, closer } = run;
    expect(run.paid).toBe(run.borrowed);
    expect(closer.before.ptsi - closer.after.ptsi).toBe(run.paid);
    expect(closer.after.bond - closer.before.bond).toBe(run.seized);
    expect(borrower.before.collateral - borrower.after.collateral).toBe(run.seized);
    expect(borrower.after).toMatchObject({ debt: 0n, state: "active", ptsi: run.borrowed });
    // 2% of the debt, less what rounding keeps.
    expect(run.gained).toBeLessThanOrEqual(run.paid / 50n);
    expect(run.gained).toBeGreaterThan(run.paid / 50n - 10n);
  });
});
