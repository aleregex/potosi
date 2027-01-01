/**
 * Everything that crosses the wire to Stellar, testnet or mainnet: batched contract reads,
 * dry runs, and the send-and-wait of a signed transaction. Every request has a
 * timeout, reads are retried once, and a failure is always a PotosiError.
 */
import {
  Account,
  Address,
  Asset,
  Contract,
  Operation,
  StrKey,
  TransactionBuilder,
  humanizeEvents,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
  type Keypair,
  type SorobanEvent,
  type Transaction,
} from "@stellar/stellar-sdk";
import { PotosiError, isPotosiError } from "../errors";
import { TESTNET, type NetworkInfo } from "../networks";
import { explorerLinks, type Deployment } from "./deployment";
import { authErrorOf, classicFailure, failureFromEvents, hostError } from "./codec";

export interface NetworkOptions {
  /** Testnet when it is not said. */
  on?: NetworkInfo;
  deployment?: Deployment;
  rpcUrl?: string;
  /** Limit of one request. */
  timeoutMs?: number;
  /** Pause between two looks at a transaction in flight, and before a retry. */
  pollMs?: number;
  /** How long to wait for a sent transaction before giving up on knowing. */
  confirmMs?: number;
}

export interface Invocation {
  contractId: string;
  method: string;
  args: xdr.ScVal[];
}

/** A new contract made from code that is already on the network. */
export interface Creation {
  /** SHA-256 of the Wasm, in hexadecimal. */
  wasmHash: string;
  /** Arguments of the contract's constructor. */
  args: xdr.ScVal[];
}

/** Signs for an account whose key this app does not hold. */
export interface TransactionSigner {
  address: string;
  /** How long a transaction stays valid while its owner looks at it. */
  validSecs: number;
  /** Adds its signature to the transaction, or throws. */
  sign(transaction: Transaction): Promise<void>;
  /** Sends what it just signed and returns its hash, where the signer does that itself. Without it the network sends it. */
  submit?(transaction: Transaction): Promise<string>;
}

const signerOf = (signer: Keypair | TransactionSigner): TransactionSigner =>
  "sign" in signer && "address" in signer
    ? signer
    : { address: signer.publicKey(), validSecs: VALID_SECS, sign: async (transaction) => transaction.sign(signer) };

export interface Confirmed {
  hash: string;
  /** Close time of the ledger that applied it. */
  time: number;
  events: SorobanEvent[];
  /** What the call returned. */
  returned?: xdr.ScVal;
}

/** How a transaction sent without a signature it needs ended. */
export interface Unsigned {
  hash: string;
  successful: boolean;
  /** The network's authorization error, such as `Error(Auth, InvalidAction)`. null when there is none. */
  authError: string | null;
}

export interface ContractEvents {
  events: rpc.Api.EventResponse[];
  /** Close times of the oldest and newest ledger the RPC has. */
  oldestTime: number;
  latestTime: number;
}

export interface Recorded {
  auth: xdr.SorobanAuthorizationEntry[];
  events: SorobanEvent[];
}

interface PendingView {
  key: string;
  invocation: Invocation;
  promise: Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}

/** Events asked for at once. */
const EVENT_PAGE = 1_000;
/** The public RPC refuses more calls than this in one request. */
const BATCH_LIMIT = 10;
/** A transaction not applied this long after it was built never will be. */
const VALID_SECS = 60;
/** Bid for inclusion, in stroops, on top of the resource fee. 0.01 test XLM. */
const INCLUSION_FEE = "100000";
/** How many times to wait for a node that is behind the last transaction. */
const CATCH_UP_TRIES = 8;
/** Source of the reads: the all-zero key. Nobody can sign for it, and a read needs no signature. */
const NOBODY = StrKey.encodeEd25519PublicKey(new Uint8Array(32));

const bytesOf = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** A failure to get an answer. An error that already says more passes through. */
export function noAnswer(error: unknown): PotosiError {
  return isPotosiError(error) ? error : new PotosiError("NetworkUnavailable");
}

/**
 * Runs `work` unless another tab of this browser is sending for the account:
 * both would use the same sequence number, and one of the two could not enter.
 * Browsers without the Web Locks API have only the guard of each tab.
 */
async function acrossTabs<T>(account: string, work: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks as LockManager | undefined;
  if (locks === undefined) return work();
  let answered = false;
  try {
    return await locks.request(`potosi.sending.${account}`, { ifAvailable: true }, (lock) => {
      answered = true;
      if (lock === null) throw new PotosiError("AlreadySending");
      return work();
    });
  } catch (error) {
    // A page may be denied the API itself, as in a frame without an origin: nothing has run yet.
    if (!answered) return work();
    throw error;
  }
}

export class SorobanNetwork {
  readonly info: NetworkInfo;
  readonly deployment: Deployment;
  readonly pollMs: number;
  readonly timeoutMs: number;
  private readonly confirmMs: number;
  private readonly rpcUrl: string;
  private readonly server: rpc.Server;
  private queue: PendingView[] = [];
  /** Reads must come from a node that has seen this ledger. */
  private minLedger = 0;
  /** Sequence number of each account's last confirmed transaction. */
  private readonly sequences = new Map<string, bigint>();
  private readonly sending = new Set<string>();

  constructor(options: NetworkOptions = {}) {
    this.info = options.on ?? TESTNET;
    this.deployment = options.deployment ?? this.info.deployment;
    this.rpcUrl = options.rpcUrl ?? this.info.rpc;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.pollMs = options.pollMs ?? 1_000;
    this.confirmMs = options.confirmMs ?? 120_000;
    this.server = new rpc.Server(this.rpcUrl, { timeout: this.timeoutMs });
  }

  /** Where the public explorer shows a transaction of this network. */
  transactionUrl(hash: string): string {
    return explorerLinks(this.deployment.explorer).transaction(hash);
  }

  /** One retry, then a clear error; on mainnet, whose public nodes now and then refuse a request, three, each after a longer wait. Only for requests that change nothing. */
  async retry<T>(read: () => Promise<T>): Promise<T> {
    const retries = this.info.name === "mainnet" ? 3 : 1;
    for (let tried = 0; ; tried += 1) {
      try {
        return await read();
      } catch (error) {
        if (isPotosiError(error) && error.errorName !== "NetworkUnavailable") throw error;
        if (tried === retries) throw noAnswer(error);
        await sleep(this.pollMs * 2 ** tried);
      }
    }
  }

  // ---------------------------------------------------------------- reads

  /**
   * Calls a contract view without a signature. Views asked for at the same
   * time share a request, and the same view asked for twice is sent once.
   */
  view(contractId: string, method: string, args: xdr.ScVal[] = []): Promise<unknown> {
    const key = [contractId, method, ...args.map((arg) => arg.toXdr("base64"))].join("|");
    const waiting = this.queue.find((item) => item.key === key);
    if (waiting) return waiting.promise;
    if (this.queue.length === 0) setTimeout(() => this.flush(), 0);
    let resolve!: PendingView["resolve"];
    let reject!: PendingView["reject"];
    const promise = new Promise<unknown>((onValue, onError) => {
      resolve = onValue;
      reject = onError;
    });
    this.queue.push({ key, invocation: { contractId, method, args }, promise, resolve, reject });
    return promise;
  }

  private flush(): void {
    const views = this.queue;
    this.queue = [];
    for (let start = 0; start < views.length; start += BATCH_LIMIT) {
      void this.readBatch(views.slice(start, start + BATCH_LIMIT));
    }
  }

  private async readBatch(views: PendingView[]): Promise<void> {
    try {
      const requests = views.map(({ invocation }, id) => ({
        jsonrpc: "2.0",
        id,
        method: "simulateTransaction",
        params: { transaction: this.build(new Account(NOBODY, "0"), invocation, 0).toXdr() },
      }));
      const replies = await this.fresh(() => this.retry(() => this.postBatch(requests)));
      views.forEach((view, id) => {
        const { error, results } = replies[id];
        try {
          if (error !== undefined) throw hostError(error);
          if (!results?.[0]) throw new PotosiError("NetworkUnavailable");
          view.resolve(scValToNative(xdr.ScVal.fromXdr(results[0].xdr, "base64")));
        } catch (problem) {
          view.reject(problem);
        }
      });
    } catch (problem) {
      for (const view of views) view.reject(noAnswer(problem));
    }
  }

  private async postBatch(requests: Array<{ id: number }>): Promise<rpc.Api.RawSimulateTransactionResponse[]> {
    const response = await fetch(this.rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(requests),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const body: unknown = await response.json();
    if (!response.ok || !Array.isArray(body)) throw new PotosiError("NetworkUnavailable");
    // A batch may be answered in any order.
    return requests.map(({ id }) => {
      const reply = body.find((item: { id?: unknown }) => item.id === id) as
        | { result?: rpc.Api.RawSimulateTransactionResponse }
        | undefined;
      if (!reply?.result) throw new PotosiError("NetworkUnavailable");
      return reply.result;
    });
  }

  /** The public RPC is several nodes. Asks again while the one that answers is behind our last transaction. */
  private async fresh<T extends { latestLedger: number }>(read: () => Promise<T[]>): Promise<T[]> {
    for (let attempt = 0; attempt < CATCH_UP_TRIES; attempt += 1) {
      const replies = await read();
      if (replies.every((reply) => reply.latestLedger >= this.minLedger)) return replies;
      await sleep(this.pollMs);
    }
    throw new PotosiError("NetworkUnavailable");
  }

  // ------------------------------------------------------------- dry runs

  private build(source: Account, what: Invocation | Creation, maxTime: number): Transaction {
    const operation =
      "wasmHash" in what
        ? Operation.createCustomContract({
            address: new Address(source.accountId()),
            wasmHash: bytesOf(what.wasmHash),
            // Without a salt the SDK picks a random one, so every contract is a new one.
            constructorArgs: what.args,
          })
        : new Contract(what.contractId).call(what.method, ...what.args);
    return new TransactionBuilder(source, { fee: INCLUSION_FEE, networkPassphrase: this.info.passphrase })
      .addOperation(operation)
      .setTimebounds(0, maxTime)
      .build();
  }

  private async ask(transaction: Transaction): Promise<rpc.Api.SimulateTransactionSuccessResponse> {
    const [reply] = await this.fresh(async () => [await this.retry(() => this.server.simulateTransaction(transaction))]);
    if (rpc.Api.isSimulationError(reply)) throw hostError(reply.error);
    if (!reply.result) throw new PotosiError("TransactionRejected");
    return reply;
  }

  private async simulate(transaction: Transaction): Promise<rpc.Api.SimulateTransactionSuccessResponse> {
    const reply = await this.ask(transaction);
    // An entry that is not covered by the source account needs a signature this client does not have.
    if (reply.result!.auth.some((entry) => entry.credentials.type !== "sorobanCredentialsSourceAccount")) {
      throw new PotosiError("NotAuthorized");
    }
    return reply;
  }

  /** Runs a call as `source` without sending it. Returns the events it would emit. */
  async dryRun(source: string, invocation: Invocation): Promise<SorobanEvent[]> {
    const reply = await this.simulate(this.build(new Account(source, "0"), invocation, 0));
    return humanizeEvents(reply.events);
  }

  /**
   * Runs a call as `source` without sending it, to see it refused. Returns the
   * network's own text, which names the contract's error, or null when the call
   * would go through.
   */
  async refusal(source: string, invocation: Invocation): Promise<string | null> {
    const transaction = this.build(new Account(source, "0"), invocation, 0);
    const [reply] = await this.fresh(async () => [await this.retry(() => this.server.simulateTransaction(transaction))]);
    return rpc.Api.isSimulationError(reply) ? reply.error : null;
  }

  /**
   * Runs a call without any signature and without a paying account. Returns the
   * authorizations it asks for, unsigned, and the events it would emit. This is
   * the dry run of an account that cannot be the source of a transaction.
   */
  async record(invocation: Invocation): Promise<Recorded> {
    const reply = await this.ask(this.build(new Account(NOBODY, "0"), invocation, 0));
    return { auth: reply.result!.auth, events: humanizeEvents(reply.events) };
  }

  /** Waits for a transaction somebody else sent. `maxTime` is the end of its validity. */
  async confirm(hash: string, maxTime: number, applied?: () => void): Promise<Confirmed> {
    const result = await this.waitFor(hash, maxTime);
    applied?.();
    this.minLedger = Math.max(this.minLedger, result.ledger);
    if (result.status === rpc.Api.GetTransactionStatus.FAILED) {
      throw classicFailure(result.resultXdr) ?? failureFromEvents(rpc.inspectDiagnosticEvents(result));
    }
    return {
      hash,
      // The RPC sends this number as text.
      time: Number(result.createdAt),
      // A classic operation, such as a trustline, comes with no contract events.
      events: (result.events?.contractEventsXdr ?? []).flatMap((events) => humanizeEvents(events)),
      returned: result.returnValue,
    };
  }

  /** The code of these contracts that is not on the network, or whose lifetime there has ended. */
  async missingCode(wasmHashes: string[]): Promise<string[]> {
    const keys = wasmHashes.map((hash) =>
      xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: new xdr.Hash(bytesOf(hash)) })),
    );
    const { entries, latestLedger } = await this.retry(() => this.server.getLedgerEntries(...keys));
    const alive = new Set(
      entries
        .filter(({ liveUntilLedgerSeq }) => liveUntilLedgerSeq === undefined || liveUntilLedgerSeq >= latestLedger)
        .map(({ key }) => key.toXdr("base64")),
    );
    return wasmHashes.filter((_, index) => !alive.has(keys[index].toXdr("base64")));
  }

  // -------------------------------------------------------------- sending

  /** Runs `work` unless this account already has a transaction in flight, here or in another tab. */
  async exclusively<T>(account: string, work: () => Promise<T>): Promise<T> {
    if (this.sending.has(account)) throw new PotosiError("AlreadySending");
    this.sending.add(account);
    try {
      return await acrossTabs(account, work);
    } finally {
      this.sending.delete(account);
    }
  }

  private async sourceAccount(address: string): Promise<Account> {
    const account = await this.retry(() => this.server.getAccount(address));
    const last = this.sequences.get(address) ?? 0n;
    return BigInt(account.sequenceNumber()) >= last ? account : new Account(address, last.toString());
  }

  /** Whether the RPC already knows an account, which can take a few seconds after funding it. */
  async waitForAccount(address: string): Promise<void> {
    for (let attempt = 0; attempt < 2 * CATCH_UP_TRIES; attempt += 1) {
      const found = await this.server.getAccount(address).then(
        () => true,
        () => false,
      );
      if (found) return;
      await sleep(this.pollMs);
    }
    throw new PotosiError("NetworkUnavailable");
  }

  /** Time of the latest ledger, which is what the network checks validity against. */
  async ledgerTime(): Promise<number> {
    const { price } = this.deployment;
    const [report, age] = await Promise.all([this.view(price, "last_report"), this.view(price, "staleness_secs")]);
    return Number((report as { timestamp: bigint }).timestamp + (age as bigint));
  }

  // ---------------------------------------------------------------- events

  /** The ledgers whose events the RPC still has. */
  async eventRange(): Promise<{ oldest: number; latest: number }> {
    const { oldestLedger, latestLedger } = await this.retry(() => this.server.getHealth());
    return { oldest: oldestLedger, latest: latestLedger };
  }

  /**
   * The events one contract, or several, emitted from ledger `start` up to, not including,
   * `end`, oldest first. The RPC looks through a limited number of ledgers per
   * request, so this follows its cursor until it has reached `end`. `account`
   * keeps only the events whose first or second topic after the name is that
   * address: its own, and those of others that name it. `token` adds the
   * transfers of that token, or of several, from it and to it.
   */
  async contractEvents(contractId: string | string[], start: number, end: number, account?: string, token?: string | string[]): Promise<ContractEvents> {
    // "**" stands for any further topics. An event that fits several comes once. The RPC takes up to five of these.
    const who = account === undefined ? null : new Address(account).toScVal().toXdr("base64");
    const topics = who === null ? {} : { topics: [["*", who, "**"], ["*", "*", who, "**"]] };
    const filters: rpc.Api.EventFilter[] = [{ type: "contract", contractIds: [contractId].flat(), ...topics }];
    if (who !== null && token !== undefined) {
      const transfer = nativeToScVal("transfer", { type: "symbol" }).toXdr("base64");
      filters.push({ type: "contract", contractIds: [token].flat(), topics: [[transfer, who, "**"], [transfer, "*", who, "**"]] });
    }
    const page = async (request: rpc.Api.GetEventsRequest) => {
      const [reply] = await this.fresh(async () => [await this.retry(() => this.server.getEvents(request))]);
      return reply;
    };
    let reply = await page({ filters, startLedger: start, endLedger: end, limit: EVENT_PAGE });
    const events = [...reply.events];
    // A cursor names a ledger in its upper half.
    while (BigInt(reply.cursor.split("-")[0]) >> 32n < BigInt(end - 1)) {
      const cursor = reply.cursor;
      reply = await page({ filters, cursor, limit: EVENT_PAGE });
      events.push(...reply.events.filter((event) => event.ledger < end));
      if (reply.cursor === cursor) break;
    }
    return { events, oldestTime: Number(reply.oldestLedgerCloseTime), latestTime: Number(reply.latestLedgerCloseTime) };
  }

  /** Number of the latest ledger, which allowances are counted in. */
  async latestLedger(): Promise<number> {
    return (await this.retry(() => this.server.getHealth())).latestLedger;
  }

  /**
   * Signs a call, sends it and waits until the network has decided. Returns
   * only once it is applied. `beforeSending` sees the dry run's events and can
   * still stop everything by throwing.
   */
  async invoke(key: Keypair | TransactionSigner, what: Invocation | Creation, beforeSending?: (events: SorobanEvent[]) => void): Promise<Confirmed> {
    const signer = signerOf(key);
    const { address } = signer;
    const [source, now] = await Promise.all([this.sourceAccount(address), this.ledgerTime()]);
    const maxTime = now + signer.validSecs;
    const draft = this.build(source, what, maxTime);
    const simulation = await this.simulate(draft);
    beforeSending?.(humanizeEvents(simulation.events));

    const transaction = rpc.assembleTransaction(draft, simulation).build();
    await signer.sign(transaction);
    const hash = await (signer.submit?.(transaction) ?? this.send(transaction));
    // A transaction that was applied used its sequence number, even if it failed.
    return this.confirm(hash, maxTime, () => this.sequences.set(address, BigInt(transaction.sequence)));
  }

  /** Signs classic operations, sends them in one transaction and waits until the network has decided. */
  async classic(key: Keypair | TransactionSigner, operations: xdr.Operation[]): Promise<Confirmed> {
    const signer = signerOf(key);
    const { address } = signer;
    const [source, now] = await Promise.all([this.sourceAccount(address), this.ledgerTime()]);
    const maxTime = now + signer.validSecs;
    const builder = new TransactionBuilder(source, { fee: INCLUSION_FEE, networkPassphrase: this.info.passphrase });
    for (const operation of operations) builder.addOperation(operation);
    const transaction = builder.setTimebounds(0, maxTime).build();
    await signer.sign(transaction);
    const hash = await (signer.submit?.(transaction) ?? this.send(transaction));
    return this.confirm(hash, maxTime, () => this.sequences.set(address, BigInt(transaction.sequence)));
  }

  /** Lets an account hold a classic asset written as `CODE:ISSUER`: a change_trust operation. */
  trust(key: Keypair | TransactionSigner, asset: string): Promise<Confirmed> {
    const [code, issuer] = asset.split(":");
    return this.classic(key, [Operation.changeTrust({ asset: new Asset(code, issuer) })]);
  }

  /** Creates a contract and returns its address with the transaction that made it. */
  async create(signer: Keypair, creation: Creation): Promise<Confirmed & { contractId: string }> {
    const confirmed = await this.invoke(signer, creation);
    if (confirmed.returned === undefined) throw new PotosiError("TransactionRejected");
    return { ...confirmed, contractId: Address.fromScVal(confirmed.returned).toString() };
  }

  /**
   * Sends a call that also needs somebody else's signature, with that one
   * missing. `invoke` refuses to do it. The network has to record it as failed.
   */
  async sendUnsigned(signer: Keypair, invocation: Invocation): Promise<Unsigned> {
    const address = signer.publicKey();
    const [source, now] = await Promise.all([this.sourceAccount(address), this.ledgerTime()]);
    const maxTime = now + VALID_SECS;
    const draft = this.build(source, invocation, maxTime);
    const transaction = rpc.assembleTransaction(draft, await this.ask(draft)).build();
    transaction.sign(signer);
    const hash = await this.send(transaction);
    const result = await this.waitFor(hash, maxTime);
    this.sequences.set(address, BigInt(transaction.sequence));
    this.minLedger = Math.max(this.minLedger, result.ledger);
    const successful = result.status === rpc.Api.GetTransactionStatus.SUCCESS;
    return { hash, successful, authError: successful ? null : authErrorOf(rpc.inspectDiagnosticEvents(result)) };
  }

  private async send(transaction: Transaction): Promise<string> {
    const hash = Array.from(transaction.hash(), (byte) => byte.toString(16).padStart(2, "0")).join("");
    for (let attempt = 0; attempt < 3; attempt += 1) {
      let reply: rpc.Api.SendTransactionResponse;
      try {
        reply = await this.server.sendTransaction(transaction);
      } catch {
        // No answer does not mean it was not received: waiting for the hash settles it.
        return hash;
      }
      if (reply.status === "PENDING" || reply.status === "DUPLICATE") return hash;
      if (reply.status === "ERROR") {
        throw new PotosiError("TransactionRejected", `The network said: ${reply.errorResult?.result.type ?? "unknown"}.`);
      }
      // TRY_AGAIN_LATER: the queue is full and the transaction was not taken.
      await sleep(3 * this.pollMs);
    }
    throw new PotosiError("NetworkUnavailable");
  }

  private async waitFor(
    hash: string,
    maxTime: number,
  ): Promise<rpc.Api.GetSuccessfulTransactionResponse | rpc.Api.GetFailedTransactionResponse> {
    const deadline = Date.now() + this.confirmMs;
    while (Date.now() < deadline) {
      await sleep(this.pollMs);
      const result = await this.server.getTransaction(hash).catch(() => null);
      if (result === null) continue;
      if (result.status !== rpc.Api.GetTransactionStatus.NOT_FOUND) return result;
      // Not in any ledger up to one closed after its validity ended: it can no longer be applied.
      if (Number(result.latestLedgerCloseTime) > maxTime) throw new PotosiError("NetworkUnavailable");
    }
    throw new PotosiError("Unconfirmed", `Check it at ${this.transactionUrl(hash)} before trying again.`);
  }
}
