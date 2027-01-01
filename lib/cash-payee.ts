/**
 * The bank details of the last transfer, kept in this browser and only where
 * the visitor asked for it. They are personal data: they go to Pollar with an
 * order and nowhere else. No server of this app receives them, no address or
 * log names them, and leaving the account forgets them (docs/entry.md).
 */
import { browserStore, memoryStore, type KeyValueStore } from "@/lib/potosi/storage";

const PREFIX = "potosi.cash.payee.";

/** What the bank form asks for, by the key Pollar gives each field. */
export type Payee = Record<string, string>;

const here = (): KeyValueStore => browserStore(memoryStore);

/** null when nothing was kept for this wallet, or when it cannot be read. */
export function keptPayee(address: string, store: KeyValueStore = here()): Payee | null {
  try {
    const kept: unknown = JSON.parse(store.getItem(PREFIX + address) ?? "null");
    if (typeof kept !== "object" || kept === null || Array.isArray(kept)) return null;
    const fields = Object.entries(kept).filter((entry): entry is [string, string] => typeof entry[1] === "string");
    return fields.length === 0 ? null : Object.fromEntries(fields);
  } catch {
    return null;
  }
}

/** A browser without room for it goes on without: the next transfer asks again. */
export function keepPayee(address: string, payee: Payee, store: KeyValueStore = here()): void {
  try {
    store.setItem(PREFIX + address, JSON.stringify(payee));
  } catch {}
}

export function forgetPayee(address: string, store: KeyValueStore = here()): void {
  store.removeItem(PREFIX + address);
}

/** Leaving the account: of every wallet that was used here, and not only of this one. */
export function forgetPayees(): void {
  try {
    for (const key of Object.keys(window.localStorage)) if (key.startsWith(PREFIX)) window.localStorage.removeItem(key);
  } catch {}
}
