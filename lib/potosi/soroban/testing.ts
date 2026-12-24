/**
 * Test helper: answers for Stellar testnet, Horizon and Friendbot without a
 * network. The replies are the ones real testnet gave (recorded.fixture.json);
 * a test replaces the ones it is about.
 */
import { Address, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import type { TestnetOptions } from "./backend";
import { TESTNET_DEPLOYMENT } from "./deployment";
import recorded from "./recorded.fixture.json";
import { memoryStore } from "./store";

export { recorded };

interface RpcRequest {
  id: number;
  method: string;
  params: { transaction: string };
}

export interface Stub {
  /** Views by name, as in the recording. An `{ error }` is a refusal. */
  views: Record<string, string | { error: string }>;
  /** Reply to the dry run of an operation. */
  simulation: unknown;
  /** Reply to `sendTransaction`. */
  send: unknown;
  /** Successive replies to `getTransaction`; the last one repeats. */
  transaction: unknown[];
  /** Latest ledger number, as `getHealth` reports it. */
  ledger: number;
  /** Requests that get no answer: "views" for a batch of reads, otherwise the method. */
  silent: Set<string>;
  /** How many of the next batches of reads come from a node that is behind. */
  behind: number;
  friendbot: () => Response;
  horizon: () => Response;
  /** Every request made, in order. */
  calls: string[];
}

export const NOT_FOUND = { status: "NOT_FOUND", latestLedger: 1, latestLedgerCloseTime: "1", oldestLedger: 1, oldestLedgerCloseTime: "1" };

/** Options that keep a test fast: no real pauses and short limits. */
export function fastOptions(): TestnetOptions {
  return {
    rpcUrl: "https://rpc.test",
    horizonUrl: "https://horizon.test",
    friendbotUrl: "https://friendbot.test",
    timeoutMs: 40,
    pollMs: 1,
    confirmMs: 200,
    storage: memoryStore(),
  };
}

/** Name of the view a transaction reads, as in the recording. */
function viewName(envelope: string): string {
  const transaction = TransactionBuilder.fromXdr(envelope, Networks.TESTNET);
  const operation = "operations" in transaction ? transaction.operations[0] : null;
  if (operation?.type !== "invokeHostFunction" || operation.func.type !== "hostFunctionTypeInvokeContract") {
    throw new Error("not a contract call");
  }
  const contract = Address.fromScAddress(operation.func.value.contractAddress).toString();
  const name = operation.func.value.functionName.toString();
  const { bond, ptsi, oracles } = TESTNET_DEPLOYMENT;
  if (contract === bond) return `${name}:bond`;
  if (contract === ptsi) return `${name}:ptsi`;
  const oracle = oracles.find(({ contractId }) => contractId === contract);
  return oracle ? `${name}:${oracle.name}` : name;
}

/** A ledger later than any in the recording. */
const LATEST = Number.MAX_SAFE_INTEGER;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** A `fetch` to put in place of the real one, and the replies it will give. */
export function stubNetwork(): Stub & { fetch: typeof fetch } {
  const stub: Stub = {
    views: { ...recorded.views },
    simulation: recorded.simulations.deposit,
    send: { status: "PENDING", hash: "", latestLedger: 1, latestLedgerCloseTime: 1 },
    transaction: [NOT_FOUND, recorded.transactions.deposit],
    silent: new Set(),
    behind: 0,
    ledger: 6_413_000,
    friendbot: () => json({}),
    horizon: () => json({}),
    calls: [],
  };

  const reply = (request: RpcRequest): unknown => {
    switch (request.method) {
      case "getLedgerEntries":
        return recorded.accountEntry;
      case "simulateTransaction":
        return stub.simulation;
      case "sendTransaction":
        return stub.send;
      case "getTransaction":
        return stub.transaction.length > 1 ? stub.transaction.shift() : stub.transaction[0];
      default:
        throw new Error(`unexpected ${request.method}`);
    }
  };

  const view = ({ id, params }: RpcRequest) => {
    const value = stub.views[viewName(params.transaction)];
    const latestLedger = stub.behind > 0 ? 1 : LATEST;
    const result = typeof value === "string" ? { latestLedger, results: [{ xdr: value }] } : { latestLedger, ...value };
    return { jsonrpc: "2.0", id, result };
  };

  const answer = async (input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> => {
    const url = String(input instanceof Request ? input.url : input);
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as RpcRequest | RpcRequest[]) : null;
    const name = Array.isArray(body) ? "views" : (body?.method ?? new URL(url).hostname.split(".")[0]);
    stub.calls.push(name);
    if (stub.silent.has(name)) {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason as Error));
      });
    }
    if (name === "friendbot") return stub.friendbot();
    if (name === "horizon") return stub.horizon();
    if (Array.isArray(body)) {
      const replies = body.map(view);
      stub.behind = Math.max(0, stub.behind - 1);
      return json(replies);
    }
    if (body!.method === "getHealth") {
      return json({ jsonrpc: "2.0", id: body!.id, result: { status: "healthy", latestLedger: stub.ledger } });
    }
    return json({ jsonrpc: "2.0", id: body!.id, result: { ...(reply(body!) as object), latestLedger: LATEST } });
  };

  return Object.assign(stub, { fetch: answer as typeof fetch });
}
