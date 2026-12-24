/**
 * The rules the Break It attacks are judged by on testnet. Two callers share
 * them: `pnpm break-it` (scripts/), against the shared deployment, and the
 * Break It screen (./soroban/scenario), against the visitor's own contracts.
 *
 * No imports: `node` runs the script directly, and cannot follow the ones of
 * the app.
 */

/** One unit of an amount with 7 decimals. */
export const ONE = 10_000_000n;
export const BPS = 10_000n;

// ------------------------------------------------------- what is tried

/** Bonds behind an attack on the limit. */
export const COLLATERAL = 100n * ONE;
/** Left unused below the limit, which can fall a little while the data ages. */
export const MARGIN = ONE / 10n;
/** What the owner allows the agent: bonds per operation, per day, and in all. */
export const AGENT_PER_OPERATION = 10n * ONE;
export const AGENT_PER_DAY = 100n * ONE;
export const AGENT_ALLOWANCE = 50n * ONE;
/** About a day of ledgers, for the bond allowance. */
export const ALLOWANCE_LEDGERS = 17_280;
/**
 * The source that lies: the lowest of the three. With it dropped, the lower of
 * the two left is the same reading as the honest median, so the price does not
 * move.
 */
export const LIAR = "Reflector";

/** One unit more than what is left of a limit. */
export const oneAbove = (limit: bigint, debt: bigint) => limit - debt + 1n;

// ------------------------------------------------------------ verdicts

export interface Check {
  what: string;
  ok: boolean;
}

/** An attack was rejected as expected only if it made checks and all held. */
export function failures(checks: Check[]): string[] {
  if (checks.length === 0) return ["nothing was checked"];
  return checks.filter((check) => !check.ok).map((check) => check.what);
}

/** The contract error a failed call names, or `null` when it names none. */
export function contractErrorCode(text: string): number | null {
  const code = text.match(/Error\(Contract, #(\d+)\)/)?.[1];
  return code === undefined ? null : Number(code);
}

// ---------------------------------------------------- the lying source

const DAY = 86_400n;

export interface PriceParams {
  accrual_rate_per_day: string | number;
  accrual_cap_secs: number;
  oracle_range_bps: number;
  oracle_max_age_secs: number;
}

export interface Reading {
  name: string;
  decimals: number;
  price: bigint;
  timestamp: number;
}

/** A reading with 7 decimals, rounded down, as the price contract rescales it. */
export function normalize(price: bigint, decimals: number): bigint {
  return decimals <= 7
    ? price * 10n ** BigInt(7 - decimals)
    : price / 10n ** BigInt(decimals - 7);
}

/** Whether the contract's median takes this reading. `anchor` is the accrual price. */
export function counted(
  reading: Reading,
  anchor: bigint,
  now: number,
  params: PriceParams,
): boolean {
  const price = normalize(reading.price, reading.decimals);
  const age = now - reading.timestamp;
  const gap = price > anchor ? price - anchor : anchor - price;
  return (
    price > 0n &&
    age >= 0 &&
    age <= params.oracle_max_age_secs &&
    gap * BPS <= anchor * BigInt(params.oracle_range_bps)
  );
}

/**
 * A price 5% above the highest honest one, in the oracle's own decimals. It is
 * measured from the accrual price too, when that is higher, so that it is
 * always outside the 5% the contract accepts.
 */
export function lyingPrice(others: Reading[], accrued: bigint, decimals: number): bigint {
  const top = others
    .map((reading) => normalize(reading.price, reading.decimals))
    .reduce((a, b) => (a > b ? a : b), accrued);
  const lie = (top * 10_500n) / BPS + 100n;
  return lie * 10n ** BigInt(decimals - 7);
}

/**
 * The most `mint_price` can have risen by accrual in `elapsed` seconds, with
 * one unit for the rounding of the two reads.
 */
export function accrualTolerance(nav: bigint, elapsed: number, params: PriceParams): bigint {
  const rate = BigInt(params.accrual_rate_per_day);
  return (nav * rate * BigInt(elapsed)) / (ONE * DAY) + 1n;
}

// --------------------------------------------------------- the weekend

const HOUR = 3600;

export interface Schedule {
  fresh_secs: number;
  aged_secs: number;
  pause_secs: number;
  ltv_fresh_bps: number;
  ltv_aged_bps: number;
}

/** As in docs/price.md. */
export const DOCUMENTED_SCHEDULE: Schedule = {
  fresh_secs: 12 * HOUR,
  aged_secs: 72 * HOUR,
  pause_secs: 96 * HOUR,
  ltv_fresh_bps: 9_000,
  ltv_aged_bps: 8_000,
};

export function isDocumented(params: Schedule): boolean {
  return Object.entries(DOCUMENTED_SCHEDULE).every(
    ([name, value]) => params[name as keyof Schedule] === value,
  );
}

/**
 * The mint limit by age of the official value. It repeats `maxLtvBps` of
 * ./pricing.ts, which `node` cannot import directly; tests/unit/break-it.test.ts
 * compares the two.
 */
export function maxLtvBps(age: number, params: Schedule): number {
  if (age <= params.fresh_secs) return params.ltv_fresh_bps;
  if (age > params.pause_secs) return 0;
  if (age >= params.aged_secs) return params.ltv_aged_bps;
  const range = params.ltv_fresh_bps - params.ltv_aged_bps;
  const span = params.aged_secs - params.fresh_secs;
  // Rounded up, so the limit rounds down.
  return params.ltv_fresh_bps - Math.ceil((range * (age - params.fresh_secs)) / span);
}

/** Whether a limit read between two ages is the one the schedule gives. */
export const followsSchedule = (ltv: number, before: number, after: number, params: Schedule) =>
  ltv <= maxLtvBps(before, params) && ltv >= maxLtvBps(after, params);
