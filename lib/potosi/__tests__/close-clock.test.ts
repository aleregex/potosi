import { describe, expect, it } from "vitest";
import { DEPLOYED_FROM } from "../../../scripts/lib/wasm-hashes";
import { closeLine, closeTerms } from "../close-line";
import { MockClient } from "../mock/client";
import { MockWorld } from "../mock/world";
import { DAY, HOUR, LIVE_PARAMS, LIVE_REPORT_LIFE_SECS } from "../params";
import { expectReject, units } from "./helpers";

/** Reports the most that the price contract takes, a day apart, until the loan of `owner` is over the line. */
function fallOver(world: MockWorld): void {
  for (let left = 10; world.close("anybody", "owner").result === "healthy"; left -= 1) {
    if (left === 0) throw new Error("the loan did not pass the line");
    world.advance(DAY);
    const { nav } = world.price();
    world.reportNav(nav - nav / 100n, world.now());
  }
}

/** The largest loan on 1,000 bonds, reported over the line a moment ago. */
function reported(): MockWorld {
  const world = new MockWorld({ seed: false });
  world.setReporterHalted(true);
  for (const who of ["owner", "closer"]) world.faucet(who);
  world.execute("closer", { kind: "deposit", user: "closer", amount: units(5_000) });
  world.execute("closer", { kind: "mint", user: "closer", amount: units(2_000) });
  world.execute("owner", { kind: "deposit", user: "owner", amount: units(1_000) });
  world.execute("owner", { kind: "mint", user: "owner", amount: world.limit("owner").available });
  fallOver(world);
  return world;
}

const clockOf = (world: MockWorld) => new MockClient(world, "owner").closeClock("owner");
const repay = (world: MockWorld, amount: bigint) => world.execute("owner", { kind: "repay", user: "owner", amount });

describe("the clock of a loan reported over the close line", () => {
  it("is off for a loan nobody reported", async () => {
    const world = new MockWorld({ seed: false });
    expect(await clockOf(world)).toEqual({ since: null, delaySecs: LIVE_PARAMS.closeDelaySecs });
    expect(closeTerms(await clockOf(world), world.now())).toBeNull();
  });

  it("says from when the loan can be closed, to the second", async () => {
    const world = reported();
    const since = world.now();
    const terms = async () => closeTerms(await clockOf(world), world.now());
    expect(await terms()).toEqual({ since, until: since + DAY, due: false });
    world.advance(DAY - 1);
    expect(await terms()).toMatchObject({ due: false });
    expectReject(() => world.close("closer", "owner"), "NotClosable");
    world.advance(1);
    expect(await terms()).toMatchObject({ due: true });
    expect(world.close("closer", "owner").result).toBe("closed");
    expect(await terms()).toBeNull();
  });

  /** A smaller part than in the outside review's Test B, so that the second fall fits in the days that the report counts. */
  it("is still told to an owner who gave a part back, and a fall while the report counts gives no new day", async () => {
    const world = reported();
    const since = world.now();
    world.advance(HOUR);
    repay(world, world.position("owner").debt / 100n);
    const over = () => closeLine(world.position("owner"), world.price().mintPrice).over;
    expect(over()).toBe(false);
    // Reports only: calling `close` in between would clear the clock.
    for (let step = 0; step < 2; step += 1) {
      world.advance(DAY);
      const { nav } = world.price();
      world.reportNav(nav - nav / 100n, world.now());
    }
    expect(over()).toBe(true);
    expect(closeTerms(await clockOf(world), world.now())).toEqual({ since, until: since + DAY, due: true });
    expect(world.close("closer", "owner").result).toBe("closed");
  });

  /** The outside review's Test B: a tenth given back an hour later, a month in good health, and a second fall. */
  it("gives a new day to an owner who gave a part back, once the report has run out", async () => {
    const world = reported();
    const since = world.now();
    world.advance(HOUR);
    repay(world, world.position("owner").debt / 10n);
    world.advance(3 * DAY - HOUR);
    expect(closeTerms(await clockOf(world), world.now())).toEqual({ since, until: since + DAY, due: true });
    world.advance(1);
    expect(closeTerms(await clockOf(world), world.now())).toBeNull();
    world.advance(27 * DAY);
    for (let step = 0; step < 10; step += 1) {
      world.advance(DAY);
      const { nav } = world.price();
      world.reportNav(nav - nav / 100n, world.now());
    }
    expect(closeLine(world.position("owner"), world.price().mintPrice).over).toBe(true);
    expect(closeTerms(await clockOf(world), world.now())).toBeNull();
    const again = world.now();
    expect(world.close("closer", "owner").result).toBe("reported");
    expect(closeTerms(await clockOf(world), world.now())).toEqual({ since: again, until: again + DAY, due: false });
    world.advance(DAY - 1);
    expectReject(() => world.close("closer", "owner"), "NotClosable");
    world.advance(1);
    expect(world.close("closer", "owner").result).toBe("closed");
  });

  it.each<[string, (world: MockWorld) => unknown]>([
    ["everything is given back", (world) => repay(world, world.position("owner").debt)],
    ["somebody calls close on the healthy loan", (world) => (repay(world, units(200)), world.close("closer", "owner"))],
    ["more dollars are taken", (world) => (repay(world, units(200)), world.execute("owner", { kind: "mint", user: "owner", amount: units(1) }))],
    ["dollars are paid to somebody", (world) => (repay(world, units(200)), world.execute("owner", { kind: "pay", user: "owner", to: "closer", amount: units(1) }))],
    ["bonds are withdrawn", (world) => (repay(world, units(200)), world.execute("owner", { kind: "withdraw", user: "owner", amount: units(1) }))],
  ])("stops when %s, as in the vault on testnet", async (_, act) => {
    const world = reported();
    act(world);
    expect((await clockOf(world)).since).toBeNull();
  });

  it("goes on when bonds are added, as in the vault on testnet", async () => {
    const world = reported();
    const since = world.now();
    world.execute("owner", { kind: "deposit", user: "owner", amount: units(500) });
    expect((await clockOf(world)).since).toBe(since);
  });

  it("counts for as long as the vault says", () => {
    const clock = { since: 1_000, delaySecs: DAY };
    const last = 1_000 + DAY + 2 * DAY;
    expect(closeTerms(clock, last, 2 * DAY)).toEqual({ since: 1_000, until: 1_000 + DAY, due: true });
    expect(closeTerms(clock, last + 1, 2 * DAY)).toBeNull();
    expect(closeTerms(clock, last + 365 * DAY, null)).toMatchObject({ due: true });
  });

  it("has the life of a report that the vault on testnet has", () => {
    // The vault of docs/release.md, "The second deployment", forgets a report. The one before it does not.
    expect(LIVE_REPORT_LIFE_SECS).toBe("vault" in DEPLOYED_FROM ? null : 2 * DAY);
  });
});
