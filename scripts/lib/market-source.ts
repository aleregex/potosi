/** Reads where USTRY sits on Stellar mainnet. Read-only: no key, nothing signed, nothing sent. */
import { Address } from "@stellar/stellar-sdk";
import { call, latestValue, SOURCE } from "./accrual-source.ts";
import { marketFigures, units, VENUES, type AssetRecord, type MarketFigures, type Venue } from "./market.ts";

export const HORIZON = "https://horizon.stellar.org";
const [CODE, ISSUER] = SOURCE.bond.split(":");

export async function horizon<T>(url: string): Promise<T[]> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error(`Horizon answered ${response.status}`);
      return ((await response.json()) as { _embedded: { records: T[] } })._embedded.records;
    } catch (error) {
      if (attempt === 3) throw error;
    }
  }
}

/** The largest balance of one account, after reading every holder. */
async function largestAccount(): Promise<bigint> {
  interface Holder {
    paging_token: string;
    balances: { asset_code?: string; asset_issuer?: string; balance: string }[];
  }
  let largest = 0n;
  for (let cursor = ""; ; ) {
    const page = await horizon<Holder>(`${HORIZON}/accounts?asset=${SOURCE.bond}&limit=200&cursor=${cursor}`);
    if (page.length === 0) return largest;
    for (const { balances } of page) {
      const line = balances.find((b) => b.asset_code === CODE && b.asset_issuer === ISSUER);
      const amount = units(line?.balance ?? "0");
      if (amount > largest) largest = amount;
    }
    cursor = page[page.length - 1].paging_token;
  }
}

async function balanceOf(contract: string): Promise<bigint> {
  const { value } = await call(SOURCE.bondContract, "balance", new Address(contract).toScVal());
  return value as bigint;
}

export interface BondReading {
  asset: AssetRecord;
  official: { timestamp: number; value: bigint };
  held: (Venue & { amount: bigint })[];
  figures: MarketFigures;
}

export async function readBond(): Promise<BondReading> {
  const [asset] = await horizon<AssetRecord>(`${HORIZON}/assets?asset_code=${CODE}&asset_issuer=${ISSUER}`);
  if (!asset) throw new Error(`Horizon does not know ${SOURCE.bond}`);
  const official = await latestValue();
  const held = [];
  for (const venue of VENUES) held.push({ ...venue, amount: await balanceOf(venue.contract) });
  const figures = marketFigures({ asset, official: official.value, held, largestAccount: await largestAccount() });
  return { asset, official, held, figures };
}
