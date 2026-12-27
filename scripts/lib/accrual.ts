/**
 * Replays the price contract's accrual over a history of official values.
 *
 * The arithmetic is `navAccrued` from lib/potosi/pricing.ts, the same integers
 * the contract gives. Nothing here reads a network.
 */
import { DAY, DEFAULT_PARAMS, HOUR, type Params } from "../../lib/potosi/params.ts";
import { maxLtvBps, navAccrued } from "../../lib/potosi/pricing.ts";

/** Decimals of the values the feed publishes. */
export const FEED_DECIMALS = 8;
/** One basis point, in the thousandths used for every error below. */
export const MILLI = 1000;

/** One official value as the feed stored it. Times are Unix seconds. */
export interface Point {
  /** The time the value is for. */
  timestamp: number;
  /** Dollars per bond with 8 decimals. */
  value: bigint;
  /** Close time of the ledger that stored it: when a contract could first see it. */
  writtenAt: number;
}

/** The accrual price just before an official value arrived, against that value. */
export interface Comparison {
  from: Point;
  to: Point;
  elapsedSecs: number;
  /** Both with 7 decimals. */
  accrued: bigint;
  official: bigint;
  /** Thousandths of a basis point of the official value. Positive: accrual was above it. */
  error: number;
}

export interface Summary {
  count: number;
  overshoots: number;
  /** Overshoots where the official value had not fallen: the rate alone was too fast. */
  overshootsWithoutFall: number;
  /** Of those, the ones where the feed stored the same value again. */
  overshootsOnRepeat: number;
  averageAbs: number;
  largestAbs: number;
  /** The comparison furthest above the official value, or null when none was above. */
  worst: Comparison | null;
  /** How far below at most, as a positive number. */
  furthestBelow: number;
  averageElapsedSecs: number;
}

/** Feed value to the contract's 7 decimals, rounded down as the contract does. */
export function toNav(value: bigint): bigint {
  return value / 10n;
}

/** Thousandths of a basis point, rounded away from zero so an error is never shown smaller. */
export function errorOf(accrued: bigint, official: bigint): number {
  const gap = accrued - official;
  const size = gap < 0n ? -gap : gap;
  const scaled = (size * 10_000n * BigInt(MILLI) + official - 1n) / official;
  return gap < 0n ? -Number(scaled) : Number(scaled);
}

export function compare(from: Point, to: Point, params: Params = DEFAULT_PARAMS): Comparison {
  const elapsedSecs = to.writtenAt - from.timestamp;
  const accrued = navAccrued(toNav(from.value), elapsedSecs, params);
  const official = toNav(to.value);
  return { from, to, elapsedSecs, accrued, official, error: errorOf(accrued, official) };
}

/** Every value against the one that comes after `skipped` missed updates. */
export function skipUpdates(points: Point[], skipped: number, params?: Params): Comparison[] {
  return points
    .slice(0, Math.max(0, points.length - skipped - 1))
    .map((from, i) => compare(from, points[i + skipped + 1], params));
}

/** Every value against the first one that is at least `secs` newer. */
export function silence(points: Point[], secs: number, params?: Params): Comparison[] {
  return points.flatMap((from, i) => {
    const to = points.slice(i + 1).find((p) => p.timestamp - from.timestamp >= secs);
    return to ? [compare(from, to, params)] : [];
  });
}

/** Every value against every later one, however far apart. */
export function everyPair(points: Point[], params?: Params): Comparison[] {
  return points.flatMap((from, i) => points.slice(i + 1).map((to) => compare(from, to, params)));
}

export function summarize(comparisons: Comparison[]): Summary {
  if (comparisons.length === 0) throw new Error("no intervals to compare");
  const above = comparisons.filter((c) => c.accrued > c.official);
  const sum = (of: (c: Comparison) => number) => comparisons.reduce((total, c) => total + of(c), 0);
  const below = comparisons.reduce((most, c) => Math.max(most, -c.error), 0);
  const worst = above.reduce<Comparison | null>((w, c) => (w && w.error >= c.error ? w : c), null);
  return {
    count: comparisons.length,
    overshoots: above.length,
    overshootsWithoutFall: above.filter((c) => c.to.value >= c.from.value).length,
    overshootsOnRepeat: above.filter((c) => c.to.value === c.from.value).length,
    averageAbs: sum((c) => Math.abs(c.error)) / comparisons.length,
    largestAbs: Math.max(below, worst?.error ?? 0),
    worst,
    furthestBelow: below,
    averageElapsedSecs: sum((c) => c.elapsedSecs) / comparisons.length,
  };
}

/** Growth per day in the contract's unit (7 decimals), simple, over the points' own times. */
export function impliedRate(from: Point, to: Point): number {
  const days = (to.timestamp - from.timestamp) / DAY;
  if (days <= 0) throw new RangeError("the second point must be later");
  return ((Number(to.value) / Number(from.value) - 1) * 1e7) / days;
}

/** What the borrowing limit would have been, had each value been reported the moment it was stored. */
export interface LimitHistory {
  /** The oldest the newest value ever was, when the next one was stored. */
  oldestSecs: number;
  lowestBps: number;
  /** Share of the time under the top limit. */
  belowTopShare: number;
}

export function limitHistory(points: Point[], params: Params = DEFAULT_PARAMS): LimitHistory {
  const pairs = points.slice(1).map((to, i) => ({ from: points[i], to }));
  const oldestSecs = Math.max(...pairs.map(({ from, to }) => to.writtenAt - from.timestamp));
  // The limit starts to fall `freshSecs` after the time a value is for, and a value counts from when it was stored.
  const below = pairs.reduce((sum, { from, to }) => sum + Math.max(0, to.writtenAt - Math.max(from.writtenAt, from.timestamp + params.freshSecs)), 0);
  return { oldestSecs, lowestBps: maxLtvBps(oldestSecs, params), belowTopShare: below / (points[points.length - 1].writtenAt - points[0].writtenAt) };
}

export interface Analysis {
  points: Point[];
  rows: { label: string; summary: Summary }[];
  single: Summary;
  weekend: Summary;
  every: Summary;
  rate: number;
  months: { month: string; count: number; rate: number }[];
  falls: Comparison[];
  largestRise: number;
  largestFall: number;
  longestGapSecs: number;
  limit: LimitHistory;
  /** Share of the time the newest value was within the contract's reading limit. */
  readableShare: number;
  whatIf: { rate: bigint; single: Summary; every: Summary }[];
}

export const WHAT_IF_RATES = [1000n, 900n, 800n, 700n, 500n, 0n];

export function analyse(points: Point[], params: Params = DEFAULT_PARAMS): Analysis {
  for (let i = 1; i < points.length; i++) {
    if (points[i].timestamp <= points[i - 1].timestamp) throw new Error("points are not in order");
  }
  const single = summarize(skipUpdates(points, 0, params));
  const weekend = summarize(silence(points, 72 * HOUR, params));
  const every = summarize(everyPair(points, params));
  const pairs = points.slice(1).map((to, i) => ({ from: points[i], to }));
  const steps = pairs.map(({ from, to }) => errorOf(toNav(to.value), toNav(from.value)));
  const span = points[points.length - 1].timestamp - points[0].timestamp;
  const readable = pairs.reduce(
    (total, { from, to }) => total + Math.min(to.timestamp - from.timestamp, params.oracleMaxAgeSecs),
    0,
  );
  const byMonth = Map.groupBy(points, (p) => new Date(p.timestamp * 1000).toISOString().slice(0, 7));
  return {
    points,
    rows: [
      { label: "None missed", summary: single },
      ...[1, 2, 4].map((k) => ({
        label: `${k} missed`,
        summary: summarize(skipUpdates(points, k, params)),
      })),
      { label: "72 h of silence (a weekend)", summary: weekend },
      { label: "96 h of silence (minting pauses)", summary: summarize(silence(points, 96 * HOUR, params)) },
      { label: "7 days of silence (the accrual cap)", summary: summarize(silence(points, params.accrualCapSecs, params)) },
    ],
    single,
    weekend,
    every,
    rate: impliedRate(points[0], points[points.length - 1]),
    months: [...byMonth].map(([month, list]) => ({
      month,
      count: list.length,
      rate: impliedRate(list[0], list[list.length - 1]),
    })),
    falls: pairs.filter(({ from, to }) => to.value < from.value).map(({ from, to }) => compare(from, to, params)),
    largestRise: Math.max(0, ...steps),
    largestFall: Math.max(0, ...steps.map((s) => -s)),
    longestGapSecs: Math.max(...pairs.map(({ from, to }) => to.timestamp - from.timestamp)),
    limit: limitHistory(points, params),
    readableShare: readable / span,
    whatIf: WHAT_IF_RATES.map((rate) => {
      const changed = { ...params, accrualRatePerDay: rate };
      return {
        rate,
        single: summarize(skipUpdates(points, 0, changed)),
        every: summarize(everyPair(points, changed)),
      };
    }),
  };
}

/** The figures a claim may pin, as `--expect name=value`. */
export function figures(a: Analysis): Record<string, string> {
  const iso = (secs: number) => new Date(secs * 1000).toISOString().slice(0, 10);
  return {
    points: String(a.points.length),
    first: iso(a.points[0].timestamp),
    last: iso(a.points[a.points.length - 1].timestamp),
    intervals: String(a.single.count),
    overshoots: String(a.single.overshoots),
    overshootsWithoutFall: String(a.single.overshootsWithoutFall),
    falls: String(a.falls.length),
    worstSingleMilliBps: String(a.single.worst?.error ?? 0),
    worstAnySilenceMilliBps: String(a.every.worst?.error ?? 0),
    realRatePerDay: a.rate.toFixed(0),
    oldestHours: (a.limit.oldestSecs / HOUR).toFixed(1),
    lowestLimitBps: String(a.limit.lowestBps),
    belowTopPercent: (a.limit.belowTopShare * 100).toFixed(2),
    readablePercent: (a.readableShare * 100).toFixed(1),
  };
}
