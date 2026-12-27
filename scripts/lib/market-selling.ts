/**
 * What a holder of USTRY would get by selling it on Stellar's own exchange, the
 * alternative to taking dollars against it. The arithmetic of
 * `pnpm market:figure --selling`; Horizon's quotes are read in market-source.ts.
 * One USDC is taken as one dollar.
 */
import { grouped, longDate } from "./readme.ts";

export interface Sale {
  /** Whole bonds offered at once. */
  bonds: number;
  /** What the quote pays, in USDC, to the cent. */
  usdc: number;
}

export interface SellingRecord {
  readAt: string;
  /** Dollars per bond: the newest official value at that moment. */
  official: string;
  /** From the smallest to the largest. */
  sales: Sale[];
}

/** The sizes asked about. The README shows what each costs, side by side. */
export const SIZES = [1_000, 100_000, 250_000, 500_000];

/** What is lost against the official value, in percent of it. */
export const costPercent = ({ bonds, usdc }: Sale, official: string) => (1 - usdc / (bonds * Number(official))) * 100;

/** The pages say that selling the README's smaller size costs little. Above this, in percent, they would be wrong. */
export const COST_CEILING = 1;

function saleOf({ sales }: SellingRecord, bonds: number): Sale {
  const found = sales.find((sale) => sale.bonds === bonds);
  if (!found) throw new Error(`no quote for ${grouped(bonds)} bonds`);
  return found;
}

/** Why the pages no longer hold. Empty when they do. */
export function sellingDrift(live: SellingRecord): string[] {
  const cost = costPercent(saleOf(live, SIZES[1]), live.official);
  return cost > COST_CEILING ? [`selling ${grouped(SIZES[1])} bonds now costs ${cost.toFixed(2)}%, more than ${COST_CEILING}%`] : [];
}

export function sellingFigures(record: SellingRecord): Record<string, string> {
  const { readAt, official, sales } = record;
  const usual = saleOf(record, SIZES[1]);
  const largest = saleOf(record, SIZES[SIZES.length - 1]);
  const cost = (sale: Sale) => `${costPercent(sale, official).toFixed(2)}%`;
  // The weekday matters: the issuer redeems on business days only.
  const weekday = new Date(readAt).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
  const cents = (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rows = sales.map((sale) => `| ${grouped(sale.bonds)} | ${cents(sale.bonds * Number(official))} | ${cents(sale.usdc)} | ${cost(sale)} |`);
  return {
    "selling-day": `${weekday}, ${longDate(readAt)}`,
    "selling-bonds": grouped(usual.bonds),
    "selling-usdc": grouped(Math.floor(usual.usdc)),
    "selling-cost": cost(usual),
    "selling-most-bonds": grouped(largest.bonds),
    "selling-most-usdc": grouped(Math.floor(largest.usdc)),
    "selling-sizes": `\n\n| Sold at once | ${sales.map((sale) => `${grouped(sale.bonds)} USTRY`).join(" | ")} |\n|---|${"---:|".repeat(sales.length)}\n| Lost against the official value ([the quotes](docs/market.md#selling-instead)) | ${sales.map(cost).join(" | ")} |\n\n`,
    "selling-table": `\n\n| Bonds sold at once | Dollars at the official value | USDC received | Lost |\n|---:|---:|---:|---:|\n${rows.join("\n")}\n\n`,
  };
}
