/** What this tab remembers: the test account and the receipts of the visit. */
import { Keypair } from "@stellar/stellar-sdk";
import type { Receipt } from "../client";
import { fromJson, toJson } from "./codec";

export type KeyValueStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Used where the browser refuses sessionStorage: the visit then ends with a reload. */
export function memoryStore(): KeyValueStore {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  };
}

export function tabStore(): KeyValueStore {
  try {
    window.sessionStorage.getItem("potosi");
    return window.sessionStorage;
  } catch {
    return memoryStore();
  }
}

/**
 * The visitor's testnet account. The secret key is generated in the browser
 * and lives only in this tab's sessionStorage: it is never logged, never sent
 * anywhere, and only ever holds test tokens. Closing the tab forgets it.
 */
export class SessionStore {
  private readonly accountKey: string;
  private readonly historyKey: string;
  private readonly helperKey: string;
  private receipts: Receipt[] | null = null;

  /** Another deployment is another world: nothing is carried over from it. */
  constructor(
    private readonly storage: KeyValueStore,
    vault: string,
  ) {
    this.accountKey = `potosi.testnet.account.${vault}`;
    this.historyKey = `potosi.testnet.history.${vault}`;
    this.helperKey = `potosi.testnet.helper.${vault}`;
  }

  /** `ready` is false while the account is still being funded. */
  account(): { keypair: Keypair; ready: boolean } | null {
    return this.key(this.accountKey);
  }

  saveAccount(keypair: Keypair, ready: boolean): void {
    this.saveKey(this.accountKey, keypair, ready);
  }

  /** The second throwaway key, which the visitor names as their helper. Kept like the account's. */
  helper(): { keypair: Keypair; ready: boolean } | null {
    return this.key(this.helperKey);
  }

  saveHelper(keypair: Keypair, ready: boolean): void {
    this.saveKey(this.helperKey, keypair, ready);
  }

  private key(name: string): { keypair: Keypair; ready: boolean } | null {
    const text = this.storage.getItem(name);
    if (text === null) return null;
    try {
      const { secret, ready } = JSON.parse(text) as { secret: string; ready: boolean };
      return { keypair: Keypair.fromSecret(secret), ready: ready === true };
    } catch {
      return null;
    }
  }

  private saveKey(name: string, keypair: Keypair, ready: boolean): void {
    this.storage.setItem(name, JSON.stringify({ secret: keypair.secret(), ready }));
  }

  history(): Receipt[] {
    if (this.receipts === null) {
      try {
        this.receipts = (fromJson(this.storage.getItem(this.historyKey) ?? "[]") as Receipt[]) ?? [];
      } catch {
        this.receipts = [];
      }
    }
    return [...this.receipts];
  }

  addReceipt(receipt: Receipt): void {
    this.receipts = [...this.history(), receipt];
    this.storage.setItem(this.historyKey, toJson(this.receipts));
  }

  clear(): void {
    this.storage.removeItem(this.accountKey);
    this.storage.removeItem(this.helperKey);
    this.clearHistory();
  }

  clearHistory(): void {
    this.receipts = [];
    this.storage.removeItem(this.historyKey);
  }
}
