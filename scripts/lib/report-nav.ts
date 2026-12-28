/**
 * A price round: what to publish on testnet given the real bond's newest
 * official value on mainnet. scripts/report-nav.ts runs it, and so does the
 * web app when a visitor arrives (services/prices). Nothing here reads a
 * network or sends anything: whoever runs a round brings the ways to do it.
 */
import { HOUR } from "../../lib/potosi/params.ts";
import { isNextRelease } from "../../lib/potosi/release.ts";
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

/**
 * The next step from a false value back to `nav`: `nav` itself, or as near to it
 * as the contract accepts now. Values of a theft or a mistake have to be walked
 * back, because no contract rule lets a report jump over the limit.
 */
export function recoveryStep(nav: bigint, now: bigint, rules: ReportRules): bigint {
  const lowest = recentValues(rules.recent, Number(now))
    .map((value) => value.nav - (value.nav * BigInt(rules.maxJumpBps)) / 10_000n)
    .reduce((highest, limit) => (limit > highest ? limit : highest));
  const highest = highestAllowed(now, rules);
  return nav < lowest ? lowest : nav > highest ? highest : nav;
}

/** Why the round must end with an error, or null. `last` is what testnet held before it. */
export function failureOf(decision: Decision, last: NavPoint, now: bigint): string | null {
  if (decision.kind === "too-large") {
    return (
      `the real value ${dollars(decision.point.nav, 7)} is more than ${decision.maxJumpBps} bps away from ` +
      `${dollars(decision.from, 7)}, a value testnet held in the last 24 hours. The contract rejects it, and steps in ` +
      "between would be invented values, so nothing was reported. If testnet holds a false value, --recover walks it back"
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

// ---- The round ----

/** One of the stand-in price sources, as deployments/testnet.json records it. */
export interface Source {
  standsFor: string;
  contractId: string;
  decimals: number;
  spreadBps: number;
}

/** What a source says for an official value: in its own decimals, moved by its spread. */
export function sourcePrice(nav: bigint, { decimals, spreadBps }: Source): bigint {
  // `nav` has 7 decimals; every stand-in has 7 or more.
  const scaled = nav * 10n ** BigInt(decimals - 7);
  return (scaled * BigInt(10_000 + spreadBps)) / 10_000n;
}

/** How a round reads the two networks and signs on testnet. */
export interface RoundPorts {
  lastReport(): Promise<NavPoint>;
  reportRules(last: NavPoint): Promise<ReportRules>;
  /** The newest official value on mainnet. An unreadable one is an answer, not a failure. */
  readMainnet(): Promise<Reading>;
  /** Close time of testnet's latest ledger. */
  ledgerTime(): Promise<bigint>;
  /** Sends `report_nav` and returns its hash, or null when another round reported first. */
  report(point: NavPoint): Promise<string | null>;
  /** Writes one source's reading. */
  publish(source: Source, price: bigint, timestamp: bigint): Promise<void>;
  log(line: string): void;
}

/** Sets every source around `nav`, one after the other. */
export async function refreshSources(ports: Pick<RoundPorts, "publish">, sources: Source[], nav: bigint, timestamp: bigint): Promise<void> {
  for (const source of sources) await ports.publish(source, sourcePrice(nav, source), timestamp);
}

/** What the stand-in sources are set around. */
export type Follow = "real" | "testnet";

/**
 * The contracts of docs/release.md get sources that can contradict them. The
 * ones before it keep the round they were deployed with: they need a reading
 * under 2 hours old, so a mainnet that does not answer, or a real value that
 * they may not take yet, would stop every loan on the site.
 */
export const followOf = (record: object): Follow => (isNextRelease(record) ? "real" : "testnet");

/**
 * Copies the real value if it is newer, then refreshes the sources. Returns why
 * somebody has to look at it, or null.
 *
 * With "real" the sources are set around the real value, whatever testnet holds:
 * they are there to contradict a false official value, so they never repeat it,
 * and without a mainnet reading they are left to get old. With "testnet" they
 * are set around the value testnet holds after the round (docs/security.md#s-16).
 */
export async function mirrorRound(ports: RoundPorts, sources: Source[], follow: Follow): Promise<string | null> {
  const last = await ports.lastReport();
  const real = await ports.readMainnet();
  const now = await ports.ledgerTime();
  const decision = decide(real, last, now, await ports.reportRules(last));
  if (decision.kind === "report") {
    const hash = await ports.report(decision.point);
    ports.log(hash === null ? "another round reported first" : describe(real, decision, last, now, hash));
  } else {
    ports.log(describe(real, decision, last, now));
  }
  if (follow === "testnet") {
    await refreshSources(ports, sources, (await ports.lastReport()).nav, now);
  } else if ("error" in real || decision.kind === "unreadable") {
    ports.log("the sources were not refreshed: there is no real value to set them around");
  } else {
    await refreshSources(ports, sources, toNav(real.value), now);
  }
  return failureOf(decision, last, now);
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
