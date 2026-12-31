/** The deployed contracts, read from `deployments/testnet.json` at build time. */
import deployment from "../../../deployments/testnet.json";
import { isNetworkAddress } from "../address.ts";
import { isNextRelease } from "../release.ts";

export interface OracleInfo {
  contractId: string;
  /** The feed it stands in for. See docs/simulated.md. */
  name: string;
}

export interface Deployment {
  bond: string;
  price: string;
  ptsi: string;
  vault: string;
  /**
   * True when these contracts sell and redeem at the prices of docs/release.md.
   * The ones before used the official value for both, whatever the market said.
   */
  marketPrices: boolean;
  oracles: OracleInfo[];
  /** Receives the invoices of the demo. */
  payee: string;
  /** The PTSI/USDC pair on Soroswap. null when none is recorded for this PTSI. */
  market: { pair: string; usdc: string } | null;
  /** The Blend lending pool of PTSI and its test USDC. null when none is recorded for this PTSI. */
  lending: { pool: string; usdc: string } | null;
  /** The desk that sells test bonds for a test USDC of ours. null when none is recorded for this bond and price. */
  desk: { contractId: string; usdc: string } | null;
  /** Soroswap's router and the test USDC of its swap pool. */
  swapRouter: string;
  swapUsdc: string;
}

/** The network of these contracts, as wallets write it: "Testnet". */
export const NETWORK_NAME = deployment.network.charAt(0).toUpperCase() + deployment.network.slice(1);

/** An entry left by an older deployment names another PTSI, and is not this one's market. */
function recordedMarket(): Deployment["market"] {
  const found: { ptsi: string; usdc: string; pair?: string } | undefined = deployment.markets?.soroswap;
  if (!found?.pair || found.ptsi !== deployment.ptsi.contractId) return null;
  return { pair: found.pair, usdc: found.usdc };
}

function recordedLending(): Deployment["lending"] {
  const found: { ptsi: string; usdc: string; pool?: string } | undefined = deployment.markets?.blend;
  if (!found?.pool || found.ptsi !== deployment.ptsi.contractId) return null;
  return { pool: found.pool, usdc: found.usdc };
}

/** What `scripts/deploy-desk.ts` records. */
export interface DeskRecord {
  contractId: string;
  bond: string;
  price: string;
  usdc: { contractId: string };
}

/** The desk of a deployment record, or null when it has none or its desk sells another bond or reads another price. */
export function recordedDesk(from: { bond: { contractId: string }; price: { contractId: string }; desk?: DeskRecord }): Deployment["desk"] {
  const { desk } = from;
  if (!desk || desk.bond !== from.bond.contractId || desk.price !== from.price.contractId) return null;
  return { contractId: desk.contractId, usdc: desk.usdc.contractId };
}

/** The address of the hosted helper in a deployment record, or null when it has none that can exist. */
export function recordedHelper(from: object): string | null {
  const address = (from as { helper?: { address?: unknown } }).helper?.address;
  return typeof address === "string" && isNetworkAddress(address) ? address : null;
}

/** The project's helper, which a scheduled job runs: `helper.address` of `deployments/testnet.json`. null while there is none. */
export const hostedHelper = () => recordedHelper(deployment);

export const TESTNET_DEPLOYMENT: Deployment = {
  bond: deployment.bond.contractId,
  price: deployment.price.contractId,
  ptsi: deployment.ptsi.contractId,
  vault: deployment.vault.contractId,
  marketPrices: isNextRelease(deployment),
  oracles: deployment.testOracles.map(({ contractId, standsFor }) => ({ contractId, name: standsFor })),
  payee: deployment.accounts.admin,
  market: recordedMarket(),
  lending: recordedLending(),
  desk: recordedDesk(deployment),
  swapRouter: deployment.markets.soroswap.router,
  swapUsdc: deployment.markets.soroswap.usdc,
};

const EXPLORER = "https://stellar.expert/explorer/testnet";

export const transactionUrl = (hash: string) => `${EXPLORER}/tx/${hash}`;
/** The same transaction as data: the explorer's page is empty until its scripts run. */
export const transactionJsonUrl = (hash: string) => `${TESTNET_URLS.horizon}/transactions/${hash}`;
export const contractUrl = (contractId: string) => `${EXPLORER}/contract/${contractId}`;
export const accountUrl = (address: string) => `${EXPLORER}/account/${address}`;

/** Public testnet services (https://developers.stellar.org/docs/networks). Each can be overridden at build time. */
export const TESTNET_URLS = {
  rpc: process.env.NEXT_PUBLIC_POTOSI_RPC_URL || "https://soroban-testnet.stellar.org",
  horizon: process.env.NEXT_PUBLIC_POTOSI_HORIZON_URL || "https://horizon-testnet.stellar.org",
  friendbot: process.env.NEXT_PUBLIC_POTOSI_FRIENDBOT_URL || "https://friendbot.stellar.org",
};
