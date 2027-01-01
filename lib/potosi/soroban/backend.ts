import { Keypair } from "@stellar/stellar-sdk";
import type { Backend } from "../backend";
import type { Address } from "../client";
import type { EntryStep } from "../entry";
import { PotosiError } from "../errors";
import { SCALE } from "../units";
import { PriceSetupReader } from "./client";
import { encodeAddress, encodeAmount, readAmount } from "./codec";
import { TESTNET_URLS, hostedHelper } from "./deployment";
import { EventHistory } from "./event-history";
import { horizonAccounts } from "./horizon";
import { notifyingClients } from "./notifying";
import { SorobanNetwork, type NetworkOptions, type TransactionSigner } from "./network";
import { passkeyAccounts } from "./passkey/access";
import { sponsorUrl } from "./passkey/config";
import { loadPasskeyKit } from "./passkey/kit";
import { SponsorClient } from "./passkey/sponsor";
import { PasskeyStore, browserStore } from "./passkey/store";
import { pollarAccounts, type PollarSdk } from "./pollar";
import { TestnetScenario } from "./scenario/scenario";
import { sessionKeySigners, type Signers } from "./signer";
import { walletAccount } from "./wallet";
import { SessionStore, memoryStore, tabStore, type KeyValueStore } from "./store";

/** The bond's faucet gives at most this much to one account. */
const FAUCET_BONDS = 10_000n * SCALE;

export interface TestnetOptions extends NetworkOptions {
  /** What ends with the tab. */
  storage?: KeyValueStore;
  /** Where the test account is kept. `storage` when only that one is given. */
  accountStorage?: KeyValueStore;
  horizonUrl?: string;
  friendbotUrl?: string;
  /** null switches passkey accounts off. */
  sponsorUrl?: string | null;
  /** Where the passkey account's public ids are remembered. */
  passkeyStorage?: KeyValueStore;
  /** Loads the client people sign in with through Pollar. Without it nobody does. */
  pollar?: () => Promise<PollarSdk>;
}

/** The mode in which everything is a real transaction on Stellar testnet. */
export function testnetBackend(options: TestnetOptions = {}): Backend {
  const network = new SorobanNetwork(options);
  const { bond, vault, payee } = network.deployment;
  const horizonUrl = options.horizonUrl ?? TESTNET_URLS.horizon;
  const friendbotUrl = options.friendbotUrl ?? TESTNET_URLS.friendbot;
  const storage = options.storage ?? tabStore();
  const session = new SessionStore(storage, vault, options.accountStorage ?? options.storage ?? browserStore(memoryStore));
  const setup = new PriceSetupReader(network);
  const past = new EventHistory(network);
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((listener) => listener());
  let entering: Promise<Address> | null = null;

  const { get, exists, xlm } = horizonAccounts(network, horizonUrl);

  /** Friendbot creates the account with test XLM, which pays the fees. */
  async function fund(address: Address, onStep?: (step: EntryStep) => void): Promise<void> {
    onStep?.("creating");
    const funded = await get(`${friendbotUrl}/?addr=${address}`).then(
      (response) => response.ok,
      () => false,
    );
    // A slow or repeated request can still have worked.
    if (!funded && !(await exists(address))) {
      throw new PotosiError("NetworkUnavailable", "The account could not be funded: Friendbot, the testnet faucet, is not available.");
    }
    onStep?.("confirming");
    await network.waitForAccount(address);
  }

  async function enter(bonds: bigint, onStep?: (step: EntryStep) => void): Promise<Address> {
    // An account left half ready by a failure is finished, not replaced.
    const pending = session.account();
    if (pending?.ready) return pending.keypair.publicKey();
    const keypair = pending?.keypair ?? Keypair.random();
    const address = keypair.publicKey();
    session.saveAccount(keypair, false);
    if (pending === null || !(await exists(address))) await fund(address, onStep);
    const held = pending === null ? 0n : readAmount(await network.view(bond, "balance", [encodeAddress(address)]));
    if (held < bonds) {
      await network.exclusively(address, () =>
        network.invoke(keypair, { contractId: bond, method: "faucet", args: [encodeAddress(address), encodeAmount(bonds - held)] }),
      );
    }
    session.saveAccount(keypair, true);
    return address;
  }

  let creatingHelper: Promise<Address> | null = null;

  async function createHelper(): Promise<Address> {
    const pending = session.helper();
    if (pending?.ready) return pending.keypair.publicKey();
    const keypair = pending?.keypair ?? Keypair.random();
    const address = keypair.publicKey();
    session.saveHelper(keypair, false);
    if (pending === null || !(await exists(address))) await fund(address);
    session.saveHelper(keypair, true);
    return address;
  }

  const sponsor = options.sponsorUrl === undefined ? sponsorUrl() : options.sponsorUrl;
  const passkeys =
    sponsor === null
      ? null
      : passkeyAccounts({
          network,
          store: new PasskeyStore(options.passkeyStorage ?? browserStore(memoryStore), vault),
          sponsor: new SponsorClient(sponsor),
          loadKit: () => loadPasskeyKit(options.rpcUrl ?? TESTNET_URLS.rpc, sponsor),
          onSignOut: () => session.clearHistory(),
        });
  const breakIt = new TestnetScenario({ network, session, storage, exists, fund });

  /** The visitor's own account: created if it is new, so that it can pay the network. It gets no bonds. */
  async function prepareWallet({ address }: TransactionSigner): Promise<void> {
    if (!(await exists(address))) await fund(address);
  }

  const wallet = walletAccount({ network, session, prepare: prepareWallet });

  const pollar = options.pollar === undefined ? null : pollarAccounts({ network, session, load: options.pollar, exists, xlm });
  const sessionSigners = sessionKeySigners(network, session);
  const signers: Signers = (address) => sessionSigners(address) ?? pollar?.signers(address) ?? passkeys?.signers(address) ?? wallet.signers(address);

  async function takeTestBonds(address: Address, amount: bigint): Promise<void> {
    const signer = signers(address);
    if (signer === null) throw new PotosiError("NotAuthorized");
    try {
      await network.exclusively(address, async () => {
        const held = readAmount(await network.view(bond, "balance", [encodeAddress(address)]));
        if (held < amount) await signer.send({ contractId: bond, method: "faucet", args: [encodeAddress(address), encodeAmount(amount - held)] });
      });
    } finally {
      changed();
    }
  }

  return {
    mode: "testnet",
    client: notifyingClients({ network, session, setup, signers, past, changed }),
    enter: (bonds = FAUCET_BONDS, onStep) => {
      entering ??= enter(bonds, onStep).finally(() => {
        entering = null;
      });
      return entering;
    },
    takeTestBonds,
    passkey: passkeys,
    wallet,
    pollar,
    helperKey: {
      current: () => {
        const helper = session.helper();
        return helper?.ready ? helper.keypair.publicKey() : null;
      },
      create: () => {
        creatingHelper ??= createHelper().finally(() => {
          creatingHelper = null;
        });
        return creatingHelper;
      },
    },
    hostedHelper: hostedHelper(),
    breakIt,
    restore: () => {
      const signedIn = pollar?.current();
      if (signedIn) {
        // Its session may have ended meanwhile: `onEnd` says so.
        void pollar!.load().catch(() => {});
        return signedIn.address;
      }
      const passkey = passkeys?.current();
      if (passkey) return passkey;
      const connected = wallet.current();
      if (connected) return connected;
      const account = session.account();
      return account?.ready ? account.keypair.publicKey() : null;
    },
    reset: () => {
      void passkeys?.signOut();
      if (pollar?.current()) void pollar.signOut();
      session.clear();
      breakIt.forget();
      return testnetBackend(options);
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    refreshSecs: 15,
    demo: null,
    payee: { story: payee, screen: payee },
  };
}
