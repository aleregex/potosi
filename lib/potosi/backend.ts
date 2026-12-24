/**
 * What the app needs from a mode besides `PotosiClient`: a test account to act
 * as, and a way to hear about changes. The provider works on this interface
 * and does not know which mode it is in.
 */
import type { BreakItScenario } from "./break-it-live";
import type { Address, Mode, PotosiClient } from "./client";
import { MockClient } from "./mock/client";
import { MockWorld } from "./mock/world";

/** An account signed for by a passkey on the visitor's device, with no key kept by the app. */
export interface PasskeyAccess {
  /** Creates the passkey and its account, and gives the account test bonds. */
  create(): Promise<Address>;
  /** Asks for a passkey and opens its account. */
  signIn(): Promise<Address>;
  signOut(): Promise<void>;
  /** The signed-in passkey account, if there is one. */
  current(): Address | null;
}

/** A second throwaway key kept in this tab, which the visitor can name as their helper. */
export interface HelperKey {
  /** The key this tab already made, funded and ready. */
  current(): Address | null;
  /** Makes the key, if there is none, and funds it so that it can pay its own fees. */
  create(): Promise<Address>;
}

export interface Backend {
  readonly mode: Mode;
  /** A client that signs as `account`, or a read-only one before there is an account. */
  client(account: Address | null): PotosiClient;
  /** Creates a test account and gives it test bonds. `bonds` defaults to the full faucet amount. */
  enter(bonds?: bigint): Promise<Address>;
  /** null where passkey accounts cannot be used. */
  readonly passkey: PasskeyAccess | null;
  /** null in the simulation, where a helper is only a label and the page runs it. */
  readonly helperKey: HelperKey | null;
  /** The visitor's own contracts for Break It. null where they cannot exist. */
  readonly breakIt: BreakItScenario | null;
  /** The account this tab already had before a reload, if it survives one. */
  restore(): Address | null;
  /** Forgets everything and returns the backend to start again with. */
  reset(): Backend;
  /** Calls back after every change made from this tab. Returns the way to stop. */
  subscribe(listener: () => void): () => void;
  /** Seconds between two readings when others can change the state too. null when nobody can. */
  readonly refreshSecs: number | null;
  /** The simulated world and its controls. null where time and the issuer are real. */
  readonly demo: MockWorld | null;
  /** Who the demo pays its invoices to. */
  readonly payee: { story: Address; screen: Address };
}

function randomSuffix(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

export function mockBackend(world: MockWorld = new MockWorld()): Backend {
  return {
    mode: "mock",
    client: (account) => new MockClient(world, account ?? "visitor"),
    enter: async (bonds) => {
      const address = `demo-${randomSuffix()}`;
      world.faucet(address, bonds);
      return address;
    },
    passkey: null,
    helperKey: null,
    breakIt: null,
    restore: () => null,
    reset: () => mockBackend(),
    subscribe: (listener) => world.subscribe(listener),
    refreshSecs: null,
    demo: world,
    payee: { story: "invoice-supplier", screen: "supplier-acme" },
  };
}
