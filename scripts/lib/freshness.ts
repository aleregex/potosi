/**
 * How often the real price sources of USTRY would have been recent enough for
 * the price contract, for each age limit it could have. No network, no files.
 * See docs/freshness.md.
 */
import { DAY, HOUR, type Params } from "../../lib/potosi/params.ts";
import { navAccrued } from "../../lib/potosi/pricing.ts";
import type { Point } from "./accrual.ts";
import { FEED_DECIMALS } from "./accrual.ts";

/** One update of the market feed. */
export interface Reading {
  /** The time the reading is of, which is what the contract looks at. */
  timestamp: number;
  /** When the ledger stored it: before that nobody could read it. */
  writtenAt: number;
  /** Dollars with 7 decimals, rounded down as the contract does. null when the update carried no price for the bond. */
  price: bigint | null;
}

/** The updates of one UTC day, and where Horizon keeps the first of them. */
export interface ReadingsDay {
  cursor: string;
  readings: Reading[];
}

/** Seconds between two updates of the feed. */
export const STEP = 300;
/** The age limits compared. */
export const CANDIDATES = [2, 6, 12, 24, 26, 48].map((hours) => hours * HOUR);
/** The share of time dollars have to be available. */
export const TARGET = 0.99;

/**
 * One line of text a day: the time of the first reading, then for each one the
 * seconds until it was stored and its price as a difference with the one
 * before. `2^` in front means that it came two steps after, not one.
 */
export function packDay({ cursor, readings }: ReadingsDay): [string, number, string] {
  const start = readings[0].timestamp;
  let time = start - STEP;
  let last = 0n;
  const items = readings.map(({ timestamp, writtenAt, price }) => {
    const steps = (timestamp - time) / STEP;
    if (!Number.isInteger(steps) || steps < 1) throw new Error(`a reading of ${timestamp} does not follow one of ${time}`);
    time = timestamp;
    const change = price === null ? "-" : String(price - last);
    if (price !== null) last = price;
    return `${steps === 1 ? "" : `${steps}^`}${writtenAt - timestamp}:${change}`;
  });
  return [cursor, start, items.join(" ")];
}

export function unpackDay([cursor, start, text]: [string, number, string]): ReadingsDay {
  let timestamp = start - STEP;
  let last = 0n;
  const readings = text.split(" ").map((item) => {
    const [, steps, lag, change] = /^(?:(\d+)\^)?(-?\d+):(-|-?\d+)$/.exec(item) ?? [];
    if (lag === undefined) throw new Error(`"${item}" is not a reading`);
    timestamp += STEP * Number(steps ?? 1);
    if (change !== "-") last += BigInt(change);
    return { timestamp, writtenAt: timestamp + Number(lag), price: change === "-" ? null : last };
  });
  return { cursor, readings };
}

/** A share of the time, and the longest it was not so without a break. */
interface Share {
  secs: number;
  longestGapSecs: number;
}

export interface LimitResult {
  limitSecs: number;
  official: Share;
  market: Share;
  both: Share;
  /** Both recent enough, and both within the band around the official value: dollars are issued and bonds given. */
  works: Share;
}

export interface Freshness {
  from: number;
  to: number;
  updates: number;
  /** Updates without a price for the bond. */
  withoutPrice: number;
  /** Most time between two market readings. */
  longestStepSecs: number;
  results: LimitResult[];
  /** The shortest limit that reaches the target, or null. */
  chosen: number | null;
  /** Market reading against the official value with interest, in hundredths of a basis point. */
  distance: { lowest: number; median: number; highest: number };
}

const officialPrice = (point: Point) => point.value / 10n ** BigInt(FEED_DECIMALS - 7);

/**
 * Walks the time from the moment both feeds had a value to the end of the
 * shorter history. Between two updates nothing changes but the ages, so each
 * stretch is counted by the second, with the contract's comparison: a reading
 * exactly as old as the limit still counts.
 */
export function analyseFreshness(points: Point[], readings: Reading[], params: Params): Freshness {
  const events = [
    ...points.map((point) => ({ at: point.writtenAt, official: point, market: undefined })),
    ...readings.map((reading) => ({ at: reading.writtenAt, official: undefined, market: reading })),
  ].sort((a, b) => a.at - b.at);
  const from = Math.max(points[0].writtenAt, readings[0].writtenAt);
  const to = Math.min(points[points.length - 1].writtenAt, readings[readings.length - 1].writtenAt);

  const meter = () => ({ secs: 0, longestGapSecs: 0, gap: 0 });
  const add = (share: ReturnType<typeof meter>, good: number, length: number) => {
    share.secs += good;
    // The good part comes first: ages only grow until the next update.
    if (good > 0) share.gap = 0;
    share.gap += length - good;
    share.longestGapSecs = Math.max(share.longestGapSecs, share.gap);
  };
  const results = CANDIDATES.map((limitSecs) => ({ limitSecs, official: meter(), market: meter(), both: meter(), works: meter() }));
  const distances: number[] = [];

  let official: Point | undefined;
  let market: Reading | undefined;
  events.forEach((event, i) => {
    if (event.official) official = event.official;
    if (event.market) market = event.market;
    const start = Math.max(event.at, from);
    const length = Math.min(events[i + 1]?.at ?? to, to) - start;
    if (!official || !market || length <= 0) return;
    const accrued = navAccrued(officialPrice(official), Math.max(0, start - official.timestamp), params);
    if (event.market?.price) distances.push(Number(((event.market.price - accrued) * 1_000_000n) / accrued));
    const near = (price: bigint) => {
      const gap = price > accrued ? price - accrued : accrued - price;
      return gap * 10_000n <= accrued * BigInt(params.maxDeviationBps);
    };
    // Of two readings the contract takes the lower one for new dollars and the higher one for redemptions.
    const agree = market.price !== null && near(market.price) && near(officialPrice(official));
    for (const result of results) {
      const recent = (timestamp: number) => Math.min(length, Math.max(0, timestamp + result.limitSecs + 1 - start));
      const one = recent(official.timestamp);
      const other = market.price === null ? 0 : recent(market.timestamp);
      const both = Math.min(one, other);
      add(result.official, one, length);
      add(result.market, other, length);
      add(result.both, both, length);
      add(result.works, agree ? both : 0, length);
    }
  });

  const share = ({ secs, longestGapSecs }: ReturnType<typeof meter>): Share => ({ secs, longestGapSecs });
  const shares = results.map((result) => ({
    limitSecs: result.limitSecs,
    official: share(result.official),
    market: share(result.market),
    both: share(result.both),
    works: share(result.works),
  }));
  distances.sort((a, b) => a - b);
  return {
    from,
    to,
    updates: readings.length,
    withoutPrice: readings.filter(({ price }) => price === null).length,
    longestStepSecs: readings.reduce((most, { timestamp }, i) => (i === 0 ? 0 : Math.max(most, timestamp - readings[i - 1].timestamp)), 0),
    results: shares,
    chosen: shares.find(({ works }) => works.secs / (to - from) >= TARGET)?.limitSecs ?? null,
    distance: { lowest: distances[0], median: distances[Math.floor(distances.length / 2)], highest: distances[distances.length - 1] },
  };
}

/** Rounded down, so that a share never looks better than it was. */
export const percent = (secs: number, total: number) => `${(Math.floor((secs / total) * 100_000) / 1_000).toFixed(3)}%`;
export const hours = (secs: number) => (secs < HOUR ? `${Math.ceil(secs / 60)} min` : `${(secs / HOUR).toFixed(1)} h`);
export const days = (secs: number) => (secs / DAY).toFixed(1);
