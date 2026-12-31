/**
 * What a holder of USTRY would get by selling it, on Stellar's own exchange and
 * in the largest swap pool: the alternative to taking dollars against it. The arithmetic of
 * `pnpm market:figure --selling`; the quotes are read in market-source.ts.
 * One USDC is taken as one dollar.
 */
import { grouped, longDate } from "./readme.ts";

export interface Sale {
  /** Whole bonds offered at once. */
  bonds: number;
  /** What Stellar's own exchange would pay, in USDC, to the cent. */
  usdc: number;
  /** What Aquarius' pool, which holds most of the bonds in swap pools, would pay after its fee. */
  pool: number;
}

export interface SellingRecord {
  readAt: string;
  /** Dollars per bond: the newest official value at that moment. */
  official: string;
  /** From the smallest to the largest. */
  sales: Sale[];
}

/** The sizes asked about. docs/market.md shows what each costs. */
export const SIZES = [1_000, 100_000, 250_000, 500_000];

/** What is lost against the official value, in percent of it. */
export const costPercent = ({ bonds, usdc }: Pick<Sale, "bonds" | "usdc">, official: string) => (1 - usdc / (bonds * Number(official))) * 100;

/** How far the cost of a sale may move from the recorded one, in percentage points either way, before the pages are out of date. */
export const COST_TOLERANCE = 1;

function saleOf({ sales }: SellingRecord, bonds: number): Sale {
  const found = sales.find((sale) => sale.bonds === bonds);
  if (!found) throw new Error(`no quote for ${grouped(bonds)} bonds`);
  return found;
}

/** Why the recorded quotes, which the pages show, no longer hold. Empty when they do. */
export function sellingDrift(recorded: SellingRecord, live: SellingRecord): string[] {
  return SIZES.flatMap((bonds) =>
    (["usdc", "pool"] as const).flatMap((place) => {
      const [then, now] = [recorded, live].map((record) => costPercent({ bonds, usdc: saleOf(record, bonds)[place] }, record.official));
      if (Math.abs(now - then) <= COST_TOLERANCE) return [];
      const where = place === "usdc" ? "on Stellar's exchange" : "in Aquarius' pool";
      return [`selling ${grouped(bonds)} bonds ${where} now costs ${now.toFixed(2)}%, and ${then.toFixed(2)}% when it was recorded: more than ${COST_TOLERANCE} point apart. Run pnpm market:figure --selling again, and read what docs/market.md says about selling`];
    }),
  );
}

export function sellingFigures(record: SellingRecord): Record<string, string> {
  const { readAt, official, sales } = record;
  const small = saleOf(record, SIZES[0]);
  const usual = saleOf(record, SIZES[1]);
  const largest = saleOf(record, SIZES[SIZES.length - 1]);
  const cost = (sale: Sale) => `${costPercent(sale, official).toFixed(2)}%`;
  const poolCost = ({ bonds, pool }: Sale) => cost({ bonds, usdc: pool, pool });
  // The weekday matters: the issuer redeems on business days only.
  const weekday = new Date(readAt).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
  const cents = (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rows = sales.map((sale) => `| ${grouped(sale.bonds)} | ${cents(sale.bonds * Number(official))} | ${cents(sale.usdc)} | ${cost(sale)} | ${cents(sale.pool)} | ${poolCost(sale)} |`);
  return {
    "selling-day": `${weekday}, ${longDate(readAt)}`,
    "selling-small-bonds": grouped(small.bonds),
    "selling-small-cost": cost(small),
    "selling-small-pool-cost": poolCost(small),
    "selling-bonds": grouped(usual.bonds),
    "selling-usdc": grouped(Math.floor(usual.usdc)),
    "selling-cost": cost(usual),
    "selling-pool-usdc": grouped(Math.floor(usual.pool)),
    "selling-pool-cost": poolCost(usual),
    "selling-most-bonds": grouped(largest.bonds),
    "selling-most-usdc": grouped(Math.floor(largest.usdc)),
    "selling-most-pool-usdc": grouped(Math.floor(largest.pool)),
    "selling-table": `\n\n| Bonds sold at once | Dollars at the official value | USDC on Stellar's exchange | Lost | USDC in Aquarius' pool | Lost |\n|---:|---:|---:|---:|---:|---:|\n${rows.join("\n")}\n\n`,
  };
}
