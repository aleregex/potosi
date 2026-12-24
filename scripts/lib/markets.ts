/**
 * The `markets.soroswap` entry of deployments/testnet.json. It is merged in:
 * every other entry of the file is kept.
 */

export interface SoroswapMarket {
  router: string;
  factory: string;
  usdc: string;
  ptsi: string;
  pair?: string;
  marketMaker?: string;
  /** What the first liquidity was, as decimal strings. */
  seeded?: { ptsi: string; usdc: string };
  /** Transaction hashes of the setup, by step. */
  transactions: Record<string, string>;
}

type Deployment = Record<string, unknown> & {
  markets?: Record<string, unknown>;
  superseded?: { markets?: SoroswapMarket[] };
};

export function readMarket(current: string): SoroswapMarket | undefined {
  return (JSON.parse(current) as Deployment).markets?.soroswap as SoroswapMarket | undefined;
}

/**
 * The new content of the file, with `market` recorded. An entry for the same
 * PTSI keeps what `market` does not name; one for another PTSI, left by an
 * older deployment, is replaced, and listed under `superseded.markets` if it
 * had a pair.
 */
export function mergeMarket(current: string, market: SoroswapMarket): string {
  const found = JSON.parse(current) as Deployment;
  if (found.network !== "testnet") {
    throw new Error(`the file is for "${String(found.network)}", not testnet`);
  }
  const before = readMarket(current);
  const kept = before?.ptsi === market.ptsi ? before : undefined;
  const soroswap = {
    ...kept,
    ...market,
    transactions: { ...kept?.transactions, ...market.transactions },
  };
  const merged: Deployment = { ...found, markets: { ...found.markets, soroswap } };
  if (before?.pair && !kept) {
    const listed = found.superseded?.markets ?? [];
    merged.superseded = { ...found.superseded, markets: [...listed, before] };
  }
  return `${JSON.stringify(merged, null, 2)}\n`;
}
