/** At what pace bonds earn: today's rule in money, and what a past stretch would make in a year. */
import type { Accrual } from "./client";
import { DAY } from "./params";
import { growthOver, type SeriesPoint } from "./statement";
import { SCALE } from "./units";

export interface Earnings {
  day: bigint;
  month: bigint;
  year: bigint;
}

/** What bonds worth `value` earn at today's rate. A month is a twelfth of the year, so that the two agree. */
export function earningsAt(value: bigint, accrual: Accrual): Earnings {
  const year = growthOver(value, accrual, 365);
  return { day: growthOver(value, accrual, 1), month: year / 12n, year };
}

/**
 * The growth per day between the ends of a series, with 7 decimals and without
 * compounding, like the rate of the rule: the two can be compared. null for
 * less than a day, which says nothing about a year.
 */
export function paceOf(series: readonly SeriesPoint[]): bigint | null {
  const [first, last] = [series[0], series[series.length - 1]];
  if (first === undefined || first.value <= 0n || last.time - first.time < DAY) return null;
  return ((last.value - first.value) * SCALE * BigInt(DAY)) / (first.value * BigInt(last.time - first.time));
}

/** The years the projection of Earn is drawn for: today, and each of the ten after it. */
export const PROJECTION_YEARS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export interface Projected {
  years: number;
  /** What the rate of today would add in that time. */
  gained: bigint;
  /** What the bonds would be worth then. */
  worth: bigint;
}

/**
 * What bonds worth `value` would be worth after each of `years` at today's
 * rate, without compounding, like the rule itself: a year is 365 days of the
 * rate per day, rounded down. It is no promise: the rate changes.
 */
export const projectedWorth = (value: bigint, accrual: Accrual, years: readonly number[] = PROJECTION_YEARS): Projected[] =>
  years.map((count) => {
    const gained = growthOver(value, accrual, 365 * count);
    return { years: count, gained, worth: value + gained };
  });
