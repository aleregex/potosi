/** The market sentence of the page, from the figure that `pnpm market:figure --update` read on mainnet (docs/market.md). */
import figure from "@/docs/evidence/market-figure.json";

export interface MarketFigure {
  readAt: string;
  /** Whole dollars. */
  dollars: { total: number; lending: number };
}

const whole = (dollars: number) => `$${dollars.toLocaleString("en-US")}`;

export function marketFact({ readAt, dollars: { total, lending } }: MarketFigure = figure) {
  const share = (lending / total) * 100;
  const day = new Date(readAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return {
    headline: `$${Math.round(total / 1e6)} million of a tokenized Treasury bond sits on Stellar. ${share < 1 ? "Almost none" : `${share.toFixed(0)}%`} of it backs a loan.`,
    source: `Read from Stellar mainnet on ${day}: ${whole(total)} of the bond USTRY, of which ${whole(lending)} is in lending pools.`,
  };
}
