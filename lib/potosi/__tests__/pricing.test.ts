import { describe, expect, it } from "vitest";
import history from "@/docs/evidence/accrual-history.json";
import { DAY, DEFAULT_PARAMS as P, HOUR } from "../params";
import {
  classifyOracles,
  exitPrice,
  floorPrice,
  highestOfficial,
  maxDebt,
  maxLtvBps,
  mintPrice,
  navAccrued,
  oracleMedian,
  oracleMiddle,
  redeemPrice,
  redeemQuote,
  requireNewestNear,
  sellQuote,
  type OracleInput,
} from "../pricing";
import { REAL_RATE_PER_DAY } from "../mock/world";
import { SCALE } from "../units";
import { expectReject, prng } from "./helpers";

const ONE = SCALE; // 1.0000000

describe("rule 4: the mint limit falls with the age of the official price", () => {
  it.each([
    [0, 9000],
    [1, 9000],
    [12 * HOUR - 1, 9000],
    [12 * HOUR, 9000],
    [12 * HOUR + 1, 8999],
    [42 * HOUR, 8500],
    [72 * HOUR - 1, 8000],
    [72 * HOUR, 8000],
    [72 * HOUR + 1, 8000],
    [96 * HOUR - 1, 8000],
    [96 * HOUR, 8000],
    [96 * HOUR + 1, 0],
    [97 * HOUR, 0],
    [240 * HOUR, 0],
  ])("data aged %i s gives a limit of %i bps", (age, expected) => {
    expect(maxLtvBps(age, P)).toBe(expected);
  });

  it("never rises as the data gets older", () => {
    let previous = maxLtvBps(0, P);
    for (let age = 0; age <= 100 * HOUR; age += 977) {
      const current = maxLtvBps(age, P);
      expect(current).toBeLessThanOrEqual(previous);
      previous = current;
    }
  });

  it("rejects a negative age", () => {
    expect(() => maxLtvBps(-1, P)).toThrow(RangeError);
  });
});

describe("rule 3: accrual pricing", () => {
  it.each([
    [0, 10_000_000n],
    [1 * HOUR, 10_000_033n], // 33.33 rounded down
    [12 * HOUR, 10_000_400n],
    [24 * HOUR, 10_000_800n],
    [72 * HOUR, 10_002_400n],
    [96 * HOUR, 10_003_200n],
    [168 * HOUR, 10_005_600n],
    [240 * HOUR, 10_005_600n], // capped at 7 days
  ])("after %i s a value of 1.0000000 accrues to %i", (elapsed, expected) => {
    expect(navAccrued(ONE, elapsed, P)).toBe(expected);
  });

  /** The yield is an assumption of the simulation, faster than the accrual rate: this says how the two rates compare, not what a bond does. */
  it("grows no faster than the yield that the simulation assumes", () => {
    for (const hours of [0, 1, 12, 24, 72, 96, 240]) {
      const assumed = ONE + (ONE * REAL_RATE_PER_DAY * BigInt(hours * HOUR)) / (SCALE * BigInt(DAY));
      expect(navAccrued(ONE, hours * HOUR, P)).toBeLessThanOrEqual(assumed);
    }
  });

  /** What a real bond did: USTRY's official values as Stellar mainnet stored them. */
  it("was above the next real official value 82 times of 643, by at most 1.816 bps", () => {
    const points = history.points.map(({ timestamp, value }) => ({ timestamp, value: BigInt(value) }));
    // The feed has 8 decimals and the contract 7. In thousandths of a basis point, rounded up.
    const gaps = points.slice(1).map((next, index) => {
      const accrued = navAccrued(points[index].value / 10n, next.timestamp - points[index].timestamp, P);
      const official = next.value / 10n;
      return accrued > official ? ((accrued - official) * 10_000_000n + official - 1n) / official : 0n;
    });
    const above = gaps.filter((gap) => gap > 0n);
    expect([above.length, gaps.length]).toEqual([82, 643]);
    expect(above.reduce((most, gap) => (gap > most ? gap : most), 0n)).toBe(1_816n);
  });

  it("rejects negative elapsed time", () => {
    expect(() => navAccrued(ONE, -1, P)).toThrow(/^elapsed time/);
  });
});

describe("rule 3: oracle median", () => {
  const now = 1_000_000;
  const reading = (name: string, price: bigint | null, age = 0): OracleInput => ({ name, price, timestamp: now - age });
  const median = (inputs: OracleInput[]) => oracleMedian(classifyOracles(inputs, now, ONE, P), P);

  it("takes the middle of three healthy sources", () => {
    expect(median([reading("a", 9_990_000n), reading("b", 10_000_000n), reading("c", 10_020_000n)])).toBe(10_000_000n);
  });

  it("returns the shared value when all agree", () => {
    expect(median([reading("a", ONE), reading("b", ONE), reading("c", ONE)])).toBe(ONE);
  });

  it("drops a stale source and takes the lower of the two left", () => {
    const inputs = [reading("a", 9_990_000n), reading("b", 10_000_000n, P.oracleMaxAgeSecs + 1), reading("c", 10_020_000n)];
    expect(classifyOracles(inputs, now, ONE, P)[1].status).toBe("stale");
    expect(median(inputs)).toBe(9_990_000n);
  });

  it("keeps a source that is exactly at the maximum age", () => {
    const inputs = [reading("a", ONE, P.oracleMaxAgeSecs), reading("b", ONE)];
    expect(classifyOracles(inputs, now, ONE, P)[0].status).toBe("ok");
  });

  it("drops a source reporting double the price", () => {
    const inputs = [reading("a", 9_990_000n), reading("b", 20_000_000n), reading("c", 10_020_000n)];
    expect(classifyOracles(inputs, now, ONE, P)[1].status).toBe("out_of_range");
    expect(median(inputs)).toBe(9_990_000n);
  });

  it("with an even number of sources takes the lower middle value", () => {
    const inputs = [reading("a", 9_980_000n), reading("b", 9_990_000n), reading("c", 10_010_000n), reading("d", 10_020_000n)];
    expect(median(inputs)).toBe(9_990_000n);
  });

  it("fails when two of three sources are invalid", () => {
    expectReject(() => median([reading("a", ONE), reading("b", null), reading("c", 30_000_000n)]), "NotEnoughOracles");
  });

  it.each([
    ["zero", 0n],
    ["a negative", -5n],
    ["a huge value", 2n ** 100n],
    ["different decimals", 100n], // 1.00 with 2 decimals
  ])("never lets a source reporting %s into the median", (_label, price) => {
    const inputs = [reading("a", 9_999_000n), reading("liar", price), reading("c", 10_001_000n)];
    const readings = classifyOracles(inputs, now, ONE, P);
    expect(readings[1].status).not.toBe("ok");
    expect(oracleMedian(readings, P)).toBe(9_999_000n);
  });

  it.each([0n, -1n, -5n])("takes a price of %s for a failed call, not for one far from the value", (price) => {
    expect(classifyOracles([reading("a", price)], now, ONE, P)[0].status).toBe("failed");
  });

  it("keeps a source exactly 5% away, and drops it one unit further", () => {
    const status = (price: bigint) => classifyOracles([reading("a", price)], now, ONE, P)[0].status;
    expect([status(9_500_000n), status(10_500_000n)]).toEqual(["ok", "ok"]);
    expect([status(9_499_999n), status(10_500_001n)]).toEqual(["out_of_range", "out_of_range"]);
  });

  it("does not depend on the order of the sources", () => {
    const [a, b, c] = [reading("a", 9_990_000n), reading("b", ONE), reading("c", 10_020_000n)];
    for (const inputs of [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]]) expect(median(inputs)).toBe(ONE);
  });

  it("treats a failed call and a timestamp from the future as unusable", () => {
    const readings = classifyOracles([reading("a", null), reading("b", ONE, -60)], now, ONE, P);
    expect(readings.map((r) => r.status)).toEqual(["failed", "stale"]);
  });
});

describe("rule 3: mint price is the lower of accrual and median", () => {
  it("takes the accrual price when the median is higher", () => {
    expect(mintPrice(10_000_000n, 10_020_000n, P)).toBe(10_000_000n);
  });

  it("takes the median when the accrual price is higher", () => {
    expect(mintPrice(10_000_000n, 9_980_000n, P)).toBe(9_980_000n);
  });

  it("allows a gap of exactly 0.50% on either side", () => {
    expect(mintPrice(10_000_000n, 10_050_000n, P)).toBe(10_000_000n);
    expect(mintPrice(10_000_000n, 9_950_000n, P)).toBe(9_950_000n);
  });

  it("fails one unit past 0.50% on either side", () => {
    expectReject(() => mintPrice(10_000_000n, 10_050_001n, P), "PriceDeviation");
    expectReject(() => mintPrice(10_000_000n, 9_949_999n, P), "PriceDeviation");
  });

  /** The mint price stays under a value that grows at the yield the simulation assumes, or the call fails with a known error. How it compares with real values is the test on real history. */
  it("is never above a value that grows at the simulated yield, whatever the sources say", () => {
    const random = prng(7);
    for (let i = 0; i < 2_000; i += 1) {
      const nav = 9_000_000n + BigInt(Math.floor(random() * 3_000_000));
      const elapsed = Math.floor(random() * 10 * DAY);
      const assumed = nav + (nav * REAL_RATE_PER_DAY * BigInt(elapsed)) / (SCALE * BigInt(DAY));
      const accrued = navAccrued(nav, elapsed, P);
      const inputs: OracleInput[] = [0, 1, 2].map((n) => ({
        name: `o${n}`,
        price: random() < 0.15 ? null : BigInt(Math.floor(Number(nav) * (0.5 + random() * 1.5))),
        timestamp: 1_000_000 - Math.floor(random() * 4 * HOUR),
      }));
      try {
        const price = mintPrice(accrued, oracleMedian(classifyOracles(inputs, 1_000_000, accrued, P), P), P);
        expect(price).toBeLessThanOrEqual(assumed);
      } catch (error) {
        expect((error as Error).name).toBe("PotosiError");
      }
    }
  });
});

describe("what a bond costs in PTSI is the higher of the market and the last thirty days", () => {
  it("takes whichever is higher", () => {
    expect(redeemPrice(10_000_000n, 10_000_000n, 10_020_000n, P)).toBe(10_020_000n);
    expect(redeemPrice(10_000_000n, 10_000_000n, 9_980_000n, P)).toBe(10_000_000n);
  });

  it("allows a gap of exactly 0.50% on either side, and fails one unit past it", () => {
    expect(redeemPrice(10_000_000n, 10_000_000n, 10_050_000n, P)).toBe(10_050_000n);
    expect(redeemPrice(10_000_000n, 10_000_000n, 9_950_000n, P)).toBe(10_000_000n);
    expectReject(() => redeemPrice(10_000_000n, 10_000_000n, 10_050_001n, P), "PriceDeviation");
    expectReject(() => redeemPrice(10_000_000n, 10_000_000n, 9_949_999n, P), "PriceDeviation");
  });

  it("charges the highest value remembered, however far, and compares the market with accrual", () => {
    expect(redeemPrice(10_000_000n, 11_000_000n, 9_950_000n, P)).toBe(11_000_000n);
    expectReject(() => redeemPrice(10_000_000n, 11_000_000n, 10_990_000n, P), "PriceDeviation");
  });

  // As in contracts/price/src/test/memory.rs: the clock starts at eight in the morning.
  it("remembers a value for thirty whole days after the day it was replaced", () => {
    const start = 1_800_000_000;
    const flat = { ...P, accrualRatePerDay: 0n };
    const reports = [
      { nav: ONE, timestamp: start, since: start },
      { nav: 9_900_000n, timestamp: start + HOUR, since: start + HOUR },
    ];
    expect(highestOfficial(reports, start + 31 * DAY - 8 * HOUR - 1, flat)).toBe(ONE);
    expect(highestOfficial(reports, start + 31 * DAY - 8 * HOUR, flat)).toBe(9_900_000n);
  });

  it("counts what a value had grown to when it was replaced, and what the last one has now", () => {
    const report = (nav: bigint, at: number) => ({ nav, timestamp: at, since: at });
    expect(highestOfficial([report(ONE, 0), report(ONE, 5 * DAY)], 5 * DAY, P)).toBe(10_004_000n);
    expect(highestOfficial([report(ONE, 0)], 5 * DAY, P)).toBe(10_004_000n);
  });

  it("uses both middle readings when their number is even, and the same one when it is odd", () => {
    const ok = (price: bigint) => ({ name: "o", price, timestamp: 0, status: "ok" as const });
    const prices = [10_020_000n, 9_980_000n, 10_010_000n, 9_990_000n];
    expect(oracleMiddle(prices.map(ok), P)).toEqual({ lower: 9_990_000n, upper: 10_010_000n });
    expect(oracleMiddle(prices.slice(0, 3).map(ok), P)).toEqual({ lower: 10_010_000n, upper: 10_010_000n });
    expectReject(() => oracleMiddle([ok(ONE)], P), "NotEnoughOracles");
  });
});

/** The same cases, with the same numbers, as contracts/price/src/test/memory.rs. */
describe("what a bond costs without asking any source", () => {
  const report = (nav: bigint, at: number) => ({ nav, timestamp: at, since: at });

  it("is the highest value remembered plus 0.50%, rounded up", () => {
    expect(exitPrice([report(10_000n, 0)], 0, P)).toBe(10_050n);
    expect(exitPrice([report(10_001n, 0)], 0, P)).toBe(10_052n);
    expect(exitPrice([report(1n, 0)], 0, { ...P, maxDeviationBps: 25 })).toBe(2n);
  });

  it("goes on growing in a silence, past the seven days of accrual, and the report that ends it changes nothing", () => {
    // (1 + 0.0000800 x days) x 1.005, rounded up.
    for (const [days, price] of [[7, 10_055_628n], [8, 10_056_432n], [365, 10_343_460n], [1_000, 10_854_000n]] as const) {
      const now = days * DAY;
      expect(exitPrice([report(ONE, 0)], now, P)).toBe(price);
      for (const next of [9_900_000n, ONE]) expect(exitPrice([report(ONE, 0), report(next, now)], now, P)).toBe(price);
    }
    expect(highestOfficial([report(ONE, 0)], 1_000 * DAY, P)).toBe(10_005_600n);
  });

  it("forgets a value after thirty whole days, and so does the lowest", () => {
    const flat = { ...P, accrualRatePerDay: 0n };
    const start = 1_800_000_000;
    const fall = [report(ONE, start), report(9_900_000n, start + HOUR)];
    const rise = [report(9_900_000n, start), report(ONE, start + HOUR)];
    const last = start + 31 * DAY - 8 * HOUR - 1;
    expect([exitPrice(fall, last, flat), exitPrice(fall, last + 1, flat)]).toEqual([10_050_000n, 9_949_500n]);
    expect([floorPrice(rise, last), floorPrice(rise, last + 1)]).toEqual([9_900_000n, ONE]);
    // The value in force always counts, and with no accrual.
    expect(floorPrice([report(ONE, 0)], 1_000 * DAY)).toBe(ONE);
  });
});

describe("limits and fees, rounded in the vault's favor", () => {
  it("caps debt at collateral x price x limit, rounded down", () => {
    expect(maxDebt(1_000n * SCALE, 10_850_000n, 9000)).toBe(9_765_000_000n); // 976.50
    expect(maxDebt(1n, 10_850_000n, 9000)).toBe(0n);
    expect(maxDebt(2n, 10_850_000n, 9000)).toBe(1n); // 1.953 rounded down
    expect(maxDebt(1_000n * SCALE, 10_850_000n, 0)).toBe(0n);
  });

  it("charges exactly 0.20% for selling to the vault", () => {
    expect(sellQuote(1_000n * SCALE, 10_850_000n, P)).toEqual({ out: 10_828_300_000n, fee: 21_700_000n });
    expect(sellQuote(1_000n * SCALE, ONE, P)).toEqual({ out: 9_980_000_000n, fee: 20_000_000n });
  });

  it("charges exactly 0.10% for redeeming", () => {
    expect(redeemQuote(100n * SCALE, ONE, P)).toEqual({ gross: 1_000_000_000n, out: 999_000_000n, fee: 1_000_000n });
  });

  it("gives nothing for one minimum unit and never rounds up", () => {
    // 1 unit of bond at 1.085 less the fee is worth 1.08 units: 1 out, never 2.
    expect(sellQuote(1n, 10_850_000n, P)).toEqual({ out: 1n, fee: 0n });
    expect(sellQuote(1n, 9_000_000n, P).out).toBe(0n);
    expect(redeemQuote(1n, 10_850_000n, P).out).toBe(0n);
    // 3 units of PTSI at 1.085 are worth 2.76 units of bond: 2 gross, 1 out.
    expect(redeemQuote(3n, 10_850_000n, P)).toEqual({ gross: 2n, out: 1n, fee: 1n });
  });

  /** Selling and redeeming never pay out more value than they take, and no fee is negative. */
  it("never pays out more value than came in, for any amount", () => {
    const random = prng(11);
    for (let i = 0; i < 2_000; i += 1) {
      const amount = BigInt(Math.floor(random() * 1e15)) + 1n;
      const price = 9_000_000n + BigInt(Math.floor(random() * 3_000_000));
      const sold = sellQuote(amount, price, P);
      expect(sold.out * SCALE).toBeLessThanOrEqual(amount * price);
      const redeemed = redeemQuote(amount, price, P);
      expect(redeemed.out * price).toBeLessThanOrEqual(amount * SCALE);
      expect(redeemed.fee).toBeGreaterThanOrEqual(0n);
    }
  });
});

describe("the newest reading", () => {
  const now = 100 * HOUR;
  const at = (price: bigint | null, hoursAgo: number) => ({ name: `${price} ${hoursAgo}`, price, timestamp: now - hoursAgo * HOUR });
  const check = (...readings: OracleInput[]) => () => requireNewestNear(SCALE, readings, now, P);

  it("has to agree, however many older ones do", () => {
    for (const price of [9_000_000n, 9_949_999n, 10_050_001n, 11_000_000n]) {
      expectReject(check(at(SCALE, 11), at(SCALE, 11), at(price, 0)), "PriceDeviation");
      expect(check(at(price, 11), at(SCALE, 0))).not.toThrow();
    }
    for (const price of [9_950_000n, 10_050_000n]) expect(check(at(SCALE, 11), at(price, 0))).not.toThrow();
  });

  it("may be any of those written at once, and never a failure, a zero or a time to come", () => {
    expect(check(at(1n, 0), at(SCALE, 0), at(1n, 0))).not.toThrow();
    expect(check(at(null, 0), at(0n, 0), at(1n, -1), at(SCALE, 3))).not.toThrow();
  });
});

describe("the memory of the official value", () => {
  it("keeps all that a value grew in a silence once a report ends it, and caps the one in force", () => {
    const report = (day: number) => ({ nav: SCALE, timestamp: day * DAY, since: day * DAY });
    const grown = (days: bigint) => SCALE + P.accrualRatePerDay * days;
    expect(highestOfficial([report(0)], 365 * DAY, P)).toBe(grown(7n));
    expect(highestOfficial([report(0), report(365)], 365 * DAY, P)).toBe(grown(365n));
    expect(highestOfficial([report(0), report(365)], 396 * DAY, P)).toBe(grown(7n));
  });
});
