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
  /** "yours": the account's bonds. "one": one bond, while the account has no history to show. "projection": nothing of it has happened. */
  of: "yours" | "one" | "projection";
  /** Of "yours", what was gained since the start of the stretch. Of the others, what the bonds are worth. */
  series: SeriesPoint[];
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

/** What the bonds gained since the first ones came, also after a sale. null when the operations or the official values do not reach that far. */
export function gainedInAll(operations: readonly Activity[], bonds: bigint, history: ValueHistory, accrual: Accrual): bigint | null {
  const steps = holdings(operations, bonds);
  if (steps === null || valueAt(history, accrual, steps[0].since) === null) return null;
  return held(steps, history, accrual, steps[0].since).gained;
}

export function growthIn(stretch: Stretch, { operations, bonds, value }: Account, history: ValueHistory, accrual: Accrual): Growth {
  const { now, values } = history;
  if (stretch === "ahead") {
    const gained = growthOver(value, accrual, 365);
    return { of: "projection", series: [{ time: now, value }, { time: now + 365 * DAY, value: value + gained }], gained };
  }
  const start = values[0]?.since ?? now;
  const from = Math.max(start, now - DAYS[stretch] * DAY);
  const steps = holdings(operations, bonds);
  if (steps !== null && bonds > 0n && now - Math.max(steps[0].since, start) >= YOUNG_SECS) {
    return { of: "yours", ...held(steps, history, accrual, from) };
  }
  const series = values.length === 0 ? [] : seriesBetween(history, accrual, SCALE, from, now);
  return { of: "one", series, gained: series.length === 0 ? 0n : series[series.length - 1].value - series[0].value };
}
