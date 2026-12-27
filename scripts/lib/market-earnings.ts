/**
 * What the vault's fees would add up to. A size, not a forecast: the inputs
 * that nobody has measured are assumptions, named here and written in
 * docs/market.md next to every result.
 */
export interface Fees {
  sellFeeBps: number;
  redeemFeeBps: number;
}

export const ASSUMPTIONS = {
  /** Bonds in the example, in dollars. */
  example: 1_000_000,
  /** Dollars issued per 100 of bonds. The limit is 90 with a fresh price and falls to 80 as it ages. */
  borrowedPercent: 80,
  /** Times a year the issued dollars go once through both fees. */
  turns: [0, 1, 4],
  /** The part of a market that uses the vault, in percent. */
  adoptedPercent: [100, 1],
};

export interface Earned {
  borrowed: number;
  sell: number;
  redeem: number;
  total: number;
}

/** Whole dollars a year, rounded down. */
export function earned(bonds: number, turns: number, fees: Fees): Earned {
  const borrowed = Math.floor((bonds * ASSUMPTIONS.borrowedPercent) / 100);
  const fee = (bps: number) => Math.floor((borrowed * turns * bps) / 10_000);
  const sell = fee(fees.sellFeeBps);
  const redeem = fee(fees.redeemFeeBps);
  return { borrowed, sell, redeem, total: sell + redeem };
}
