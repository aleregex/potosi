/** Development only: what the Pollar page reads from testnet by itself, and the faucet that funds a wallet. */
import type { Address } from "@/lib/potosi/client";
import { TESTNET_URLS } from "@/lib/potosi/soroban/deployment";
import { sleep } from "@/lib/potosi/soroban/network";

/** Who paid for a transaction, as the ledger recorded it. */
export interface LedgerFee {
  payer: Address;
  /** In stroops. */
  charged: string;
  feeBump: boolean;
}

const TIMEOUT_MS = 15_000;
/** Horizon can be a few seconds behind the RPC. */
const TRIES = 8;

const get = (url: string) => fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });

/** null when the ledger does not have the transaction. */
export async function readFee(hash: string, pauseMs = 1_000): Promise<LedgerFee | null> {
  for (let attempt = 0; attempt < TRIES; attempt += 1) {
    if (attempt > 0) await sleep(pauseMs);
    const response = await get(`${TESTNET_URLS.horizon}/transactions/${hash}`).catch(() => null);
    if (!response?.ok) continue;
    const body = (await response.json()) as { fee_account: string; fee_charged: string | number; fee_bump_transaction?: unknown };
    return { payer: body.fee_account, charged: String(body.fee_charged), feeBump: body.fee_bump_transaction !== undefined };
  }
  return null;
}

/** The account's test XLM, or null when it is not on testnet yet. */
export async function readXlm(address: Address): Promise<string | null> {
  const response = await get(`${TESTNET_URLS.horizon}/accounts/${address}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Horizon answered ${response.status}`);
  const { balances } = (await response.json()) as { balances: Array<{ asset_type: string; balance: string }> };
  return balances.find(({ asset_type }) => asset_type === "native")?.balance ?? "0";
}

/** Asks Friendbot, testnet's faucet, for test XLM. Its refusal is passed on in its own words. */
export async function fundWithFriendbot(address: Address): Promise<void> {
  const response = await get(`${TESTNET_URLS.friendbot}/?addr=${address}`);
  if (!response.ok) throw new Error(`Friendbot answered ${response.status}: ${await response.text()}`);
}
