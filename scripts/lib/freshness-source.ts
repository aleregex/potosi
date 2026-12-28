/**
 * Reads the market feed's updates from Stellar MAINNET, through the public
 * Horizon. Read-only: no key, no transaction.
 *
 * One account signs every update, `set_price({mask, prices}, time)`, so its
 * operations are the feed's whole history. The mask has a bit for each asset
 * that has a price in the update, in the feed's own order.
 */
import { scValToNative, xdr } from "@stellar/stellar-sdk";
import { DAY } from "../../lib/potosi/params.ts";
import type { Reading, ReadingsDay } from "./freshness.ts";

export const MARKET = {
  horizon: "https://horizon.stellar.org",
  /** The market feed's SEP-40 contract. */
  feed: "CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M",
  /** Its admin, from the feed's `admin()`. */
  updater: "GC2M2UTZ57GSENZBTPMLPB6QSAL2USIPHMXSUCT2I3V24GYWF3EI6RFA",
  /** Where the bond is in the list `assets()` gives. */
  assetIndex: 13,
  decimals: 14,
} as const;

const PAGE = 200;
const TIMEOUT_MS = 60_000;

interface Operation {
  paging_token: string;
  created_at: string;
  transaction_successful: boolean;
  type: string;
  parameters?: { value: string }[];
}

export type Update = Reading & { cursor: string };

/** The reading an operation of the updater stored, or null when it is something else. */
export function readUpdate(operation: Operation): Update | null {
  const { parameters, type, transaction_successful: applied } = operation;
  if (type !== "invoke_host_function" || !applied || parameters?.length !== 4) return null;
  const [contract, name, update, time] = parameters.map(({ value }) => xdr.ScVal.fromXDR(value, "base64"));
  if (scValToNative(contract) !== MARKET.feed || scValToNative(name) !== "set_price") return null;
  const { mask, prices } = scValToNative(update) as { mask: Uint8Array; prices: bigint[] };
  const has = (index: number) => ((mask[index >> 3] >> (index & 7)) & 1) === 1;
  const before = Array.from({ length: MARKET.assetIndex }, (_, index) => has(index)).filter(Boolean).length;
  const price = has(MARKET.assetIndex) ? prices[before] : 0n;
  return {
    cursor: operation.paging_token,
    timestamp: Number((scValToNative(time) as bigint) / 1000n),
    writtenAt: Date.parse(operation.created_at) / 1000,
    price: price > 0n ? price / 10n ** BigInt(MARKET.decimals - 7) : null,
  };
}

/** The operations of the updater after a cursor, one page. */
export async function page(cursor: string): Promise<Operation[]> {
  const url = `${MARKET.horizon}/accounts/${MARKET.updater}/operations?order=asc&limit=${PAGE}&cursor=${cursor}`;
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!response.ok) throw new Error(`Horizon answered ${response.status}`);
      return ((await response.json()) as { _embedded: { records: Operation[] } })._embedded.records;
    } catch (error) {
      if (attempt === 8) throw new Error(`${url}: ${(error as Error).message}`);
      await new Promise((resolve) => setTimeout(resolve, attempt * 4_000));
    }
  }
}

/** Every update after the cursor and up to a time, oldest first. */
export async function readUpdates(cursor: string, until: number, progress: (text: string) => void): Promise<Update[]> {
  const found: Update[] = [];
  for (let next = cursor, pages = 1; ; pages += 1) {
    const operations = await page(next);
    for (const operation of operations) {
      if (Date.parse(operation.created_at) / 1000 > until) return found;
      const update = readUpdate(operation);
      if (update) found.push(update);
    }
    if (operations.length < PAGE) return found;
    next = operations[operations.length - 1].paging_token;
    if (pages % 20 === 0) progress(`${found.length} updates, to ${operations[operations.length - 1].created_at}`);
  }
}

/** One group for each UTC day of the readings' own time. */
export function byDay(updates: Update[]): ReadingsDay[] {
  const found = new Map<number, ReadingsDay>();
  for (const { cursor, ...reading } of updates) {
    const day = Math.floor(reading.timestamp / DAY);
    const group = found.get(day);
    if (group) group.readings.push(reading);
    else found.set(day, { cursor, readings: [reading] });
  }
  return [...found.values()];
}
