/**
 * What differs between the two modes the suite runs in. In mock mode the
 * numbers are fixed, so tests state them. On testnet the clock cannot be moved
 * and the price is live, so tests compare with what the contracts say, read
 * here directly with the Stellar SDK and not through the app's own client.
 */
import { Account, Address, Contract, Keypair, Networks, StrKey, TransactionBuilder, nativeToScVal, rpc, scValToNative } from "@stellar/stellar-sdk";
import { expect, type Locator, type Page } from "@playwright/test";
import deployment from "../../deployments/testnet.json";
import { SCALE, maxDebt, mockBackend, redeemQuote, DEFAULT_PARAMS, type KeyValueStore } from "../../lib/potosi";
import { testnetBackend } from "../../lib/potosi/soroban";

export const LIVE = process.env.E2E_MODE === "testnet";

/** Word on the strip at the top of every page. */
export const STRIP = LIVE ? "testnet" : "simulated";

/** What a transaction hash looks like. */
export const HASH = LIVE ? /[0-9a-f]{64}/ : /sim-/;

const server = new rpc.Server("https://soroban-testnet.stellar.org", { timeout: 15_000 });
const NOBODY = StrKey.encodeEd25519PublicKey(new Uint8Array(32));

async function view<T>(contractId: string, method: string, ...addresses: string[]): Promise<T> {
  const transaction = new TransactionBuilder(new Account(NOBODY, "0"), { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(new Contract(contractId).call(method, ...addresses.map((address) => nativeToScVal(new Address(address)))))
    .setTimebounds(0, 0)
    .build();
  const reply = await server.simulateTransaction(transaction);
  if (!rpc.Api.isSimulationSuccess(reply) || !reply.result) throw new Error(`${method} failed on testnet`);
  return scValToNative(reply.result.retval) as T;
}

export interface Terms {
  mintPrice: bigint;
  maxLtvBps: number;
  stalenessSecs: number;
}

/** The price contract's answers right now. */
export async function chainTerms(): Promise<Terms> {
  const [mintPrice, maxLtvBps, age] = await Promise.all([
    view<bigint>(deployment.price.contractId, "mint_price"),
    view<number>(deployment.price.contractId, "max_ltv_bps"),
    view<bigint>(deployment.price.contractId, "staleness_secs"),
  ]);
  return { mintPrice, maxLtvBps, stalenessSecs: Number(age) };
}

export const chainPosition = (user: string) => view<{ collateral: bigint; debt: bigint }>(deployment.vault.contractId, "position", user);
export const chainTotals = () => view<{ collateral: bigint }>(deployment.vault.contractId, "totals");
export const chainPtsi = (user: string) => view<bigint>(deployment.ptsi.contractId, "balance", user);

/** A storage of its own, with `values` in it to begin with. */
function storageWith(values: Map<string, string>): KeyValueStore {
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  };
}

/**
 * Where the visitor's bonds are, read through the app's own client: on testnet
 * a second one that asks the contracts, in mock mode one over the world that
 * the page keeps in its tab.
 */
export async function bondsOf(page: Page, account: string | null): Promise<{ wallet: bigint; kept: bigint; owed: bigint }> {
  const backend = LIVE
    ? testnetBackend({ storage: storageWith(new Map()), sponsorUrl: null })
    : mockBackend(undefined, storageWith(new Map(await page.evaluate(() => Object.entries({ ...window.sessionStorage }) as Array<[string, string]>))));
  const address = LIVE ? account! : backend.restore()!;
  const client = backend.client(address);
  const [{ bond }, { collateral, debt }] = await Promise.all([client.balances(address), client.position(address)]);
  return { wallet: bond, kept: collateral, owed: debt };
}

/** Waits until the page shows the limit the chain gives for this much collateral. */
export async function expectChainLimit(limit: Locator, collateral: bigint, format: (value: bigint) => string): Promise<void> {
  await expect(async () => {
    const { mintPrice, maxLtvBps } = await chainTerms();
    await expect(limit).toContainText(format(maxDebt(collateral, mintPrice, maxLtvBps)), { timeout: 1_000 });
  }).toPass({ timeout: 60_000 });
}

/** Somebody else's address, new every time. */
export const newAddress = () => Keypair.random().publicKey();

/**
 * Redemptions are paid from the reserve, which on testnet is whatever earlier
 * sales left there. When it is too small another visitor sells bonds first, as
 * the market maker does in the simulated world.
 */
export async function ensureReserve(ptsi: bigint): Promise<void> {
  const [{ reserve }, accrued] = await Promise.all([
    view<{ reserve: bigint }>(deployment.vault.contractId, "totals"),
    view<bigint>(deployment.price.contractId, "nav_accrued"),
  ]);
  if (reserve >= 2n * redeemQuote(ptsi, accrued, DEFAULT_PARAMS).gross) return;
  const other = testnetBackend({ storage: storageWith(new Map()) });
  const seller = await other.enter(1_000n * SCALE);
  await other.client(seller).sell(seller, 1_000n * SCALE);
}

/** A transaction as Horizon has it, a service the app does not use for this. null when it never shows up. */
async function onHorizon(hash: string): Promise<{ successful: boolean; source_account: string } | null> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const response = await fetch(`https://horizon-testnet.stellar.org/transactions/${hash}`);
    if (response.ok) return (await response.json()) as { successful: boolean; source_account: string };
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  return null;
}

export const succeededOnTestnet = async (hash: string) => (await onHorizon(hash))?.successful === true;

/** Whether testnet recorded this transaction, and recorded it as failed. */
export const failedOnTestnet = async (hash: string) => (await onHorizon(hash))?.successful === false;

/** The account that sent and paid for a transaction. */
export const sourceOf = async (hash: string) => (await onHorizon(hash))?.source_account ?? null;
