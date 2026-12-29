/**
 * How the bonds of an account grew: what they gained over a stretch of time,
 * from the official values and the account's own operations. Bonds that were
 * bought or sold are never counted as gained.
 */
import type { Activity } from "./activity";
import type { Accrual, ValueHistory } from "./client";
import { DAY } from "./params";
import { growthOver, seriesBetween, valueAt, type SeriesPoint } from "./statement";
import { SCALE, mulDivFloor } from "./units";

/** "all": since the first bonds came. "ahead": the year that comes, at today's rate. */
export type Stretch = "week" | "month" | "all" | "ahead";

export interface Growth {
  /**
   * "yours": the account's bonds. "new": they came less than an hour ago, so
   * there is nothing to draw. "one": one bond, when the operations do not
   * explain the account's. "projection": nothing of it has happened.
   */
  of: "yours" | "new" | "one" | "projection";
  /** Of "yours", what was gained since the start of the stretch. Of the others, what the bonds are worth. */
  series: SeriesPoint[];
  gained: bigint;
  /** What can be read on it: its first moment, each day (each month of a projection) and its last. */
  readings: Reading[];
}

export interface Reading {
  time: number;
  /** What the bonds of that moment were worth. */
  value: bigint;
  /** Since the start of the stretch. */
  gained: bigint;
}

const DAYS = { week: 7, month: 30, all: Infinity } as const;
/** An account younger than this has nothing to draw yet. */
const YOUNG_SECS = 3_600;

interface Holding {
  since: number;
  bonds: bigint;
}

/** How many bonds there were and since when, oldest first, or null when the operations do not explain the ones there are. */
function holdings(operations: readonly Activity[], bonds: bigint): Holding[] | null {
  const steps: Holding[] = [];
  let held = 0n;
  for (const { kind, amount, time } of [...operations].reverse()) {
    if (kind !== "faucet" && kind !== "buy" && kind !== "sell") continue;
    held += kind === "sell" ? -(amount ?? 0n) : (amount ?? 0n);
    if (held < 0n) return null;
    steps.push({ since: time, bonds: held });
  }
  return steps.length > 0 && held === bonds ? steps : null;
}

interface Account {
  operations: readonly Activity[];
  bonds: bigint;
  /** What they are worth now. */
  value: bigint;
}

const share = (bonds: bigint, change: bigint) => (change < 0n ? -mulDivFloor(bonds, -change, SCALE) : mulDivFloor(bonds, change, SCALE));

/** What the account's bonds gained from `from` on, moment by moment: each holding times what one bond went up while it lasted. */
function held(steps: readonly Holding[], history: ValueHistory, accrual: Accrual, from: number): Pick<Growth, "series" | "gained"> {
  const series: SeriesPoint[] = [];
  let gained = 0n;
  steps.forEach(({ since, bonds }, index) => {
    const start = Math.max(since, from);
    const end = steps[index + 1]?.since ?? history.now;
    if (end <= start) return;
    const one = seriesBetween(history, accrual, SCALE, start, end);
    const before = gained;
    for (const { time, value } of one) {
      gained = before + share(bonds, value - one[0].value);
      series.push({ time, value: gained });
    }
  });
  return { series, gained };
}

/** The first moment, every midnight (UTC) between, and the last one. */
function moments(from: number, to: number): number[] {
  const times = [from];
  for (let day = (Math.floor(from / DAY) + 1) * DAY; day < to; day += DAY) times.push(day);
  return [...times, to];
}

/** The same rule as `held`, asked for a day. */
function readingsOf(steps: readonly Holding[], history: ValueHistory, accrual: Accrual, series: readonly SeriesPoint[]): Reading[] {
  const [first, last] = [series[0], series[series.length - 1]];
  const at = (time: number) => valueAt(history, accrual, time) ?? 0n;
  return moments(first.time, last.time).map((time) => {
    let [bonds, gained] = [0n, 0n];
    steps.forEach((step, index) => {
      if (step.since > time) return;
      bonds = step.bonds;
      const until = Math.min(time, steps[index + 1]?.since ?? time);
      const since = Math.max(step.since, first.time);
      if (until > since) gained += share(step.bonds, at(until) - at(since));
    });
    return { time, value: mulDivFloor(bonds, at(time), SCALE), gained: time === last.time ? last.value : gained };
  });
}

/** What the bonds gained since the first ones came, also after a sale. null when the operations or the official values do not reach that far. */
export function gainedInAll(operations: readonly Activity[], bonds: bigint, history: ValueHistory, accrual: Accrual): bigint | null {
  const steps = holdings(operations, bonds);
  if (steps === null || valueAt(history, accrual, steps[0].since) === null) return null;
  return held(steps, history, accrual, steps[0].since).gained;
}

export function growthIn(stretch: Stretch, { operations, bonds, value }: Account, history: ValueHistory, accrual: Accrual): Growth {
  const { now, values } = history;
  if (stretch === "ahead") {
    const readings = Array.from({ length: 13 }, (_, month) => {
      const days = Math.round((month * 365) / 12);
      const gained = growthOver(value, accrual, days);
      return { time: now + days * DAY, value: value + gained, gained };
    });
    return { of: "projection", series: [readings[0], readings[12]].map(({ time, value: then }) => ({ time, value: then })), gained: readings[12].gained, readings };
  }
  const nothing = { series: [], gained: 0n, readings: [] };
  if (values.length === 0) return { of: "one", ...nothing };
  const start = values[0].since;
  const from = Math.max(start, now - DAYS[stretch] * DAY);
  const steps = holdings(operations, bonds);
  if (steps !== null && bonds > 0n) {
    if (now - Math.max(steps[0].since, start) < YOUNG_SECS) return { of: "new", ...nothing };
    const mine = held(steps, history, accrual, from);
    return { of: "yours", ...mine, readings: readingsOf(steps, history, accrual, mine.series) };
  }
  const series = seriesBetween(history, accrual, SCALE, from, now);
  const [first, last] = [series[0], series[series.length - 1]];
  const readings = readingsOf([{ since: first.time, bonds: SCALE }], history, accrual, series.map(({ time, value: then }) => ({ time, value: then - first.value })));
  return { of: "one", series, gained: last.value - first.value, readings };
}

/** The stretches with something of their own to draw. One that is longer than the whole history would only repeat it. */
export function stretchesOf(account: Account, history: ValueHistory, accrual: Accrual): Stretch[] {
  const { series } = growthIn("all", account, history, accrual);
  if (series.length === 0) return ["ahead"];
  const span = series[series.length - 1].time - series[0].time;
  return [...(["week", "month"] as const).filter((stretch) => span > DAYS[stretch] * DAY), "all", "ahead"];
}
