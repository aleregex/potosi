/** The refresh's side of testnet: one consistent read, and transactions signed by its two keys. */
import {
  Account,
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import type { NavPoint, ReportRules } from "../../scripts/lib/report-nav.ts";

/** Who signs: the admin of the stand-in sources, or the reporter of the price contract. */
export type Role = "sources" | "reporter";

/** Everything a refresh decides on, as one ledger had it. */
export interface ChainState {
  /** Close time of the latest ledger. */
  now: number;
  last: NavPoint;
  rules: ReportRules;
  /** When each source's reading was made, by contract. 0 when it has none. */
  readings: ReadonlyMap<string, number>;
  /** The last sequence number each account used. */
  sequences: Readonly<Record<Role, string>>;
}

/** Both calls take a price and the time it is from. */
export interface PriceCall {
  contractId: string;
  method: "set_price" | "report_nav";
  value: bigint;
  timestamp: bigint;
}

export type Sent =
  | { kind: "applied"; hash: string }
  /** Another transaction of this account took its place, or its end is not known: read again. */
  | { kind: "lost" }
  | { kind: "refused"; reason: string };

export interface PriceChain {
  /** The contract that takes the official value. */
  readonly priceContract: string;
  read(): Promise<ChainState>;
  /**
   * Sends one call as the transaction right after `sequence`. The network
   * applies only one transaction with that place, so of many senders that read
   * the same state one gets through.
   */
  send(role: Role, sequence: string, call: PriceCall): Promise<Sent>;
}

/** Bid for inclusion, in stroops, on top of the resource fee. */
const INCLUSION_FEE = "100000";
/** The most one of these transactions may cost: 0.5 test XLM. */
const MAX_FEE = 5_000_000n;
const VALID_SECS = 30;
const POLL_MS = 1_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A contract's instance storage, by the name of each key. */
function storageOf(entry: rpc.Api.LedgerEntryResult): Map<string, unknown> {
  const value = entry.val.type === "contractData" ? entry.val.contractData.val : null;
  if (value?.type !== "scvContractInstance") throw new Error("a price contract is not there");
  return new Map((value.instance.storage ?? []).map(({ key, val }) => [String(scValToNative(key)), scValToNative(val)]));
}

interface ReportParams {
  max_nav_jump_bps: number;
  min_report_gap_secs: bigint;
}

/**
 * The parameters a report is checked against. The contract keeps them inside
 * its rules, and rules that were proposed are the ones in force from their
 * time on, without any other call. The contracts before the release kept
 * `Params` by itself.
 */
export function paramsInForce(state: ReadonlyMap<string, unknown>, now: number): ReportParams {
  const pending = state.get("PendingRules") as { rules: { params: ReportParams }; effective_at: bigint } | undefined;
  if (pending !== undefined && Number(pending.effective_at) <= now) return pending.rules.params;
  const rules = state.get("Rules") as { params: ReportParams } | undefined;
  const params = rules?.params ?? (state.get("Params") as ReportParams | undefined);
  if (params === undefined) throw new Error("the price contract has no rules");
  return params;
}

export function testnetPrices(
  rpcUrl: string,
  { price, sources }: { price: string; sources: string[] },
  keys: Record<Role, Keypair>,
): PriceChain {
  const server = new rpc.Server(rpcUrl, { timeout: 15_000 });
  const instances = [price, ...sources].map((id) => new Contract(id).getFootprint());
  const accounts = (["sources", "reporter"] as const).map((role) =>
    xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: keys[role].xdrAccountId() })),
  );

  async function readOnce(): Promise<ChainState> {
    // The time first: the entries are then from that ledger or a later one.
    const { closeTime } = await server.getLatestLedger();
    const wanted = [...instances, ...accounts];
    const { entries } = await server.getLedgerEntries(...wanted);
    const found = new Map(entries.map((entry) => [entry.key.toXdr("base64"), entry]));
    const at = (key: xdr.LedgerKey, what: string) => {
      const entry = found.get(key.toXdr("base64"));
      if (entry === undefined) throw new Error(`${what} is not on testnet`);
      return entry;
    };
    const [state, ...stored] = instances.map((key) => storageOf(at(key, "a price contract")));
    const { nav, timestamp } = state.get("Nav") as NavPoint;
    const params = paramsInForce(state, Number(closeTime));
    const recent = state.get("Recent") as { nav: bigint; since: bigint }[];
    const sequence = (index: number, role: Role) => {
      const { val } = at(accounts[index], `the account of the ${role} key`);
      if (val.type !== "account") throw new Error("not an account");
      return val.account.seqNum.toString();
    };
    return {
      now: Number(closeTime),
      last: { nav, timestamp },
      rules: {
        maxJumpBps: params.max_nav_jump_bps,
        minGapSecs: Number(params.min_report_gap_secs),
        recent: recent.map((value) => ({ nav: value.nav, since: Number(value.since) })),
      },
      readings: new Map(
        sources.map((id, index) => [id, Number((stored[index].get("Last") as { timestamp: bigint } | undefined)?.timestamp ?? 0)]),
      ),
      sequences: { sources: sequence(0, "sources"), reporter: sequence(1, "reporter") },
    };
  }

  return {
    priceContract: price,

    read: () => readOnce().catch(async () => {
      await sleep(POLL_MS);
      return readOnce();
    }),

    async send(role, sequence, { contractId, method, value, timestamp }) {
      const key = keys[role];
      const draft = new TransactionBuilder(new Account(key.publicKey(), sequence), { fee: INCLUSION_FEE, networkPassphrase: Networks.TESTNET })
        .addOperation(new Contract(contractId).call(method, nativeToScVal(value, { type: "i128" }), nativeToScVal(timestamp, { type: "u64" })))
        .setTimeout(VALID_SECS)
        .build();
      const simulation = await server.simulateTransaction(draft);
      if (rpc.Api.isSimulationError(simulation)) {
        return { kind: "refused", reason: simulation.error.match(/Error\([^)]*\)/)?.[0] ?? "the simulation failed" };
      }
      if (rpc.Api.isSimulationRestore(simulation)) return { kind: "refused", reason: "the contract is archived" };
      if (simulation.result?.auth.some(({ credentials }) => credentials.type !== "sorobanCredentialsSourceAccount")) {
        return { kind: "refused", reason: `the ${role} key may not call ${method}` };
      }
      const transaction = rpc.assembleTransaction(draft, simulation).build();
      if (BigInt(transaction.fee) > MAX_FEE) return { kind: "refused", reason: "it costs more than a refresh pays" };
      transaction.sign(key);

      const hash = Buffer.from(transaction.hash()).toString("hex");
      // No answer does not mean it was not received: looking for the hash settles it.
      const reply = await server.sendTransaction(transaction).catch(() => null);
      if (reply?.status === "TRY_AGAIN_LATER") return { kind: "lost" };
      if (reply?.status === "ERROR") {
        const type = reply.errorResult?.result.type ?? "unknown";
        return type === "txBadSeq" ? { kind: "lost" } : { kind: "refused", reason: type };
      }
      for (let waited = 0; waited < VALID_SECS; waited += 1) {
        await sleep(POLL_MS);
        const result = await server.getTransaction(hash).catch(() => null);
        if (result?.status === rpc.Api.GetTransactionStatus.SUCCESS) return { kind: "applied", hash };
        if (result?.status === rpc.Api.GetTransactionStatus.FAILED) return { kind: "refused", reason: `transaction ${hash} failed` };
      }
      return { kind: "lost" };
    },
  };
}
