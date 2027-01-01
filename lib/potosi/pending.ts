/**
 * The operation this browser sent and has no answer for yet. It is written down
 * before it is sent, so that a page that was reloaded in the middle can say
 * what is on its way instead of offering to do it again.
 */
import type { Address, PotosiClient } from "./client";
import { bondsMoved, wentThrough } from "./counter";
import { EXCHANGES, isExchange, type ExchangeKind } from "./exchange";
import { saveMemo } from "./memos";
import { pack, unpack } from "./mock/persist";
import type { KeyValueStore } from "./storage";

export type PendingKind = "deposit" | "mint" | "repay" | "withdraw" | "buy" | "sell" | "exit" | ExchangeKind;

export interface Pending {
  account: Address;
  /** "send" moves dollars that the account holds to somebody else. */
  kind: PendingKind | "send";
  /** What is given, for a swap, and the USDC to pay, for a purchase. */
  amount: bigint;
  /** What was deposited, for bonds, owed, for dollars, in the wallet, for USDC and for the dollars of an exit or sent, or all the bonds, for a sale, before it was sent. */
  before: bigint;
  /** Unix milliseconds, on this browser's clock. */
  sentAt: number;
  /** Who dollars were sent to. */
  to?: Address;
  /** What was written for the receipt of dollars sent. It stays in this browser. */
  memo?: string;
}

const KEY = "potosi.pending";
const KINDS: readonly unknown[] = ["deposit", "mint", "repay", "withdraw", "buy", "sell", "exit", "send", ...Object.keys(EXCHANGES)];

/** After this long the network can no longer take it: transactions are signed for a minute, and a wallet's for five. */
export const PENDING_MS = { testAccount: 75_000, wallet: 320_000 };

export function savePending(storage: KeyValueStore, pending: Pending): void {
  try {
    storage.setItem(KEY, pack(pending));
  } catch {
    // A full or refused storage costs the notice after a reload, not the operation.
  }
}

export function readPending(storage: KeyValueStore, account: Address): Pending | null {
  const text = storage.getItem(KEY);
  const saved = text === null ? null : (unpack(text) as Partial<Pending> | null);
  if (saved === null || typeof saved !== "object" || saved.account !== account || !KINDS.includes(saved.kind)) return null;
  return typeof saved.amount === "bigint" && typeof saved.before === "bigint" && typeof saved.sentAt === "number" ? (saved as Pending) : null;
}

export const clearPending = (storage: KeyValueStore): void => storage.removeItem(KEY);

/** Whether it did go through: each kind changes one figure by exactly its amount. */
export async function landed(client: Pick<PotosiClient, "position" | "desk" | "balances" | "activityOf"> & Partial<Pick<PotosiClient, "standing">>, pending: Pending): Promise<boolean> {
  const { account, kind, amount, before } = pending;
  if (kind === "send") {
    const { ptsi } = await client.balances(account);
    // Somebody else can send dollars to the account meanwhile, and then its balance alone does not tell.
    return ptsi === before - amount || (ptsi !== before && (await listed(client, pending)) !== undefined);
  }
  if (isExchange(kind)) {
    const { gives } = EXCHANGES[kind];
    if (gives === "USDC") return (await client.standing?.(account))?.usdc === before - amount;
    const held = await client.balances(account);
    return (gives === "PTSI" ? held.ptsi : held.bond) === before - amount;
  }
  if (kind === "buy") {
    const desk = await client.desk(account);
    return desk.available && desk.usdc === before - amount;
  }
  if (kind === "sell") {
    const [{ collateral }, { bond }] = await Promise.all([client.position(account), client.balances(account)]);
    return collateral + bond === before - amount;
  }
  if (kind === "exit") return (await client.balances(account)).ptsi === before - amount;
  const change = kind === "deposit" || kind === "mint" ? amount : -amount;
  return (kind === "deposit" || kind === "withdraw" ? bondsMoved : wentThrough)(client, account, before, change);
}

/** The two clocks, the network's and this browser's, are never the same. */
const CLOCKS_APART_SECS = 30;

/** These dollars in the account's list: sent to the same address and not before they were. */
async function listed(client: Pick<PotosiClient, "activityOf">, { account, amount, to, sentAt }: Pending) {
  const { items, now } = await client.activityOf(account);
  const waited = (Date.now() - sentAt) / 1000 + CLOCKS_APART_SECS;
  return items.find((item) => item.kind === "send" && item.amount === amount && item.party === to && now - item.time <= waited);
}

/** After a reload: what was written for dollars that did go through is kept with their operation, once the network lists it. */
export async function keepMemo(storage: KeyValueStore, client: Pick<PotosiClient, "activityOf">, pending: Pending): Promise<void> {
  if (pending.kind !== "send" || !pending.memo) return;
  const found = await listed(client, pending);
  if (found !== undefined) saveMemo(storage, pending.account, found.hash, pending.memo);
}

/** Where the receipt of an operation that went through is, or the account while the network has not listed it. */
export async function receiptOf(client: Pick<PotosiClient, "activityOf">, { account, kind, amount, to }: Pending): Promise<string> {
  const { items } = await client.activityOf(account);
  // The vault lists an exit as the redemption it is.
  const listed = kind === "exit" ? "redeem" : isExchange(kind) ? EXCHANGES[kind].listed : kind;
  const found = items.find((item) => item.kind === listed && (listed === "buy" ? item.other : item.amount) === amount && (kind !== "send" || item.party === to));
  return found === undefined ? "/account" : `/receipt/${found.hash}`;
}
