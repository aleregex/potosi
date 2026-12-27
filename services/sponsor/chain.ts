/** The sponsor's side of testnet: it is the source of the transaction and pays for it. */
import { Networks, Operation, TransactionBuilder, rpc, xdr, type Account, type Keypair } from "@stellar/stellar-sdk";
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
  /** `account` is the passkey account the call is for: the one contract of its own it may touch. */
  send(func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[], account: string): Promise<Sent>;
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

  async function sendOne(func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[], account: string): Promise<Sent> {
    const validUntil = Math.floor(Date.now() / 1000) + VALID_SECS;
    const draft = new TransactionBuilder(await source(), { fee: INCLUSION_FEE, networkPassphrase: Networks.TESTNET })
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
    transaction.sign(keypair);

    const reply = await server.sendTransaction(transaction);
    if (reply.status !== "PENDING" && reply.status !== "DUPLICATE") {
      throw new Refusal(503, "The network did not take the transaction. Try again in a moment.");
    }
    // Waited for here, so that the next one is built on a used sequence number.
    for (let attempt = 0; attempt < VALID_SECS; attempt += 1) {
      await sleep(1_000);
      const result = await server.getTransaction(reply.hash).catch(() => null);
      if (result !== null && result.status !== rpc.Api.GetTransactionStatus.NOT_FOUND) {
        lastSequence = BigInt(transaction.sequence);
        break;
      }
    }
    // The caller reads the outcome from the network, whether or not it was seen here.
    return { hash: reply.hash, validUntil };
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
    send(func, auth, account) {
      const sent = queue.then(() => sendOne(func, auth, account));
      queue = sent.catch(() => {});
      return sent;
    },
  };
}
