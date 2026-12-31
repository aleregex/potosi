/**
 * What the app needs from a mode besides `PotosiClient`: a test account to act
 * as, and a way to hear about changes. The provider works on this interface
 * and does not know which mode it is in.
 */
import type { BreakItScenario } from "./break-it-live";
import type { Address, Mode, PotosiClient } from "./client";
import type { EntryStep } from "./entry";
import { MockClient } from "./mock/client";
import { MockWorld } from "./mock/world";
import type { KeyValueStore } from "./storage";

/** An account signed for by a passkey on the visitor's device, with no key kept by the app. */
export interface PasskeyAccess {
  /**
   * Creates the passkey and its account, which is one prompt. With `bonds` the
   * account also takes that many test bonds before it opens: a second prompt.
   */
  create(bonds?: bigint): Promise<Address>;
  /** Asks for a passkey and opens its account. `bonds` finishes an account that `create` left without them. */
  signIn(bonds?: bigint): Promise<Address>;
  signOut(): Promise<void>;
  /** The signed-in passkey account, if there is one. */
  current(): Address | null;
  /** Whether this browser already made a passkey account here, signed in or not. */
  known(): boolean;
  /** false when the site says it has no sponsor: then no way in is offered. */
  offered?(): Promise<boolean>;
}

/** A wallet extension that belongs to the visitor and signs for its own account. */
export interface WalletAccess {
  /** The network the wallet has to be on, as wallets write it. */
  readonly networkName: string;
  /** What the wallet is called. */
  readonly name?: string;
  /** Asks the wallet for its address. The account keeps what it holds: usually no bonds. */
  connect(): Promise<Address>;
  disconnect(): void;
  /** The connected account, if there is one. */
  current(): Address | null;
  /** Calls back when the wallet is asked to sign, with true, and when it has answered. Returns the way to stop. */
  onAsk?(listener: (asking: boolean) => void): () => void;
}

/** How somebody signed in through Pollar. */
export type PollarWay = "google" | "wallet" | "passkey";

/** Who is signed in through Pollar. Google and a passkey have a wallet that Pollar manages; `wallet` is the visitor's own. */
export interface PollarSession {
  address: Address;
  way: PollarWay;
  /** What the visitor's own wallet is called. */
  wallet?: string;
}

/** What to sign in with. `create` makes a new passkey, which is always a new account. */
export type PollarSignIn = { way: "google" } | { way: "wallet"; id: string } | { way: "passkey"; create: boolean };

/** What is happening while somebody signs in. */
export type PollarStep = "opening" | "google" | "wallet" | "signature" | "passkey" | "entering" | "creating";

/** A wallet of the visitor's that this browser can open. `icon` is the address of a picture, or empty. */
export interface PollarWallet {
  id: string;
  name: string;
  icon: string;
}

/** A signature that waits for the person's yes, because the app's settings at Pollar ask for one. */
export interface PollarQuestion {
  /** Saying yes opens the device's own question for the passkey. */
  passkey: boolean;
  yes(): void;
  no(): void;
}

/** Signing in through Pollar, a service. Its code loads when it is first needed. */
export interface PollarAccess {
  /** Loads the service's code, so that a press can open Google's window at once. */
  load(): Promise<void>;
  wallets(): Promise<PollarWallet[]>;
  signIn(what: PollarSignIn, onStep?: (step: PollarStep) => void): Promise<Address>;
  /** Gives up the sign-in that is under way, which then fails with `SignInCancelled`. */
  cancel(): void;
  signOut(): Promise<void>;
  current(): PollarSession | null;
  /** Calls back when the visitor's own wallet is asked to sign, with true, and when it has answered. */
  onAsk(listener: (asking: boolean) => void): () => void;
  /** Calls back with the question to put to the person, and with null once there is none. */
  onQuestion(listener: (question: PollarQuestion | null) => void): () => void;
  /** Calls back when the session ended somewhere else: `current` is then null. */
  onEnd(listener: () => void): () => void;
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
  /** Creates a test account and gives it test bonds. `bonds` defaults to the full faucet amount; with zero it starts empty. `onStep` hears what it is doing where that takes a while. */
  enter(bonds?: bigint, onStep?: (step: EntryStep) => void): Promise<Address>;
  /**
   * The bond's faucet, signed by `account`: brings the bonds in its wallet up
   * to `amount`. After a try whose end is not known it only gives what is
   * missing. Exists where `bondsFromFaucet` says so.
   */
  takeTestBonds(account: Address, amount: bigint): Promise<void>;
  /** null where passkey accounts cannot be used. */
  readonly passkey: PasskeyAccess | null;
  /** null in the simulation, where there is nothing for a wallet to sign. */
  readonly wallet: WalletAccess | null;
  /** null where nobody signs in through Pollar: without its key, and in the simulation. */
  readonly pollar: PollarAccess | null;
  /** null in the simulation, where a helper is only a label and the page runs it. */
  readonly helperKey: HelperKey | null;
  /** The project's helper, which runs by itself. null while there is none, and in the simulation. */
  readonly hostedHelper: Address | null;
  /** The visitor's own contracts for Break It. null where they cannot exist. */
  readonly breakIt: BreakItScenario | null;
  /** The account this browser already had, if it survives a reload. */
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

const WORLD_KEY = "potosi.mock.world";
const ACCOUNT_KEY = "potosi.mock.account";

/** The simulated world. With a `storage` it is still there after a reload. */
export function mockBackend(given?: MockWorld, storage?: KeyValueStore): Backend {
  const saved = given === undefined ? storage?.getItem(WORLD_KEY) : null;
  const restored = saved ? MockWorld.restore(saved) : null;
  const world = given ?? restored ?? new MockWorld();
  let account = restored === null ? null : (storage?.getItem(ACCOUNT_KEY) ?? null);
  const keep = (key: string, value: string) => {
    try {
      storage?.setItem(key, value);
    } catch {
      // A full or refused storage costs the reload, not the visit.
    }
  };
  if (storage) world.subscribe(() => keep(WORLD_KEY, world.save()));
  return {
    mode: "mock",
    client: (address) => new MockClient(world, address ?? "visitor"),
    enter: async (bonds) => {
      if (account !== null) return account;
      const address = `demo-${randomSuffix()}`;
      if (bonds !== 0n) world.faucet(address, bonds);
      if (storage) {
        account = address;
        keep(ACCOUNT_KEY, address);
        // An account that starts empty changed nothing in the world, so it is not saved yet.
        keep(WORLD_KEY, world.save());
      }
      return address;
    },
    takeTestBonds: async (address, amount) => {
      const { bond } = world.balances(address);
      if (bond < amount) world.faucet(address, amount - bond);
    },
    passkey: null,
    wallet: null,
    pollar: null,
    helperKey: null,
    hostedHelper: null,
    breakIt: null,
    restore: () => account,
    reset: () => {
      storage?.removeItem(WORLD_KEY);
      storage?.removeItem(ACCOUNT_KEY);
      return mockBackend(undefined, storage);
    },
    subscribe: (listener) => world.subscribe(listener),
    refreshSecs: null,
    demo: world,
    payee: { story: "invoice-supplier", screen: "supplier-acme" },
  };
}
