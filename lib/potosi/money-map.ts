/**
 * The proportions of the money map: how full the vault is, where today's limit
 * and the close line fall, and how many bars and coins stand for an amount.
 * Presentation only. Every rule it needs comes from the pricing helpers.
 */
import type { PriceInfo } from "./client";
import { closeLine } from "./close-line";
import { DEFAULT_PARAMS, type Params } from "./params";
import { maxDebt } from "./pricing";
import type { Money } from "./story";
import { SCALE, mulDivFloor } from "./units";

/** The most bars and coins the picture has room for. */
export const MOST_BARS = 15;
export const MOST_COINS = 20;

/** An amount drawn as equal pieces: `count` of them, the last one possibly cut. */
export interface Pieces {
  /** What one whole piece stands for. */
  each: bigint;
  count: number;
}

export interface MoneyMap {
  /** True when no bonds are locked. */
  empty: boolean;
  /** Value of the locked bonds, the full width of the vault. null without a price. */
  value: bigint | null;
  /** Dollars owed, today's limit and the close line, as shares of that value from 0 to 1. */
  owed: number;
  limit: number | null;
  close: number | null;
  state: "fine" | "above-limit" | "above-close";
  /** Bonds in the wallet and in the vault, in bars of the same size. */
  walletBars: Pieces;
  lockedBars: Pieces;
  /** Dollars in the wallet. */
  coins: Pieces;
}

/** `part` over `whole` as a number from 0 to 1. */
function share(part: bigint, whole: bigint): number {
  if (whole <= 0n || part <= 0n) return 0;
  return part >= whole ? 1 : Number((part * 1_000_000n) / whole) / 1_000_000;
}

/** The smallest of 1, 10, 100... whole units that needs at most `most` pieces. */
function pieceSize(total: bigint, most: number): bigint {
  let each = SCALE;
  while (total > each * BigInt(most)) each *= 10n;
  return each;
}

const pieces = (amount: bigint, each: bigint): Pieces => ({ each, count: Number((amount * 100n) / each) / 100 });

export function moneyMap(
  money: Pick<Money, "bond" | "ptsi" | "collateral" | "debt">,
  price: Pick<PriceInfo, "mintPrice" | "maxLtvBps"> | null,
  params: Pick<Params, "closeLtvBps"> = DEFAULT_PARAMS,
): MoneyMap {
  const { bond, ptsi, collateral, debt } = money;
  const empty = collateral === 0n;
  const mintPrice = price?.mintPrice ?? null;
  const bar = pieceSize(bond + collateral, MOST_BARS);
  const coin = pieceSize(ptsi > debt ? ptsi : debt, MOST_COINS);
  const drawn = { walletBars: pieces(bond, bar), lockedBars: pieces(collateral, bar), coins: pieces(ptsi, coin) };

  if (price === null || mintPrice === null) {
    return { empty, value: null, owed: 0, limit: null, close: null, state: "fine", ...drawn };
  }
  const value = mulDivFloor(collateral, mintPrice, SCALE);
  const cap = maxDebt(collateral, mintPrice, price.maxLtvBps);
  const line = closeLine({ collateral, debt }, mintPrice, params);
  return {
    empty,
    value,
    owed: share(debt, value),
    limit: empty ? null : share(cap, value),
    close: empty ? null : share(line.amount ?? 0n, value),
    state: line.over ? "above-close" : debt > cap ? "above-limit" : "fine",
    ...drawn,
  };
}

/** The amount shown on the way from one number to the next. `progress` goes from 0 to 1. */
export function amountBetween(from: bigint, to: bigint, progress: number): bigint {
  if (progress >= 1) return to;
  if (progress <= 0) return from;
  return from + ((to - from) * BigInt(Math.round(progress * 10_000))) / 10_000n;
}
