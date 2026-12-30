/**
 * What `pnpm judge --live` and the recorders ask Stellar testnet, over HTTPS
 * with `fetch` alone. POTOSI_HORIZON_URL and POTOSI_RPC_URL replace the public
 * endpoints, as in `pnpm proof`.
 */
import { Account, Address, Contract, nativeToScVal, Networks, scValToNative, StrKey, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { NoAnswer } from "./claims.ts";

const TIMEOUT_MS = 10_000;
const PAUSE_MS = 1_000;
const trimmed = (url: string) => url.replace(/\/+$/, "");

export const horizonUrl = () => trimmed(process.env.POTOSI_HORIZON_URL ?? "https://horizon-testnet.stellar.org");
export const rpcUrl = () => trimmed(process.env.POTOSI_RPC_URL ?? "https://soroban-testnet.stellar.org");

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");

/** One request. No connection, a timeout, a 429 or a server error is `NoAnswer`; any other status is an answer. */
export async function request(url: string, init: RequestInit = {}): Promise<{ status: number; text: string }> {
  let status: number;
  let text: string;
  try {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    status = response.status;
    text = await response.text();
  } catch (error) {
    const cause = (error as Error).cause as (Error & { code?: string }) | undefined;
    throw new NoAnswer(`${new URL(url).host}: ${cause?.message || cause?.code || (error as Error).message}`);
  }
  if (status === 429 || status >= 500) throw new NoAnswer(`${new URL(url).host} answered ${status}`);
  return { status, text };
}

/** Runs a read again once when nothing answered. */
export async function twice<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (!(error instanceof NoAnswer)) throw error;
    await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    return read();
  }
}

export interface HorizonTransaction {
  successful: boolean;
  ledger: number;
  source_account: string;
  fee_account: string;
  envelope_xdr: string;
  result_xdr: string;
}

/** A record of Horizon, or null when it has none. */
async function horizon<T>(path: string): Promise<T | null> {
  const { status, text } = await twice(() => request(`${horizonUrl()}${path}`));
  if (status === 404) return null;
  if (status !== 200) throw new Error(`Horizon answered ${status} for ${path}`);
  return JSON.parse(text) as T;
}

export const horizonTransaction = (hash: string) => horizon<HorizonTransaction>(`/transactions/${hash}`);
/** Who created an account, and in which transaction. null when Horizon has no such account or it was not created by another. */
export async function creationOf(address: string): Promise<{ creator: string; hash: string } | null> {
  interface Page {
    _embedded: { records: Array<{ type: string; funder?: string; account?: string; transaction_hash: string }> };
  }
  const page = await horizon<Page>(`/accounts/${address}/operations?order=asc&limit=1`);
  const first = page?._embedded.records[0];
  return first?.type === "create_account" && first.account === address && first.funder !== undefined ? { creator: first.funder, hash: first.transaction_hash } : null;
}

export const accountExists = async (address: string) => (await horizon(`/accounts/${address}`)) !== null;

export async function rpcCall<T>(method: string, params?: unknown): Promise<T> {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, ...(params === undefined ? {} : { params }) });
  const headers = { "content-type": "application/json" };
  const { status, text } = await twice(() => request(rpcUrl(), { method: "POST", headers, body }));
  if (status !== 200) throw new Error(`the RPC answered ${status} to ${method}`);
  const reply = JSON.parse(text) as { result?: T; error?: { message: string } };
  if (reply.result === undefined) throw new Error(`the RPC refused ${method}: ${reply.error?.message ?? "no reason given"}`);
  return reply.result;
}

export interface RpcTransaction {
  status: "SUCCESS" | "FAILED" | "NOT_FOUND";
  ledger: number;
  createdAt: string;
  envelopeXdr: string;
  resultXdr: string;
  resultMetaXdr: string;
}

/** The public RPC keeps about seven days; NOT_FOUND after that. */
export const rpcTransaction = (hash: string) => rpcCall<RpcTransaction>("getTransaction", { hash });

async function ledgerEntry(key: xdr.LedgerKey): Promise<xdr.LedgerEntryData | null> {
  const { entries } = await rpcCall<{ entries?: { xdr: string }[] }>("getLedgerEntries", { keys: [key.toXdr("base64")] });
  return entries?.[0] ? xdr.LedgerEntryData.fromXdr(entries[0].xdr, "base64") : null;
}

/**
 * SHA-256 of the code a contract runs: "" for a contract the network has but
 * that has no Wasm of its own (a Stellar asset's), null when there is none.
 */
export async function contractCodeHash(contractId: string): Promise<string | null> {
  const key = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(contractId).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
  const entry = await ledgerEntry(key);
  if (entry === null) return null;
  if (entry.type !== "contractData" || entry.contractData.val.type !== "scvContractInstance") {
    throw new Error(`${contractId} is not a contract instance`);
  }
  const { executable } = entry.contractData.val.instance;
  return executable.type === "contractExecutableWasm" ? hex(executable.wasmHash.value) : "";
}

export async function contractCode(sha256: string): Promise<Uint8Array | null> {
  const hash = new xdr.Hash(Buffer.from(sha256, "hex"));
  const entry = await ledgerEntry(xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash })));
  if (entry === null) return null;
  if (entry.type !== "contractCode") throw new Error(`${sha256} is not contract code`);
  return entry.contractCode.code;
}

/** Whether an address of either kind is on the network. */
export async function addressExists(address: string): Promise<boolean> {
  return StrKey.isValidContract(address) ? (await contractCodeHash(address)) !== null : accountExists(address);
}

/** A contract's answer as the `stellar` CLI prints it, which is how docs/claims.json writes it. */
/**
 * An argument of a claim, as the contract takes it: an address, or an amount. Amounts are whole numbers in
 * digits and travel as i128, the type of every amount in these contracts.
 */
export function argumentValue(argument: string, value: string): xdr.ScVal {
  if (StrKey.isValidEd25519PublicKey(value) || StrKey.isValidContract(value)) return new Address(value).toScVal();
  if (/^(0|[1-9]\d{0,37})$/.test(value)) return nativeToScVal(BigInt(value), { type: "i128" });
  throw new Error(`${argument}: only addresses and amounts can be passed`);
}

export function asPrinted(value: xdr.ScVal): unknown {
  switch (value.type) {
    case "scvVoid":
      return null;
    case "scvVec":
      return (value.vec ?? []).map(asPrinted);
    case "scvMap":
      return Object.fromEntries((value.map ?? []).map(({ key, val }) => [String(scValToNative(key)), asPrinted(val)]));
    case "scvU64":
    case "scvI64":
      return Number(scValToNative(value));
    default: {
      // 128-bit integers go as text, because JSON's numbers cannot hold them.
      const native: unknown = scValToNative(value);
      return typeof native === "bigint" ? native.toString() : native;
    }
  }
}

/** Simulates a read-only call, unsigned, from a public key. */
export async function simulate(contractId: string, name: string, source: string, values: xdr.ScVal[] = []): Promise<unknown> {
  const transaction = new TransactionBuilder(new Account(source, "0"), { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(new Contract(contractId).call(name, ...values))
    .setTimeout(0)
    .build()
    .toEnvelope()
    .toXdr("base64");
  const { error, results } = await rpcCall<{ error?: string; results?: { xdr: string }[] }>("simulateTransaction", { transaction });
  if (error !== undefined || !results?.[0]) throw new Error((error ?? "no result").split("\n")[0]);
  return asPrinted(xdr.ScVal.fromXdr(results[0].xdr, "base64"));
}
