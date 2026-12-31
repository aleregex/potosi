/**
 * What the account wrote for itself about the dollars it sent, by the hash of
 * each operation. It is kept in this browser only: a transaction that calls a
 * contract cannot carry a memo, so nothing of this reaches the network.
 */
import type { Address } from "./client";
import type { KeyValueStore } from "./storage";

const KEY = "potosi.memos";

/** As long as a text memo of Stellar. */
export const MEMO_MAX = 28;

const nameOf = (account: Address, hash: string) => `${account}:${hash}`;

/** The text of the store as it is, to know when it changed. */
export const memosText = (storage: KeyValueStore): string => storage.getItem(KEY) ?? "";

export function parseMemos(text: string): Record<string, unknown> {
  try {
    const saved: unknown = JSON.parse(text);
    return typeof saved === "object" && saved !== null && !Array.isArray(saved) ? (saved as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function memoIn(memos: Record<string, unknown>, account: Address, hash: string): string | null {
  const name = nameOf(account, hash);
  const memo = Object.hasOwn(memos, name) ? memos[name] : null;
  return typeof memo === "string" && memo !== "" ? memo : null;
}

/** With nothing written, it forgets what an earlier operation of that name had: the simulation starts its hashes again. */
export function saveMemo(storage: KeyValueStore, account: Address, hash: string, memo: string): void {
  const text = memo.trim().slice(0, MEMO_MAX);
  const memos = parseMemos(memosText(storage));
  const name = nameOf(account, hash);
  if (text === "" && !Object.hasOwn(memos, name)) return;
  if (text === "") delete memos[name];
  else memos[name] = text;
  try {
    storage.setItem(KEY, JSON.stringify(memos));
  } catch {
    // A full or refused storage costs the memo, not the operation, which already went through.
  }
}
