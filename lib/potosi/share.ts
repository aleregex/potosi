/** Shares of the most there is, for a control that is dragged. It only proposes: what is sent is still read from the field. */
import { quickChoices } from "./statement";
import { SCALE } from "./units";

const HUNDREDTH = SCALE / 100n;

/** `percent` of `most`, cut to hundredths and never over it. All of it is every last unit. */
export function shareOf(most: bigint, percent: number): bigint {
  if (most <= 0n || percent <= 0) return 0n;
  if (percent >= 100) return most;
  return ((most * BigInt(Math.floor(percent))) / 100n / HUNDREDTH) * HUNDREDTH;
}

/** Which whole percent of `most` an amount is, rounded up. 100 only for all of it, 0 only for nothing. */
export function percentOf(amount: bigint, most: bigint): number {
  if (amount <= 0n || most <= 0n) return 0;
  if (amount >= most) return 100;
  const up = Number((amount * 100n + most - 1n) / most);
  return Math.min(99, up);
}

/** What a form that takes something on proposes: the largest round amount that is no more than half of what is possible, or that half. */
export const proposedAmount = (most: bigint): bigint =>
  quickChoices(most)
    .filter((amount) => amount * 2n <= most)
    .at(-1) ?? shareOf(most, 50);
