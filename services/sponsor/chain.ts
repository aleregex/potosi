/** The sponsor's side of testnet: it is the source of the transaction and pays for it. */
import { Account, Networks, Operation, TransactionBuilder, rpc, xdr, type Keypair, type Transaction } from "@stellar/stellar-sdk";
import { Refusal } from "./refusal.ts";
import { strangerIn } from "./rules.ts";

/** Bid for inclusion, in stroops, on top of the resource fee. */
const INCLUSION_FEE = "100000";
const VALID_SECS = 60;

export interface Sent {
  hash: string;
  /** End of the transaction's validity, in unix seconds. */
  validUntil: number;
}

export interface Chain {
  /** The code a contract runs, or null when there is no such contract. */
  wasmHashOf(contractId: string): Promise<string | null>;
  /**
   * `account` is the passkey account the call is for: the one contract of its own it may touch.
   * `passed` is called once, when the network's simulation has accepted the call with its
   * signature and before anything is sent. What it throws stops the call.
   */
  send(func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[], account: string, passed: () => void): Promise<Sent>;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function testnetChain(rpcUrl: string, keypair: Keypair, maxFee: bigint): Chain {
  const server = new rpc.Server(rpcUrl, { timeout: 15_000 });
  /** One transaction at a time: the sponsor has one sequence number. */
  let queue: Promise<unknown> = Promise.resolve();
  let lastSequence = 0n;

  async function source(): Promise<Account> {
    const account = await server.getAccount(keypair.publicKey());
    // A node can still be behind the last transaction.
    while (BigInt(account.sequenceNumber()) < lastSequence) account.incrementSequenceNumber();
    return account;
  }

  /** The transaction of a call that the network accepts and the sponsor may pay for, not signed yet. */
  async function prepare(from: Account, validUntil: number, func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[], account: string): Promise<Transaction> {
    const draft = new TransactionBuilder(from, { fee: INCLUSION_FEE, networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.invokeHostFunction({ func, auth }))
      .setTimebounds(0, validUntil)
      .build();
    // With signatures attached the simulation checks them, as the network will.
    const simulation = await server.simulateTransaction(draft);
    if (rpc.Api.isSimulationError(simulation)) throw new Refusal(422, "The network would refuse this call.", simulation.error);
    if (rpc.Api.isSimulationRestore(simulation)) throw new Refusal(422, "The call needs archived data restored first.");
    if (strangerIn(simulation.transactionData.build().resources.footprint, account) !== undefined) {
      throw new Refusal(422, "This call runs a contract that is not part of Potosí.");
    }
    const transaction = rpc.assembleTransaction(draft, simulation).build();
    if (BigInt(transaction.fee) > maxFee) throw new Refusal(422, "This call costs more than the sponsor pays for one.");
    return transaction;
  }

  async function sendOne(func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[], account: string): Promise<{ sent: Sent; settled: Promise<void> }> {
    const validUntil = Math.floor(Date.now() / 1000) + VALID_SECS;
    const transaction = await prepare(await source(), validUntil, func, auth, account);
    transaction.sign(keypair);

    const sent = { hash: Buffer.from(transaction.hash()).toString("hex"), validUntil };
    const reply = await server.sendTransaction(transaction).catch(() => null);
    // No answer does not mean that it was not received. The caller is given the hash at once and
    // looks for it: waiting here could outlast the request, and the hash would be lost with it.
    if (reply === null) return { sent, settled: settle(sent, transaction.sequence) };
    if (reply.status !== "PENDING" && reply.status !== "DUPLICATE") {
      throw new Refusal(503, "The network did not take the transaction. Try again in a moment.");
    }
    const settled = settle(sent, transaction.sequence);
    await settled;
    // The caller reads the outcome from the network, whether or not it was seen here.
    return { sent, settled };
  }

  /** Waits until a transaction is in a ledger or its time is over, so that the next one is built on a used sequence number. */
  async function settle({ hash, validUntil }: Sent, sequence: string): Promise<void> {
    while (Date.now() <= validUntil * 1000) {
      await sleep(1_000);
      const result = await server.getTransaction(hash).catch(() => null);
      if (result !== null && result.status !== rpc.Api.GetTransactionStatus.NOT_FOUND) {
        lastSequence = BigInt(sequence);
        return;
      }
    }
  }

  return {
    async wasmHashOf(contractId) {
      try {
        const entry = await server.getContractData(contractId, xdr.ScVal.scvLedgerKeyContractInstance());
        const value = entry.val.type === "contractData" ? entry.val.contractData.val : null;
        if (value?.type !== "scvContractInstance") return null;
        const { executable } = value.instance;
        return executable.type === "contractExecutableWasm" ? Buffer.from(executable.wasmHash.value).toString("hex") : null;
      } catch {
        return null;
      }
    },
    async send(func, auth, account, passed) {
      // Simulated before it waits in line, where one that the network refuses would hold up the
      // others, and again when its turn comes: what it reads may have changed. A simulation does
      // not look at the sequence number.
      await prepare(new Account(keypair.publicKey(), "0"), 0, func, auth, account);
      passed();
      const sending = queue.then(() => sendOne(func, auth, account));
      queue = sending.then(({ settled }) => settled).catch(() => {});
      return sending.then(({ sent }) => sent);
    },
  };
}
