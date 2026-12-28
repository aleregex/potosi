/** What the bonds of an account earned since it has them. */
import type { Activity } from "./activity";
import type { Accrual, ValueHistory } from "./client";
import { valueAt } from "./statement";
import { SCALE, mulDivFloor } from "./units";

/**
 * What `bonds` gained since each one arrived. `operations` is the account's own
 * list. Only bonds that this list saw arrive can be counted, so the answer is
 * null when it does not explain them all: a wallet that came with its own
 * bonds, bonds sold or swapped, or operations the network has forgotten.
 */
export function earnedSinceArrival(operations: readonly Activity[], bonds: bigint, history: ValueHistory, accrual: Accrual): bigint | null {
  const arrived = operations.filter(({ kind }) => kind === "faucet" || kind === "buy");
  if (bonds === 0n || arrived.reduce((sum, { amount }) => sum + (amount ?? 0n), 0n) !== bonds) return null;
  const today = valueAt(history, accrual, history.now);
  if (today === null) return null;
  let earned = 0n;
  for (const { amount, time } of arrived) {
    const then = valueAt(history, accrual, time);
    if (then === null) return null;
    if (today > then) earned += mulDivFloor(amount ?? 0n, today - then, SCALE);
  }
  return earned;
}
