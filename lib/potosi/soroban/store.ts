/** What the browser remembers: the test account, and for the tab the receipts of the visit. */
import { Keypair } from "@stellar/stellar-sdk";
import type { PollarSession } from "../backend";
import type { Address, Receipt } from "../client";
import { PotosiError } from "../errors";
import type { NetworkName } from "../networks";
import type { KeyValueStore } from "../storage";
import type { Purchase } from "../desk";
import type { ExchangeReceipt } from "../exchange";
import { fromJson, toJson } from "./codec";

export { memoryStore, tabStore, type KeyValueStore } from "../storage";

/**
 * The visitor's testnet account. The secret key is generated in the browser,
 * is never logged and never sent anywhere, and only ever holds test tokens. It
 * is kept in localStorage, so that closing the tab does not lose the account;
 * leaving the account deletes it. Pages of this site are the only ones that can
 * read it there, as before in sessionStorage. This class is part of the testnet
 * mode alone: on mainnet this class refuses to keep any key. Everything
 * else, the helper's key included, still ends with the tab.
 */
export class SessionStore {
  private readonly accountKey: string;
  private readonly historyKey: string;
  private readonly helperKey: string;
  private readonly walletKey: string;
  private readonly pollarKey: string;
  private readonly purchasesKey: string;
  private readonly exchangesKey: string;
  private receipts: Receipt[] | null = null;

  /** Another deployment is another world: nothing is carried over from it. */
  constructor(
    private readonly storage: KeyValueStore,
    vault: string,
    private readonly accountStorage: KeyValueStore = storage,
    private readonly network: NetworkName = "testnet",
  ) {
    this.accountKey = `potosi.${network}.account.${vault}`;
    this.historyKey = `potosi.${network}.history.${vault}`;
    this.purchasesKey = `potosi.${network}.purchases.${vault}`;
    this.exchangesKey = `potosi.${network}.exchanges.${vault}`;
    this.helperKey = `potosi.${network}.helper.${vault}`;
    this.walletKey = `potosi.${network}.wallet.${vault}`;
    this.pollarKey = `potosi.${network}.pollar.${vault}`;
  }

  /** `ready` is false while the account is still being funded. */
  account(): { keypair: Keypair; ready: boolean } | null {
    // An account made before it was kept for the browser is still in the tab.
    return this.key(this.accountKey, this.accountStorage) ?? this.key(this.accountKey);
  }

  saveAccount(keypair: Keypair, ready: boolean): void {
    this.saveKey(this.accountKey, keypair, ready, this.accountStorage);
  }

  /** The second throwaway key, which the visitor names as their helper. Kept for the tab. */
  helper(): { keypair: Keypair; ready: boolean } | null {
    return this.key(this.helperKey);
  }

  saveHelper(keypair: Keypair, ready: boolean): void {
    this.saveKey(this.helperKey, keypair, ready);
  }

  private key(name: string, storage = this.storage): { keypair: Keypair; ready: boolean } | null {
    const text = storage.getItem(name);
    if (text === null) return null;
    try {
      const { secret, ready } = JSON.parse(text) as { secret: string; ready: boolean };
      return { keypair: Keypair.fromSecret(secret), ready: ready === true };
    } catch {
      return null;
    }
  }

  private saveKey(name: string, keypair: Keypair, ready: boolean, storage = this.storage): void {
    // No key that could hold real money is ever kept by this app.
    if (this.network === "mainnet") throw new PotosiError("NotAvailable");
    storage.setItem(name, JSON.stringify({ secret: keypair.secret(), ready }));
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

  /** Bonds bought at the desk in this visit: a purchase is not a call on the vault, so it is not a `Receipt`. */
  purchases(): Purchase[] {
    return this.list<Purchase>(this.purchasesKey);
  }

  /** The swaps of this visit, until the network lists their events. */
  exchanges(): ExchangeReceipt[] {
    return this.list<ExchangeReceipt>(this.exchangesKey);
  }

  addExchange(receipt: ExchangeReceipt): void {
    this.storage.setItem(this.exchangesKey, toJson([...this.exchanges(), receipt]));
  }

  private list<T>(key: string): T[] {
    try {
      return (fromJson(this.storage.getItem(key) ?? "[]") as T[]) ?? [];
    } catch {
      return [];
    }
  }

  addPurchase(purchase: Purchase): void {
    this.storage.setItem(this.purchasesKey, toJson([...this.purchases(), purchase]));
  }

  /** The address of the wallet the visitor connected. Its key stays in the wallet. */
  wallet(): Address | null {
    return this.storage.getItem(this.walletKey);
  }

  saveWallet(address: Address | null): void {
    if (address === null) this.storage.removeItem(this.walletKey);
    else this.storage.setItem(this.walletKey, address);
  }

  /**
   * Who signed in through Pollar, and how. Only the address and the way: the
   * session itself is Pollar's to keep. It lasts as long as that one, so that a
   * reload opens the account at once.
   */
  pollar(): PollarSession | null {
    try {
      const { address, way, wallet } = JSON.parse(this.accountStorage.getItem(this.pollarKey) ?? "null") as PollarSession;
      return typeof address === "string" && ["google", "wallet", "passkey"].includes(way) ? { address, way, ...(typeof wallet === "string" ? { wallet } : {}) } : null;
    } catch {
      return null;
    }
  }

  savePollar(session: PollarSession | null): void {
    if (session === null) this.accountStorage.removeItem(this.pollarKey);
    else this.accountStorage.setItem(this.pollarKey, JSON.stringify(session));
  }

  clear(): void {
    this.saveWallet(null);
    this.savePollar(null);
    this.accountStorage.removeItem(this.accountKey);
    this.storage.removeItem(this.accountKey);
    this.storage.removeItem(this.helperKey);
    this.clearHistory();
  }

  clearHistory(): void {
    this.receipts = [];
    this.storage.removeItem(this.historyKey);
    this.storage.removeItem(this.purchasesKey);
    this.storage.removeItem(this.exchangesKey);
  }
}
