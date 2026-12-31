/**
 * A transaction kept in docs/evidence/, and how much of it can be believed.
 *
 * Offline, `soundCall` computes the hash again from the envelope, checks the
 * signature of its source and of whoever wrapped it in a fee bump, and checks
 * that the contract events are the ones the result was hashed from. That the result is the network's is what
 * `againstHorizon` asks testnet, byte for byte.
 */
import { FeeBumpTransaction, Networks, scValToNative, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { decode, type Decoded } from "./judge-loan.ts";
import { horizonTransaction, rpcCall, rpcTransaction, type HorizonTransaction } from "./judge-net.ts";

export interface RecordedTx {
  hash: string;
  ledger: number;
  /** Unix seconds. */
  closedAt: number;
  successful: boolean;
  envelopeXdr: string;
  resultXdr: string;
  resultMetaXdr: string;
}

export interface Call extends Decoded {
  ledger: number;
  closedAt: number;
  /** The last moment the signed envelope was valid, in unix seconds. 0 for one without an end. */
  maxTime: number;
}

/** The call a recorded transaction made. Throws unless it succeeded and everything that can be recomputed agrees. */
export function soundCall(recorded: RecordedTx): Call {
  const found = decode(recorded);
  const short = `${recorded.hash.slice(0, 8)}…`;
  if (found.hash !== recorded.hash) throw new Error(`${short}: the envelope's hash is ${found.hash}`);
  if (!found.signed) throw new Error(`${short}: not signed by its source`);
  if (found.feeBump?.signed === false) throw new Error(`${short}: not signed by ${found.feeBump.payer}, who pays for it`);
  if (!found.successful || !recorded.successful) throw new Error(`${short}: it did not succeed`);
  if (!found.eventsHashed) throw new Error(`${short}: the events are not the ones the result was hashed from`);
  const sent = TransactionBuilder.fromXdr(recorded.envelopeXdr, Networks.TESTNET);
  const transaction = sent instanceof FeeBumpTransaction ? sent.innerTransaction : sent;
  return { ...found, ledger: recorded.ledger, closedAt: recorded.closedAt, maxTime: Number(transaction.timeBounds?.maxTime ?? 0) };
}

/** The data of the first event of `contract` whose first topics are `topics`, or undefined. */
export function eventData({ events }: Pick<Call, "events">, contract: string, topics: readonly string[]): unknown {
  return events.find((event) => event.contractId === contract && topics.every((topic, index) => event.topics[index] === topic))?.data;
}

/** A field of an event's data. Token events carry a bare amount or a map with `amount`. */
export function eventAmount(data: unknown, field = "amount"): bigint | null {
  const value = typeof data === "object" && data !== null ? (data as Record<string, unknown>)[field] : data;
  return typeof value === "bigint" ? value : null;
}

/** The transaction as the RPC has it. It keeps about seven days. */
export async function fetchRecorded(hash: string): Promise<RecordedTx> {
  const seen = await rpcTransaction(hash);
  if (seen.status === "NOT_FOUND") throw new Error(`the RPC no longer has ${hash}: record a run within about seven days of making it`);
  return {
    hash,
    ledger: seen.ledger,
    closedAt: Number(seen.createdAt),
    successful: seen.status === "SUCCESS",
    envelopeXdr: seen.envelopeXdr,
    resultXdr: seen.resultXdr,
    resultMetaXdr: seen.resultMetaXdr,
  };
}

interface EventsPage {
  events: { topic: string[]; value: string; txHash: string }[];
  cursor: string;
  latestLedger: number;
}

const native = (base64: string) => scValToNative(xdr.ScVal.fromXdr(base64, "base64")) as unknown;

/** The transactions, of those the RPC still has events for, in which one of `contracts` named one of `accounts`. */
export async function hashesNaming(contracts: string[], accounts: readonly string[]): Promise<string[]> {
  const { oldestLedger } = await rpcCall<{ oldestLedger: number }>("getHealth");
  const filters = [{ type: "contract", contractIds: contracts }];
  // The oldest ledger moves on while the requests are on their way.
  const startLedger = oldestLedger + 120;
  const hashes = new Set<string>();
  let cursor: string | undefined;
  for (;;) {
    const page: EventsPage = await rpcCall("getEvents", {
      filters,
      ...(cursor === undefined ? { startLedger } : {}),
      pagination: { limit: 1000, ...(cursor === undefined ? {} : { cursor }) },
    });
    for (const { topic, value, txHash } of page.events) {
      const named = [...topic.map(native), (native(value) as { to?: unknown } | null)?.to];
      if (named.some((item) => typeof item === "string" && accounts.includes(item))) hashes.add(txHash);
    }
    // A cursor names a ledger in its upper half.
    const reached = Number(BigInt(page.cursor.split("-")[0]) >> 32n);
    if (reached >= page.latestLedger || page.cursor === cursor) return [...hashes];
    cursor = page.cursor;
  }
}

/** What testnet says otherwise than the record, for each named transaction. */
export async function againstHorizon(transactions: ReadonlyArray<readonly [string, RecordedTx]>): Promise<string[]> {
  const problems: string[] = [];
  for (const [name, recorded] of transactions) {
    const found = (await horizonTransaction(recorded.hash)) as (HorizonTransaction & { created_at?: string }) | null;
    if (found === null) {
      problems.push(`${name}: testnet has no transaction ${recorded.hash}`);
      continue;
    }
    if (found.envelope_xdr !== recorded.envelopeXdr) problems.push(`${name}: the network has another envelope`);
    if (found.result_xdr !== recorded.resultXdr) problems.push(`${name}: the network has another result`);
    if (found.ledger !== recorded.ledger || found.successful !== recorded.successful) problems.push(`${name}: the network has another ledger or outcome`);
    if (found.created_at !== undefined && Date.parse(found.created_at) / 1000 !== recorded.closedAt) problems.push(`${name}: the network has another date`);
  }
  return problems;
}
