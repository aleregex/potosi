/**
 * What this browser remembers about a passkey account: the credential's id and
 * the account's address. Neither is a secret; the private key never leaves the
 * device's authenticator.
 */
import type { KeyValueStore } from "../store";

export interface PasskeyRecord {
  credentialId: string;
  contractId: string;
  /** The account contract exists on chain. */
  deployed: boolean;
  /** Nothing is left to do before it opens: its test bonds, when it was asked to start with some. */
  ready: boolean;
  signedIn: boolean;
}

export class PasskeyStore {
  private readonly key: string;

  /** Another deployment is another world: nothing is carried over from it. */
  constructor(
    private readonly storage: KeyValueStore,
    vault: string,
  ) {
    this.key = `potosi.testnet.passkey.${vault}`;
  }

  read(): PasskeyRecord | null {
    const text = this.storage.getItem(this.key);
    if (text === null) return null;
    try {
      const { credentialId, contractId, deployed, ready, signedIn } = JSON.parse(text) as Record<string, unknown>;
      if (typeof credentialId !== "string" || typeof contractId !== "string") return null;
      return { credentialId, contractId, deployed: deployed === true, ready: ready === true, signedIn: signedIn === true };
    } catch {
      return null;
    }
  }

  save({ credentialId, contractId, deployed, ready, signedIn }: PasskeyRecord): void {
    // Field by field, so nothing else can ever end up in storage.
    this.storage.setItem(this.key, JSON.stringify({ credentialId, contractId, deployed, ready, signedIn }));
  }

  signOut(): void {
    const record = this.read();
    if (record !== null) this.save({ ...record, signedIn: false });
  }

  forget(): void {
    this.storage.removeItem(this.key);
  }
}

/** localStorage, so that the account is found again in a new tab. */
export function browserStore(fallback: () => KeyValueStore): KeyValueStore {
  try {
    window.localStorage.getItem("potosi");
    return window.localStorage;
  } catch {
    return fallback();
  }
}
