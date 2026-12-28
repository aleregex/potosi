// @vitest-environment node
import { describe, expect, it } from "vitest";
import { DAY, DEFAULT_PARAMS, HOUR } from "../../lib/potosi/params";
import {
  ALARM_AGE_SECS,
  decide,
  describe as line,
  failureOf,
  highestAllowed,
  recoveryStep,
  isReal,
  type NavPoint,
  type Reading,
  type ReportRules,
} from "../../scripts/lib/report-nav";

const NOW = 1_798_200_000n;
const last: NavPoint = { nav: 10_000_000n, timestamp: NOW - BigInt(12 * HOUR) };
/** A mainnet value with 8 decimals, one hour old. */
const real = (value: bigint, timestamp = Number(NOW) - HOUR) => ({ value, timestamp });
const rules = (before: NavPoint): ReportRules => ({
  maxJumpBps: DEFAULT_PARAMS.maxNavJumpBps,
  minGapSecs: DEFAULT_PARAMS.minReportGapSecs,
  recent: [{ nav: before.nav, since: Number(before.timestamp) }],
});
const decided = (reading: Reading, before = last, against = rules(before)) => decide(reading, before, NOW, against);

describe("what the reporter does with the real value", () => {
  it("reports a newer value with the feed's own time", () => {
    expect(decided(real(100_050_000n))).toEqual({
      kind: "report",
      point: { nav: 10_005_000n, timestamp: NOW - BigInt(HOUR) },
    });
  });

  it("cuts the eighth decimal, never rounds it up", () => {
    expect(decided(real(100_000_019n))).toMatchObject({ point: { nav: 10_000_001n } });
  });

  it("reports the same value again when its time is newer", () => {
    expect(decided(real(100_000_000n)).kind).toBe("report");
  });

  it("reports nothing when the time is the same or older, whatever the value", () => {
    for (const age of [0, 1, HOUR]) {
      expect(decided(real(100_050_000n, Number(last.timestamp) - age))).toEqual({ kind: "not-newer" });
    }
    expect(decided(real(100_050_000n, Number(last.timestamp) + HOUR)).kind).toBe("report");
  });

  it("reports nothing dated after the latest ledger", () => {
    expect(decided(real(100_050_000n, Number(NOW) + 1))).toEqual({ kind: "future" });
    expect(decided(real(100_050_000n, Number(NOW))).kind).toBe("report");
  });

  it("accepts a step of exactly 1% either way and refuses one unit more", () => {
    expect(decided(real(101_000_000n)).kind).toBe("report");
    expect(decided(real(99_000_000n)).kind).toBe("report");
    expect(decided(real(101_000_010n)).kind).toBe("too-large");
    expect(decided(real(98_999_990n)).kind).toBe("too-large");
  });

  it("reports nothing within an hour of the last report, by its time or by its arrival", () => {
    const reading = real(100_050_000n, Number(last.timestamp) + HOUR - 1);
    expect(decided(reading)).toEqual({ kind: "too-soon" });
    expect(failureOf(decided(reading), last, NOW)).toBeNull();
    const arrived = (ago: number) => ({ ...rules(last), recent: [{ nav: last.nav, since: Number(NOW) - ago }] });
    expect(decided(real(100_050_000n), last, arrived(HOUR - 1))).toEqual({ kind: "too-soon" });
    expect(decided(real(100_050_000n), last, arrived(HOUR)).kind).toBe("report");
  });

  it("does not wait on the first price contract, which has no such rule", () => {
    const first = { ...rules(last), minGapSecs: 0 };
    expect(decided(real(100_050_000n, Number(last.timestamp) + 1), last, first).kind).toBe("report");
  });

  it("measures the step from every value of the last 24 hours, not only the current one", () => {
    const now = Number(NOW);
    const replaced = (ago: number) => ({
      ...rules(last),
      recent: [{ nav: 10_100_000n, since: now - 3 * DAY }, { nav: last.nav, since: now - ago }],
    });
    const lower = real(99_980_000n);
    expect(decided(lower, last, replaced(DAY - 1))).toMatchObject({ kind: "too-large", from: 10_100_000n });
    expect(decided(lower, last, replaced(DAY)).kind).toBe("report");
    expect(highestAllowed(NOW, replaced(DAY - 1))).toBe(10_100_000n);
  });

  it("walks a false value back in steps the contract accepts", () => {
    const now = Number(NOW);
    const held = { ...rules(last), recent: [{ nav: 9_500_000n, since: now - 2 * DAY }] };
    expect(recoveryStep(10_000_000n, NOW, held)).toBe(9_595_000n);
    expect(recoveryStep(9_000_000n, NOW, held)).toBe(9_405_000n);
    expect(recoveryStep(9_510_000n, NOW, held)).toBe(9_510_000n);
    // An hour after a step the older value still counts, so there is no second one.
    const stepped = { ...held, recent: [...held.recent, { nav: 9_595_000n, since: now - HOUR }] };
    expect(recoveryStep(10_000_000n, NOW, stepped)).toBe(9_595_000n);
  });

  it("invents nothing when mainnet gives no usable value", () => {
    expect(decided({ error: "timeout" })).toEqual({ kind: "unreadable", reason: "timeout" });
    expect(decided(real(0n)).kind).toBe("unreadable");
    expect(decided(real(9n)).kind).toBe("unreadable");
  });
});

describe("when a round fails", () => {
  const unreadable = decided({ error: "timeout" });
  const aged = (secs: bigint) => ({ ...last, timestamp: NOW - secs });

  it("lets an unreadable mainnet pass until testnet's value is over 72 hours old", () => {
    expect(ALARM_AGE_SECS).toBe(259_200n);
    expect(failureOf(unreadable, aged(259_200n), NOW)).toBeNull();
    expect(failureOf(unreadable, aged(259_201n), NOW)).toMatch(/over 72 h old/);
  });

  it("fails on a step the contract would refuse", () => {
    expect(failureOf(decided(real(102_000_000n)), last, NOW)).toMatch(/more than 100 bps away/);
  });

  it("does not fail on a report or a value that is not newer", () => {
    expect(failureOf(decided(real(100_050_000n)), last, NOW)).toBeNull();
    expect(failureOf({ kind: "not-newer" }, aged(300_000n), NOW)).toBeNull();
  });
});

describe("the log line", () => {
  it("puts the mainnet reading next to the testnet report, on one line", () => {
    const reading = real(100_050_009n);
    expect(line(reading, decided(reading), last, NOW, "abc")).toBe(
      "mainnet: USTRY 1.00050009 of 2026-12-25T11:00:00Z (1.0 h old) | " +
        "testnet: report_nav 1.0005000 of 2026-12-25T11:00:00Z (1.0 h old) tx abc",
    );
  });

  it("says why nothing was reported and what testnet keeps", () => {
    const reading = real(100_050_000n, Number(last.timestamp));
    expect(line(reading, decided(reading), last, NOW)).toMatch(
      /\| testnet: not newer, nothing reported; stays at 1\.0000000 of .* \(12\.0 h old\)$/,
    );
    const failed = { error: "line one\n  line two" };
    expect(line(failed, decided(failed), last, NOW)).toMatch(/^mainnet: unreadable \(line one line two\) \| testnet: nothing/);
  });
});

describe("whether testnet's value is a real one", () => {
  it("needs the same time and the same value, cut to 7 decimals", () => {
    const point = { nav: 10_846_230n, timestamp: 1_798_112_650n };
    const stored = { value: 108_462_309n, timestamp: 1_798_112_650 };
    expect(isReal(point, [stored])).toBe(true);
    expect(isReal(point, [{ ...stored, value: 108_462_400n }])).toBe(false);
    expect(isReal(point, [{ ...stored, timestamp: 1_798_112_651 }])).toBe(false);
  });
});
