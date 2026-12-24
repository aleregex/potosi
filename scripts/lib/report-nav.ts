/**
 * The decision behind scripts/report-nav.ts: what to publish on testnet given
 * the real bond's newest official value on mainnet. Nothing here reads a
 * network or sends anything.
 */
import { HOUR } from "../../lib/potosi/params.ts";
import { recentValues, tooFarFrom, type ValueInForce } from "../../lib/potosi/pricing.ts";
import { toNav } from "./accrual.ts";

/** An official value as the price contract holds it: 7 decimals, Unix seconds. */
export interface NavPoint {
  nav: bigint;
  timestamp: bigint;
}

/** What the price contract compares a report with. */
export interface ReportRules {
  maxJumpBps: number;
  /** 0 for the first contract on testnet, which has no such rule. */
  minGapSecs: number;
  /** Oldest first, never empty. The last one is in force now. */
  recent: ValueInForce[];
}

/** What the mainnet feed answered: a value with 8 decimals, or why there is none. */
export type Reading = { value: bigint; timestamp: number } | { error: string };

export type Decision =
  | { kind: "report"; point: NavPoint }
  | { kind: "not-newer" }
  /** Dated after testnet's latest ledger: the contract would reject it. */
  | { kind: "future" }
  /** Less than `minGapSecs` after the last report. A later round, or a later value, will do. */
  | { kind: "too-soon" }
  /** `from` is the value it is too far from: the current one, or one of the last 24 hours. */
  | { kind: "too-large"; point: NavPoint; from: bigint; maxJumpBps: number }
  | { kind: "unreadable"; reason: string };

/**
 * With no mainnet reading the round only fails past this age of the official
 * value on testnet. The mint limit is then at its lowest and minting pauses
 * 24 hours later, which leaves a day to act. One failed read is not an alarm:
 * the feed writes every 12 hours and the next round tries again.
 */
export const ALARM_AGE_SECS = BigInt(72 * HOUR);

/** The contract's own rules (contracts/price/src/pricing.rs: nav_valid, report_spaced, nav_near_all). */
export function decide(real: Reading, last: NavPoint, now: bigint, rules: ReportRules): Decision {
  if ("error" in real) return { kind: "unreadable", reason: real.error };
  const point = { nav: toNav(real.value), timestamp: BigInt(real.timestamp) };
  if (point.nav <= 0n) return { kind: "unreadable", reason: `the feed answered ${real.value}` };
  if (point.timestamp <= last.timestamp) return { kind: "not-newer" };
  if (point.timestamp > now) return { kind: "future" };
  if (tooSoon(point.timestamp, last, now, rules)) return { kind: "too-soon" };
  const { maxJumpBps, recent } = rules;
  const far = tooFarFrom(point.nav, recentValues(recent, Number(now)), maxJumpBps);
  if (far) return { kind: "too-large", point, from: far.nav, maxJumpBps };
  return { kind: "report", point };
}

/** Whether a report dated `timestamp` and sent now comes too soon after the last one. */
export function tooSoon(timestamp: bigint, last: NavPoint, now: bigint, { minGapSecs, recent }: ReportRules): boolean {
  const since = recent[recent.length - 1].since;
  return Number(timestamp - last.timestamp) < minGapSecs || Number(now) - since < minGapSecs;
}

/** The highest value the contract accepts now, given those of the last 24 hours. */
export function highestAllowed(now: bigint, { maxJumpBps, recent }: ReportRules): bigint {
  return recentValues(recent, Number(now))
    .map(({ nav }) => nav + (nav * BigInt(maxJumpBps)) / 10_000n)
    .reduce((lowest, limit) => (limit < lowest ? limit : lowest));
}

/** Why the round must end with an error, or null. `last` is what testnet held before it. */
export function failureOf(decision: Decision, last: NavPoint, now: bigint): string | null {
  if (decision.kind === "too-large") {
    return (
      `the real value ${dollars(decision.point.nav, 7)} is more than ${decision.maxJumpBps} bps away from ` +
      `${dollars(decision.from, 7)}, a value testnet held in the last 24 hours. The contract rejects it, and steps in ` +
      "between would be invented values, so nothing was reported. The admin has to raise max_nav_jump_bps first, and " +
      "keep it raised for 24 hours"
    );
  }
  if (decision.kind === "unreadable" && now - last.timestamp > ALARM_AGE_SECS) {
    return `mainnet could not be read and the official value on testnet is over ${ALARM_AGE_SECS / BigInt(HOUR)} h old`;
  }
  return null;
}

/** Whether testnet's official value is one the real feed stored, value and time. */
export function isReal(last: NavPoint, stored: { value: bigint; timestamp: number }[]): boolean {
  return stored.some((p) => BigInt(p.timestamp) === last.timestamp && toNav(p.value) === last.nav);
}

// ---- The log line ----

export function dollars(amount: bigint, decimals: number): string {
  const unit = 10n ** BigInt(decimals);
  return `${amount / unit}.${String(amount % unit).padStart(decimals, "0")}`;
}

function dated(timestamp: bigint, now: bigint): string {
  const time = new Date(Number(timestamp) * 1000).toISOString().replace(".000", "");
  return `of ${time} (${(Number(now - timestamp) / HOUR).toFixed(1)} h old)`;
}

/** One line per round: the mainnet reading next to what happened on testnet. */
export function describe(real: Reading, decision: Decision, last: NavPoint, now: bigint, tx?: string): string {
  const mainnet = "error" in real
    ? `unreadable (${real.error.replace(/\s+/g, " ")})`
    : `USTRY ${dollars(real.value, 8)} ${dated(BigInt(real.timestamp), now)}`;
  const reasons = { "not-newer": "not newer", future: "dated after the last ledger", "too-soon": "too soon after the last report", "too-large": "step too large", unreadable: "nothing to mirror" };
  const testnet = decision.kind === "report"
    ? `report_nav ${dollars(decision.point.nav, 7)} ${dated(decision.point.timestamp, now)} tx ${tx}`
    : `${reasons[decision.kind]}, nothing reported; stays at ${dollars(last.nav, 7)} ${dated(last.timestamp, now)}`;
  return `mainnet: ${mainnet} | testnet: ${testnet}`;
}
