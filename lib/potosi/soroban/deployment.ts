/** The deployed contracts, read from `deployments/testnet.json` and `deployments/mainnet.json` at build time. */
import mainnet from "../../../deployments/mainnet.json";
import deployment from "../../../deployments/testnet.json";
import { isNetworkAddress } from "../address.ts";
import { isNextRelease } from "../release.ts";

export interface OracleInfo {
  contractId: string;
  /** The feed it stands in for. See docs/simulated.md. */
  name: string;
}

export interface Deployment {
  /** The public explorer of its network. */
  explorer: string;
  /** The bond as a classic asset, `CODE:ISSUER`, which an account needs a trustline for. null for a bond that is a contract of ours. */
  classicBond: string | null;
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
  /** The same USDC as a classic asset, `CODE:ISSUER`, where people bring and take their own. null for a test one. */
  classicUsdc: string | null;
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

const EXPLORER = "https://stellar.expert/explorer/testnet";

export const TESTNET_DEPLOYMENT: Deployment = {
  explorer: EXPLORER,
  classicBond: null,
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
  classicUsdc: null,
};

/** The contracts on mainnet: real money, small caps and no audit (docs/mainnet.md). Nothing there is a stand-in, so there is no desk and no lending pool. */
export const MAINNET_DEPLOYMENT: Deployment = {
  explorer: "https://stellar.expert/explorer/public",
  classicBond: mainnet.bond.asset,
  bond: mainnet.bond.contractId,
  price: mainnet.price.contractId,
  ptsi: mainnet.ptsi.contractId,
  vault: mainnet.vault.contractId,
  // The same code as testnet's, which its hashes say.
  marketPrices: isNextRelease(deployment) && mainnet.price.wasmSha256 === deployment.price.wasmSha256 && mainnet.vault.wasmSha256 === deployment.vault.wasmSha256,
  oracles: Object.entries(mainnet.oracles).map(([name, contractId]) => ({ contractId, name })),
  payee: mainnet.accounts.admin,
  market: { pair: mainnet.markets.ptsiUsdcPair, usdc: mainnet.markets.usdc },
  lending: null,
  desk: null,
  swapRouter: mainnet.markets.soroswapRouter,
  swapUsdc: mainnet.markets.usdc,
  // Circle's, whose contract is the one on record: a test works the address out.
  classicUsdc: "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
};

/** The most PTSI that the vault on mainnet lets one account owe, and issues in all. No key can change them. */
export const MAINNET_CAPS = { account: BigInt(mainnet.vault.config.account_cap), total: BigInt(mainnet.vault.config.total_cap) };

/** The pages of a public explorer. */
export const explorerLinks = (explorer: string) => ({
  transaction: (hash: string) => `${explorer}/tx/${hash}`,
  contract: (contractId: string) => `${explorer}/contract/${contractId}`,
  account: (address: string) => `${explorer}/account/${address}`,
  /** `asset` is `CODE:ISSUER`. */
  asset: (asset: string) => `${explorer}/asset/${asset.replace(":", "-")}`,
});

/** The same on testnet, for the pages that are only about it. */
const { transaction: transactionUrl, contract: contractUrl, account: accountUrl } = explorerLinks(EXPLORER);
export { transactionUrl, contractUrl, accountUrl };
/** The same transaction as data: the explorer's page is empty until its scripts run. */
export const transactionJsonUrl = (hash: string) => `${TESTNET_URLS.horizon}/transactions/${hash}`;

/** Public testnet services (https://developers.stellar.org/docs/networks). Each can be overridden at build time. */
export const TESTNET_URLS = {
  rpc: process.env.NEXT_PUBLIC_POTOSI_RPC_URL || "https://soroban-testnet.stellar.org",
  horizon: process.env.NEXT_PUBLIC_POTOSI_HORIZON_URL || "https://horizon-testnet.stellar.org",
  friendbot: process.env.NEXT_PUBLIC_POTOSI_FRIENDBOT_URL || "https://friendbot.stellar.org",
};

/** Public mainnet services. Each can be overridden at build time. */
export const MAINNET_URLS = {
  rpc: process.env.NEXT_PUBLIC_POTOSI_MAINNET_RPC_URL || "https://mainnet.sorobanrpc.com",
  horizon: process.env.NEXT_PUBLIC_POTOSI_MAINNET_HORIZON_URL || "https://horizon.stellar.org",
};
