/**
 * The visitor's account as the first screens state it: worked out from the
 * client's readings with the rules of pricing.ts. Pure, no network.
 */
import type { Activity } from "./activity";
import type { Accrual, Balances, Position, PriceInfo, ValueHistory } from "./client";
import { DAY, DEFAULT_PARAMS } from "./params";
import { maxDebt, navAccrued } from "./pricing";
import { BPS, SCALE, mulDivFloor } from "./units";

/** Bonds a test wallet starts with. */
export const TEST_WALLET_BONDS = 1_000n * SCALE;

/** What the vault charges on dollars that are taken or given back: contracts/vault has no fee and no interest there. */
export const COST_OF_DOLLARS = 0n;

const grown = (nav: bigint, secs: number, { ratePerDay, capSecs }: Accrual) =>
  navAccrued(nav, Math.max(0, secs), { ...DEFAULT_PARAMS, accrualRatePerDay: ratePerDay, accrualCapSecs: capSecs });

const worth = (bonds: bigint, price: bigint) => mulDivFloor(bonds, price, SCALE);

export interface Statement {
  /** Every bond of the visitor, in the wallet or kept in Potosí. */
  bonds: bigint;
  /** What they are worth in dollars. */
  value: bigint;
  /** The bonds that are kept in Potosí, and their worth. */
  kept: bigint;
  keptValue: bigint;
  /** What they earned since 00:00 UTC. */
  earnedToday: bigint;
  /** The most that may be owed against all of them. */
  limit: bigint;
  owed: bigint;
  available: bigint;
  /** How much of the limit is used, from 0 to 1. */
  usedShare: number;
  /** The most that can be given back now: what is owed, or the dollars in the wallet when they are fewer. */
  returnable: bigint;
}

export function statementOf({ balances, position }: { balances: Balances; position: Position }, price: PriceInfo): Statement {
  const bonds = balances.bond + position.collateral;
  const owed = position.debt;
  const limit = price.mintPrice === null || position.state !== "active" ? 0n : maxDebt(bonds, price.mintPrice, price.maxLtvBps);
  return {
    bonds,
    value: worth(bonds, price.navAccrued),
    kept: position.collateral,
    keptValue: worth(position.collateral, price.navAccrued),
    earnedToday: worth(bonds, earnedPerBondToday(price)),
    limit,
    owed,
    available: limit > owed ? limit - owed : 0n,
    usedShare: limit === 0n ? (owed > 0n ? 1 : 0) : Math.min(1, Number((owed * BPS) / limit) / Number(BPS)),
    returnable: owed < balances.ptsi ? owed : balances.ptsi,
  };
}

/** A difference under one cent is not one that the screens show. */
const CENT = SCALE / 100n;

/** Which of the few things that can be true of an account is true now, to say it in words. */
export type Situation = "noBonds" | "canTake" | "blocked" | "owing" | "owingFull" | "owingPaused";

export function situationOf({ bonds, owed, limit, available }: Statement): Situation {
  if (owed > 0n) {
    if (available >= CENT) return "owing";
    return limit === 0n && bonds > 0n ? "owingPaused" : "owingFull";
  }
  if (bonds === 0n) return "noBonds";
  return available >= CENT ? "canTake" : "blocked";
}

/** The account a test wallet starts with, before anything is taken: the example on the first screen. */
export const exampleStatement = (price: PriceInfo): Statement =>
  statementOf(
    { balances: { bond: TEST_WALLET_BONDS, ptsi: 0n }, position: { collateral: 0n, debt: 0n, state: "active" } },
    price,
  );

/** Accrual of one bond since 00:00 UTC, at the rule in force. */
function earnedPerBondToday({ now, nav, navTimestamp, accrual }: PriceInfo): bigint {
  const midnight = Math.floor(now / DAY) * DAY;
  // A value reported today is taken as the day's: the rule grows it from midnight.
  const from = Math.min(midnight, navTimestamp);
  const until = navTimestamp > midnight ? now - midnight + from : now;
  return grown(nav, until - from, accrual) - grown(nav, midnight - from, accrual);
}

/** What one bond was worth at `time`, or null before the first value the history has. */
export function valueAt({ values }: ValueHistory, accrual: Accrual, time: number): bigint | null {
  const inForce = values.filter(({ since }) => since <= time).at(-1);
  return inForce ? grown(inForce.nav, time - inForce.timestamp, accrual) : null;
}

export interface SeriesPoint {
  time: number;
  value: bigint;
}

/**
 * The value of `bonds` over the last `days`, or since the history begins when
 * that is later: one point at each end, and two where a report changed it.
 */
export function valueSeries(history: ValueHistory, accrual: Accrual, bonds: bigint, days: number): SeriesPoint[] {
  const { values, now } = history;
  const start = Math.max(now - days * DAY, values[0].since);
  const point = (time: number, reported: number): SeriesPoint => {
    const { nav, timestamp } = values[reported];
    return { time, value: worth(bonds, grown(nav, time - timestamp, accrual)) };
  };
  const points: SeriesPoint[] = [];
  values.forEach(({ since, timestamp }, index) => {
    const from = Math.max(start, since);
    const to = Math.min(now, values[index + 1]?.since ?? now);
    if (to < from || (to === from && index < values.length - 1)) return;
    points.push(point(from, index));
    // Growth stops after the cap, and the line has to bend there.
    const stops = timestamp + accrual.capSecs;
    if (stops > from && stops < to) points.push(point(stops, index));
    if (to > from) points.push(point(to, index));
  });
  return points;
}

export type Span = { unit: "days" | "hours"; count: number } | null;

/** How long the series really covers, in whole days or hours. null under an hour. */
export function spanOf(series: SeriesPoint[]): Span {
  const secs = series.length === 0 ? 0 : series[series.length - 1].time - series[0].time;
  if (secs >= DAY) return { unit: "days", count: Math.floor(secs / DAY) };
  if (secs >= 3_600) return { unit: "hours", count: Math.floor(secs / 3_600) };
  return null;
}

/** What the value grows in `days` at the rule's rate. */
export const growthOver = (value: bigint, { ratePerDay }: Accrual, days: number): bigint => mulDivFloor(value, ratePerDay * BigInt(days), SCALE);

/**
 * The series as points of a drawing `width` by `height`, with `margin` left
 * above and below. The height stands for `least` or more, so that a small
 * change is not drawn as a large one.
 */
export function chartPoints(series: SeriesPoint[], width: number, height: number, margin: number, least = 1n): Array<[number, number]> {
  if (series.length === 0) return [];
  const values = series.map(({ value }) => value);
  const low = values.reduce((a, b) => (a < b ? a : b));
  const high = values.reduce((a, b) => (a > b ? a : b));
  const range = high - low > least ? high - low : least;
  const first = series[0].time;
  const secs = Math.max(1, series[series.length - 1].time - first);
  return series.map(({ time, value }) => {
    const share = Number(((value - low) * 10_000n) / range) / 10_000;
    const x = series.length === 1 ? width : ((time - first) / secs) * width;
    return [Math.round(x * 100) / 100, Math.round((height - margin - share * (height - 2 * margin)) * 100) / 100];
  });
}

/**
 * What the kept bonds gained since each was put in. `operations` is the
 * account's own list, newest first. null when it does not explain `kept`, which
 * happens once the network has forgotten when they were put in.
 */
export function earnedWhileKept(operations: readonly Activity[], kept: bigint, history: ValueHistory, accrual: Accrual): bigint | null {
  const lastOut = operations.findIndex(({ kind }) => kind === "withdraw");
  const since = (lastOut === -1 ? operations : operations.slice(0, lastOut)).filter(({ kind }) => kind === "deposit" || kind === "agent_topup");
  if (kept === 0n || since.reduce((sum, { amount }) => sum + (amount ?? 0n), 0n) !== kept) return null;
  const last = history.values[history.values.length - 1];
  let earned = 0n;
  for (const { amount, time } of since) {
    const then = valueAt(history, accrual, time);
    if (then === null) return null;
    const gain = grown(last.nav, history.now - last.timestamp, accrual) - then;
    earned += ((amount ?? 0n) * gain) / SCALE;
  }
  return earned;
}

const ON_THE_PATH: readonly string[] = ["deposit", "mint", "repay", "withdraw"];

/**
 * What the last visit to the counter did, oldest first: from the bonds put in
 * for the last dollars taken until now. `operations` is newest first. Empty
 * when no dollars were taken.
 */
export function pathOperations(operations: readonly Activity[]): Activity[] {
  const taken = operations.findIndex(({ kind }) => kind === "mint");
  if (taken === -1) return [];
  const opened = operations.findIndex(({ kind }, index) => index > taken && kind === "deposit");
  return operations
    .slice(0, (opened === -1 ? taken : opened) + 1)
    .filter(({ kind }) => ON_THE_PATH.includes(kind))
    .reverse();
}

/** Three round amounts under the limit and the limit itself in whole dollars. */
export function quickChoices(available: bigint): bigint[] {
  const most = available / SCALE;
  if (most === 0n) return [];
  const step = 10n ** BigInt(most.toString().length - 1);
  return [...[1n, 3n, 5n].map((times) => times * step).filter((amount) => amount < most), most].map((amount) => amount * SCALE);
}

/** What to ask for to be refused: the room there is plus a tenth of it, in whole dollars. */
export function tooMuch(available: bigint): bigint {
  const asked = (available * 11n + 5n * SCALE) / (10n * SCALE);
  return (asked * SCALE > available ? asked : asked + 1n) * SCALE;
}
