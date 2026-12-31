import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DAY, DEFAULT_PARAMS, HOUR, ONE_FEED_PARAMS as P } from "../params";
import { ORACLE_NAMES } from "../mock/world";
import { classifyOracles, maxDebt, maxLtvBps, mintPrice, oracleMiddle, redeemPrice } from "../pricing";
import { SCALE } from "../units";
import { expectReject, prng, units, worldWithAlice } from "./helpers";

/** The bounds of `contracts/price` for a set with one source. */
const contract = readFileSync("contracts/price/src/pricing.rs", "utf8");
function bound(name: string): number {
  const text = new RegExp(`^pub const ONE_FEED_${name}: u(?:32|64) = ([^;]+);$`, "m").exec(contract)?.[1];
  if (text === undefined) throw new Error(`the contract has no bound ${name}`);
  return text.split(" * ").reduce((product, part) => product * (part === "DAY" ? DAY : Number(part.replaceAll("_", ""))), 1);
}

describe("the rules for a bond with one price feed", () => {
  it("are inside the bounds the contract has for them", () => {
    expect(P.minOracles).toBe(1);
    expect(P.ltvFreshBps).toBe(bound("MAX_LTV_BPS"));
    expect(P.maxDeviationBps).toBe(bound("MAX_DEVIATION_BPS"));
    expect(P.maxNavJumpBps).toBe(bound("MAX_NAV_JUMP_BPS"));
    expect(P.pauseSecs).toBe(bound("MAX_PAUSE_SECS"));
    expect(P.oracleMaxAgeSecs).toBeLessThanOrEqual(bound("MAX_ORACLE_AGE_SECS"));
  });

  it("change four of the defaults and nothing else, and the defaults stay out of those bounds", () => {
    const { ltvFreshBps, ltvAgedBps, minOracles, maxNavJumpBps } = P;
    expect(P).toEqual({ ...DEFAULT_PARAMS, ltvFreshBps, ltvAgedBps, minOracles, maxNavJumpBps });
    expect(DEFAULT_PARAMS.ltvFreshBps).toBeGreaterThan(bound("MAX_LTV_BPS"));
  });

  it.each([
    [0, 7000],
    [12 * HOUR, 7000],
    [12 * HOUR + 1, 6999],
    [42 * HOUR, 6500],
    [72 * HOUR, 6000],
    [96 * HOUR, 6000],
    [96 * HOUR + 1, 0],
  ])("data aged %i s gives a limit of %i bps", (age, expected) => {
    expect(maxLtvBps(age, P)).toBe(expected);
  });

  /** Whatever the only feed answers, a price needs it within 0.50%, and is then on the vault's side of both numbers. */
  it("take the vault's side of the two numbers, or no price", () => {
    const random = prng(22);
    for (let i = 0; i < 2_000; i++) {
      const accrued = SCALE + BigInt(Math.floor(random() * 2_000_000));
      const reading = (accrued * BigInt(9_900 + Math.floor(random() * 201))) / 10_000n;
      const gap = reading > accrued ? reading - accrued : accrued - reading;
      const readings = classifyOracles([{ name: "only", price: reading, timestamp: 0 }], 0, accrued, P);
      const { lower, upper } = oracleMiddle(readings, P);
      expect([lower, upper]).toEqual([reading, reading]);
      if (gap * 10_000n > accrued * 50n) {
        expectReject(() => mintPrice(accrued, lower, P), "PriceDeviation");
        expectReject(() => redeemPrice(accrued, accrued, upper, P), "PriceDeviation");
      } else {
        expect(mintPrice(accrued, lower, P)).toBe(reading < accrued ? reading : accrued);
        expect(redeemPrice(accrued, accrued, upper, P)).toBe(reading > accrued ? reading : accrued);
      }
    }
  });
});

describe("a loan in a simulated vault with those rules", () => {
  const [only, ...others] = ORACLE_NAMES;

  it("goes up to 70% with one feed answering, and stops when it does not", () => {
    const world = worldWithAlice({ params: P });
    for (const name of others) world.tamperOracle(name, { failing: true });
    world.execute("alice", { kind: "deposit", user: "alice", amount: units(1_000) });
    const most = maxDebt(units(1_000), world.price().mintPrice!, 7_000);
    expectReject(() => world.execute("alice", { kind: "mint", user: "alice", amount: most + 1n }), "AboveLimit");
    world.execute("alice", { kind: "mint", user: "alice", amount: most - 1n });
    world.tamperOracle(only, { failing: true });
    expectReject(() => world.execute("alice", { kind: "mint", user: "alice", amount: 1n }), "NotEnoughOracles");
    world.execute("alice", { kind: "repay", user: "alice", amount: most - 1n });
    world.execute("alice", { kind: "withdraw", user: "alice", amount: units(1_000) });
    expect(world.balances("alice").bond).toBe(units(10_000));
  });
});
