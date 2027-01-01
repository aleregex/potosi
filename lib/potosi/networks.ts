/**
 * The one description of each network: where it is asked, what is deployed on
 * it, and what this app does there. Whatever depends on the network reads it
 * here. No Stellar SDK, so a page can import it.
 */
import type { Mode, Operation } from "./client";
import { MAINNET_DEPLOYMENT, MAINNET_URLS, TESTNET_DEPLOYMENT, TESTNET_URLS, type Deployment } from "./soroban/deployment";

/** What the app offers on a network. On mainnet the money is real, so what only makes sense with test money is off. */
export interface Capabilities {
  /** The bond's faucet, the desk that sells test bonds and the test USDC. */
  testMoney: boolean;
  /** Accounts whose key this browser keeps, the helper's included. */
  browserKeys: boolean;
  /** The app's own passkey accounts, whose fees its sponsor pays. Passkeys through Pollar are another thing. */
  ownPasskeys: boolean;
  /** `/api/prices`, which writes the stand-in price sources. */
  priceRefresh: boolean;
  /** Everything outside the core path: Break It, lending, the helper, the bridge, the tour and the single tools. */
  tools: boolean;
  /** Selling bonds to the vault, and swapping PTSI for bonds. */
  sales: boolean;
}

export type NetworkName = Exclude<Mode, "mock">;

export interface NetworkInfo {
  name: NetworkName;
  /** What wallets call it. */
  walletName: string;
  passphrase: string;
  rpc: string;
  horizon: string;
  /** The public explorer, without a slash at its end. */
  explorer: string;
  deployment: Deployment;
  bondSymbol: string;
}

const EVERYTHING: Capabilities = { testMoney: true, browserKeys: true, ownPasskeys: true, priceRefresh: true, tools: true, sales: true };

const CAPABILITIES: Record<Mode, Capabilities> = {
  mock: EVERYTHING,
  testnet: EVERYTHING,
  mainnet: { testMoney: false, browserKeys: false, ownPasskeys: false, priceRefresh: false, tools: false, sales: false },
};

export { MAINNET_CAPS, explorerLinks } from "./soroban/deployment";

export const capabilitiesOf = (mode: Mode): Capabilities => CAPABILITIES[mode];

/** What can be signed on mainnet from here. Anything else is refused before the network is asked. */
const MAINNET_OPERATIONS: readonly Operation["kind"][] = ["deposit", "mint", "repay", "withdraw", "send"];
export const allowedOn = (name: NetworkName, kind: Operation["kind"]): boolean => name !== "mainnet" || MAINNET_OPERATIONS.includes(kind);

export const TESTNET: NetworkInfo = {
  name: "testnet",
  walletName: "Testnet",
  passphrase: "Test SDF Network ; September 2015",
  rpc: TESTNET_URLS.rpc,
  horizon: TESTNET_URLS.horizon,
  explorer: TESTNET_DEPLOYMENT.explorer,
  deployment: TESTNET_DEPLOYMENT,
  bondSymbol: "TBOND",
};

export const MAINNET: NetworkInfo = {
  name: "mainnet",
  walletName: "Mainnet",
  passphrase: "Public Global Stellar Network ; September 2015",
  rpc: MAINNET_URLS.rpc,
  horizon: MAINNET_URLS.horizon,
  explorer: MAINNET_DEPLOYMENT.explorer,
  deployment: MAINNET_DEPLOYMENT,
  bondSymbol: "USTRY",
};

/** The network behind a mode. The simulation has none of its own and names testnet's contracts, as it always did. */
export const networkOf = (mode: Mode): NetworkInfo => (mode === "mainnet" ? MAINNET : TESTNET);
