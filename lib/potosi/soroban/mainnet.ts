/**
 * Mainnet: the same client, on real money. The visitor signs in through Pollar
 * (Google, a wallet of their own or a passkey) or connects a wallet extension,
 * and that wallet signs. Nothing here makes, keeps or pays for a key: there is
 * no faucet, no test account, no sponsor of ours and no helper.
 */
import type { Backend } from "../backend";
import { PotosiError } from "../errors";
import { MAINNET } from "../networks";
import { PriceSetupReader } from "./client";
import { EventHistory } from "./event-history";
import { horizonAccounts } from "./horizon";
import { SorobanNetwork, type NetworkOptions } from "./network";
import { notifyingClients } from "./notifying";
import { browserStore } from "./passkey/store";
import { pollarAccounts, type PollarSdk } from "./pollar";
import type { Signers } from "./signer";
import { SessionStore, memoryStore, tabStore, type KeyValueStore } from "./store";
import { walletAccount, type WalletSdk } from "./wallet";

export interface MainnetOptions extends Omit<NetworkOptions, "on"> {
  storage?: KeyValueStore;
  /** Where it is remembered who signed in through Pollar. `storage` when only that one is given. */
  accountStorage?: KeyValueStore;
  horizonUrl?: string;
  /** Loads the client people sign in with through Pollar. Without it only a wallet extension is a way in. */
  pollar?: () => Promise<PollarSdk>;
  /** Loads the SDK of the wallet extension. */
  walletSdk?: () => Promise<WalletSdk>;
}

const unavailable = (): Promise<never> => Promise.reject(new PotosiError("NotAvailable"));

export function mainnetBackend(options: MainnetOptions = {}): Backend {
  const network = new SorobanNetwork({ ...options, on: MAINNET });
  const { vault, payee } = network.deployment;
  const session = new SessionStore(options.storage ?? tabStore(), vault, options.accountStorage ?? options.storage ?? browserStore(memoryStore), "mainnet");
  const setup = new PriceSetupReader(network);
  const past = new EventHistory(network);
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((listener) => listener());
  const { exists, xlm } = horizonAccounts(network, options.horizonUrl ?? MAINNET.horizon);

  const wallet = walletAccount({
    network,
    session,
    load: options.walletSdk,
    // Nobody here can open an account with real XLM: it has to be there already.
    prepare: async ({ address }) => {
      if (!(await exists(address))) throw new PotosiError("AccountNotReady");
    },
  });
  const pollar = options.pollar === undefined ? null : pollarAccounts({ network, session, load: options.pollar, exists, xlm });
  const signers: Signers = (address) => pollar?.signers(address) ?? wallet.signers(address);

  return {
    mode: "mainnet",
    client: notifyingClients({ network, session, setup, signers, past, changed }),
    enter: unavailable,
    takeTestBonds: unavailable,
    passkey: null,
    wallet,
    pollar,
    helperKey: null,
    hostedHelper: null,
    breakIt: null,
    restore: () => {
      const signedIn = pollar?.current();
      if (signedIn) {
        // Its session may have ended meanwhile: `onEnd` says so.
        void pollar!.load().catch(() => {});
        return signedIn.address;
      }
      return wallet.current();
    },
    reset: () => {
      if (pollar?.current()) void pollar.signOut();
      session.clear();
      return mainnetBackend(options);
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
