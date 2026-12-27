/** Reads where USTRY sits on Stellar mainnet. Read-only: no key, nothing signed, nothing sent. */
import { Address } from "@stellar/stellar-sdk";
import { call, latestValue, SOURCE } from "./accrual-source.ts";
import { marketFigures, units, VENUES, type AssetRecord, type MarketFigures, type Venue } from "./market.ts";
import { reasonOf } from "./reason.ts";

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

const ATTEMPTS = 5;

/** The public RPC answers 429 when it is asked too much, so every read of it gets more than one chance. */
export async function retry<T>(what: string, read: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      if (attempt === ATTEMPTS) throw new Error(`${what}: ${reasonOf(error)}`);
      await new Promise((resolve) => setTimeout(resolve, 3_000 * attempt));
    }
  }
}

/** The balance of every account that can hold the bond. */
async function everyAccount(): Promise<bigint[]> {
  interface Holder {
    paging_token: string;
    balances: { asset_code?: string; asset_issuer?: string; balance: string }[];
  }
  const amounts: bigint[] = [];
  for (let cursor = ""; ; ) {
    const page = await horizon<Holder>(`${HORIZON}/accounts?asset=${SOURCE.bond}&limit=200&cursor=${cursor}`);
    if (page.length === 0) return amounts;
    for (const { balances } of page) {
      const line = balances.find((b) => b.asset_code === CODE && b.asset_issuer === ISSUER);
      amounts.push(units(line?.balance ?? "0"));
    }
    cursor = page[page.length - 1].paging_token;
  }
}

async function balanceOf(contract: string): Promise<bigint> {
  const { value } = await retry(contract, () => call(SOURCE.bondContract, "balance", new Address(contract).toScVal()));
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
  const official = await retry("the official value", latestValue);
  const held = [];
  for (const venue of VENUES) held.push({ ...venue, amount: await balanceOf(venue.contract) });
  const figures = marketFigures({ asset, official: official.value, held, accounts: await everyAccount() });
  return { asset, official, held, figures };
}
