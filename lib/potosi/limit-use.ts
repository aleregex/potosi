/** How much of its limit an account uses, and what that means for its bonds. */
import type { Limit } from "./client";
import { DEFAULT_PARAMS } from "./params";
import type { Statement } from "./statement";
import { BPS, SCALE } from "./units";

/**
 * "none": nothing is owed. "calm": far from any line. "near": the debt passed
 * the share from which somebody else may swap dollars for some of the bonds.
 * "over": it passed the line from which bonds are sold to pay it. "paused":
 * there is no limit today, because no price is fresh enough.
 */
export type LimitState = "none" | "calm" | "near" | "over" | "paused";

export interface LimitUse {
  state: LimitState;
  /** Whole percent of the limit in use, rounded up, at most 100. */
  percent: number;
  /** Whole percent the bonds' value can still fall before some are sold, rounded down. */
  fall: number;
}

export function limitUse({ owed, keptValue }: Pick<Statement, "owed" | "keptValue">, { maxDebt }: Pick<Limit, "maxDebt">): LimitUse {
  if (owed === 0n) return { state: "none", percent: 0, fall: 100 };
  const { closeLtvBps, redeemFromMinLtvBps } = DEFAULT_PARAMS;
  const over = (line: number) => owed * BPS > keptValue * BigInt(line);
  const used = maxDebt === 0n ? 100n : (owed * 100n + maxDebt - 1n) / maxDebt;
  // The value at which the debt is exactly on the line, as a share of today's.
  const line = keptValue * BigInt(closeLtvBps);
  const left = line === 0n ? 100n : (owed * BPS * 100n + line - 1n) / line;
  return {
    state: over(closeLtvBps) ? "over" : maxDebt === 0n ? "paused" : over(redeemFromMinLtvBps) ? "near" : "calm",
    percent: Number(used > 100n ? 100n : used),
    fall: Number(left > 100n ? 0n : 100n - left),
  };
}

/**
 * The value under which the deposited bonds put a debt over the close line, in
 * whole cents and rounded up: never told as lower than it is.
 */
export function closingValue(owed: bigint): bigint {
  const cent = SCALE / 100n;
  const line = BigInt(DEFAULT_PARAMS.closeLtvBps) * cent;
  return ((owed * BPS + line - 1n) / line) * cent;
}
