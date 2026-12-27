// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DAY, DEFAULT_PARAMS, HOUR } from "../../lib/potosi/params";
import {
  analyse,
  compare,
  errorOf,
  everyPair,
  impliedRate,
  limitHistory,
  silence,
  skipUpdates,
  summarize,
  toNav,
  type Point,
} from "../../scripts/lib/accrual";
import { renderChart } from "../../scripts/lib/accrual-chart";
import { main, readHistory, writeHistory } from "../../scripts/lib/accrual-main";
import { renderReport } from "../../scripts/lib/accrual-report";
import { join, ledgerUrl, type LedgerRecord } from "../../scripts/lib/accrual-source";

const START = 1_800_000_000;
const ONE = 100_000_000n; // 1 dollar with the feed's 8 decimals

/** A value every 12 hours that changes by `step` each time. */
const series = (count: number, step: bigint): Point[] =>
  Array.from({ length: count }, (_, i) => ({
    timestamp: START + i * 12 * HOUR,
    value: ONE + BigInt(i) * step,
    writtenAt: START + i * 12 * HOUR,
  }));

describe("one interval", () => {
  it("adds half a day of the contract's rate in 12 hours", () => {
    const [from, to] = series(2, 0n);
    // 1.0000000 at 0.0000800 a day is 0.0000400 in half a day.
    expect(compare(from, to)).toMatchObject({ elapsedSecs: 12 * HOUR, accrued: 10_000_400n, official: 10_000_000n });
    expect(compare(from, to).error).toBe(400);
  });

  it("counts the time until the value was stored, not until the time it is for", () => {
    const [from, to] = series(2, 0n);
    const late = { ...to, writtenAt: to.writtenAt + 12 * HOUR };
    expect(compare(from, late).accrued).toBe(10_000_800n);
  });

  it("stops accruing at the 7-day cap", () => {
    const at = (days: number): Point => ({ ...series(1, 0n)[0], timestamp: START + days * DAY, writtenAt: START + days * DAY });
    expect(compare(at(0), at(7)).accrued).toBe(10_005_600n);
    expect(compare(at(0), at(30)).accrued).toBe(10_005_600n);
  });
});

describe("the borrowing limit over a history", () => {
  const later = (hours: number): Point => ({ timestamp: START + hours * HOUR, value: ONE, writtenAt: START + hours * HOUR });

  it("stays at the top while no value gets old", () => {
    expect(limitHistory(series(5, 0n))).toEqual({ oldestSecs: 12 * HOUR, lowestBps: 9000, belowTopShare: 0 });
  });

  it("falls with the longest silence, and counts only the time after the first 12 hours", () => {
    // 42 hours is half way from 12 to 72, so half of the way from 90% to 80%.
    expect(limitHistory([later(0), later(42), later(50)])).toEqual({ oldestSecs: 42 * HOUR, lowestBps: 8500, belowTopShare: 30 / 50 });
  });

  it("counts the age from the time a value is for, also when it was stored late", () => {
    const late = { ...later(0), writtenAt: START + 20 * HOUR };
    expect(limitHistory([late, later(30)])).toMatchObject({ oldestSecs: 30 * HOUR, belowTopShare: 1 });
  });
});

describe("rounding", () => {
  it("cuts the eighth decimal, never rounds it up", () => {
    expect(toNav(108_462_309n)).toBe(10_846_230n);
  });

  it("rounds the accrual down", () => {
    const from = { timestamp: START, value: 108_393_400n, writtenAt: START };
    const to = { ...from, timestamp: START + 10, writtenAt: START + 10 };
    // 10839340 * 800 * 10 / (10^7 * 86400) = 0.1004, which is nothing.
    expect(compare(from, to).accrued).toBe(10_839_340n);
    expect(compare(from, to).error).toBe(0);
  });

  it("shows an error of any size as at least one thousandth, with its sign", () => {
    expect(errorOf(10_000_000_001n, 10_000_000_000n)).toBe(1);
    expect(errorOf(9_999_999_999n, 10_000_000_000n)).toBe(-1);
    expect(errorOf(10_001_000n, 10_000_000n)).toBe(1000);
  });
});

describe("a rising series", () => {
  it("has no overshoot when the bond grows faster than the rate", () => {
    const s = summarize(skipUpdates(series(20, 6_000n), 0));
    expect(s).toMatchObject({ count: 19, overshoots: 0, worst: null });
    expect(s.furthestBelow).toBeGreaterThan(0);
    expect(s.largestAbs).toBe(s.furthestBelow);
  });

  it("overshoots every time when the bond grows slower than the rate", () => {
    const s = summarize(skipUpdates(series(20, 3_000n), 0));
    expect(s).toMatchObject({ count: 19, overshoots: 19, overshootsWithoutFall: 19 });
  });

  it("does not count an accrual equal to the official value", () => {
    expect(summarize(skipUpdates(series(2, 4_000n), 0)).overshoots).toBe(0);
  });
});

describe("flat and falling series", () => {
  it("overshoots on a flat series, with no fall to blame", () => {
    expect(summarize(skipUpdates(series(5, 0n), 0))).toMatchObject({
      overshoots: 4,
      overshootsWithoutFall: 4,
      overshootsOnRepeat: 4,
    });
  });

  it("detects and counts every fall, and names the largest", () => {
    const points = series(20, 6_000n);
    points[3] = { ...points[3], value: points[2].value - 20_000n };
    const s = summarize(skipUpdates(points, 0));
    expect(s).toMatchObject({ overshoots: 1, overshootsWithoutFall: 0 });
    expect(s.worst?.to).toBe(points[3]);
    expect(analyse(points).falls).toHaveLength(1);
  });

  it("is above a falling value even with no accrual at all", () => {
    const still = { ...DEFAULT_PARAMS, accrualRatePerDay: 0n };
    expect(summarize(skipUpdates(series(4, -1_000n), 0, still)).overshoots).toBe(3);
  });
});

describe("missed updates", () => {
  it("compares each value with the one after the missed ones", () => {
    const points = series(10, 3_000n);
    const list = skipUpdates(points, 2);
    expect(list).toHaveLength(7);
    expect(list[0]).toMatchObject({ from: points[0], to: points[3], elapsedSecs: 36 * HOUR });
    expect(summarize(list).worst!.error).toBeGreaterThan(summarize(skipUpdates(points, 0)).worst!.error);
  });

  it("gives nothing when more updates are missed than there are", () => {
    expect(skipUpdates(series(3, 0n), 5)).toEqual([]);
    expect(() => summarize([])).toThrow(/no intervals/);
  });

  it("finds the first value after a silence", () => {
    const points = series(10, 0n);
    expect(silence(points, 70 * HOUR)[0].to).toBe(points[6]);
    expect(silence(points, 72 * HOUR)).toHaveLength(4);
  });

  it("compares every pair", () => {
    expect(everyPair(series(4, 0n))).toHaveLength(6);
  });
});

describe("the real rate", () => {
  it("is in the contract's unit", () => {
    const points = series(3, 5_000n);
    expect(impliedRate(points[0], points[2])).toBeCloseTo(1000);
  });
});

describe("joining archived ledgers", () => {
  const points = series(19, 1n);
  const records: LedgerRecord[] = [
    { ledger: 30, created: false, values: points.slice(9, 19) },
    { ledger: 20, created: false, values: points.slice(0, 10) },
    { ledger: 10, created: true, values: points.slice(0, 1) },
  ];

  it("gives every value once, oldest first", () => {
    const { points: joined, ledgers } = join(records);
    expect(joined.map((p) => p.timestamp)).toEqual(points.map((p) => p.timestamp));
    expect(ledgers).toEqual([30, 20, 10]);
  });

  it("fails when a value is missing or the beginning was not reached", () => {
    const hole = [{ ...records[0], values: points.slice(10, 19) }, ...records.slice(1)];
    expect(() => join(hole)).toThrow(/a value is missing/);
    expect(() => join(records.slice(0, 2))).toThrow(/first value/);
  });

  it("names the archive file of a ledger", () => {
    expect(ledgerUrl(66_086_477)).toMatch(/\/FC102FFF--66048000-66111999\/FC0F99B2--66086477\.xdr\.zst$/);
  });
});

describe("the committed evidence", () => {
  const text = readFileSync("docs/evidence/accrual-history.json", "utf8");
  const file = readHistory(text);
  const a = analyse(file.points);

  it("is written by the script and matches the page and the chart", () => {
    expect(writeHistory(file)).toBe(text);
    expect(readFileSync("docs/evidence/accrual-history.svg", "utf8")).toBe(renderChart(a));
    expect(readFileSync("docs/accrual.md", "utf8")).toBe(
      renderReport(a, file.capturedAt, file.ledgers.length),
    );
  });

  it("says plainly that the accrual price overshoots", () => {
    expect(a.single.overshoots).toBeGreaterThan(0);
    expect(renderReport(a, file.capturedAt, 1)).toContain("**The strict claim does not hold.**");
  });

  it("refuses unknown figures and mixed options", async () => {
    await expect(main(["--offline", "--expect", "luck=1"])).rejects.toThrow(/use name=value/);
    await expect(main(["--expect", "points=1"])).rejects.toThrow(/needs --offline/);
    await expect(main(["--offline", "--latest"])).rejects.toThrow(/only one/);
  });
});
