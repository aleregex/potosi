/**
 * The vault's close line. It is measured against what the locked bonds are
 * worth, never against the borrowing limit, so the age of the official price
 * does not move it.
 */
import type { Position } from "./client";
import { DEFAULT_PARAMS, type Params } from "./params";
import { maxDebt } from "./pricing";

export interface CloseLine {
  /** Largest debt that is not over the line. null without a price. */
  amount: bigint | null;
  /** True when the debt is strictly above the line. Never true without a price. */
  over: boolean;
}

/**
 * The close line of a position at `price`, the price for getting dollars:
 * floor(collateral x price x closeLtvBps), as the vault computes it.
 */
export function closeLine(
  position: Pick<Position, "collateral" | "debt">,
  price: bigint | null,
  params: Pick<Params, "closeLtvBps"> = DEFAULT_PARAMS,
): CloseLine {
  if (price === null) return { amount: null, over: false };
  const amount = maxDebt(position.collateral, price, params.closeLtvBps);
  return { amount, over: position.debt > amount };
}
