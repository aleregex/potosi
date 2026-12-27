/**
 * Makes one complete loan on testnet with a new account and saves its signed
 * transactions and their results in docs/evidence/judge-loan.json, which
 * `pnpm judge` decodes.
 *
 * Usage: pnpm record:judge-loan
 *
 * The account's key is created in memory, funded by Friendbot with test XLM and
 * forgotten at the end. Testnet only. No `stellar` CLI.
 *
 * One of the six transactions is a request over the limit. A dry run refuses
 * it, and a client normally stops there, so it would leave no transaction. Here
 * the dry run is of a request for 1 PTSI, which the contract accepts; its
 * footprint and fee are then used for the request over the limit, which is sent.
 * The network runs it, the vault answers AboveLimit, and the ledger keeps a
 * failed transaction.
 *
 * Exit status: 0 when the loan was made, checked and saved, 1 otherwise.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { Account, Address, Contract, Keypair, nativeToScVal, Networks, Operation, rpc, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import "./lib/keeper-resolve.ts";
import type { LoanFile, LoanName, RecordedTransaction } from "./lib/judge-loan.ts";
import { request, rpcTransaction, rpcUrl } from "./lib/judge-net.ts";

// After the hook above, which lets lib/potosi load.
const { checkLoan, digestOf, LOAN_FILE } = await import("./lib/judge-loan.ts");

const ROOT = new URL("../", import.meta.url);
const FRIENDBOT = "https://friendbot.stellar.org";
const UNIT = 10_000_000n;
const BONDS = 1_000n * UNIT;
const DOLLARS = 500n * UNIT;
/** With 500 owed, 500 more is over 90% of what 1,000 bonds are worth. */
const TOO_MUCH = 500n * UNIT;
const VALID_SECS = 120;
const INCLUSION_FEE = "100000";

const server = new rpc.Server(rpcUrl(), { timeout: 15_000 });
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const deployment = JSON.parse(readFileSync(new URL("deployments/testnet.json", ROOT), "utf8")) as Record<
  "bond" | "price" | "ptsi" | "vault",
  { contractId: string }
>;
const contracts = {
  bond: deployment.bond.contractId,
  price: deployment.price.contractId,
  ptsi: deployment.ptsi.contractId,
  vault: deployment.vault.contractId,
};

const key = Keypair.random();
const account = key.publicKey();
const argumentsOf = (amount: bigint) => [new Address(account).toScVal(), nativeToScVal(amount, { type: "i128" })];

/** The account as the network has it, once it has seen this account's last transaction. */
async function current(after: bigint) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const found = await server.getAccount(account).catch(() => null);
    if (found !== null && BigInt(found.sequenceNumber()) >= after) return found;
    await pause(1_000);
  }
  throw new Error("testnet does not show the account");
}

let sequence = 0n;

async function send(name: LoanName, contractId: string, method: string, amount: bigint, dryRunOf = amount): Promise<RecordedTransaction> {
  const source = await current(sequence);
  const build = (operation: xdr.Operation) =>
    // A new object each time: building moves its sequence number on.
    new TransactionBuilder(new Account(account, source.sequenceNumber()), { fee: INCLUSION_FEE, networkPassphrase: Networks.TESTNET })
      .addOperation(operation)
      .setTimeout(VALID_SECS)
      .build();
  const simulation = await server.simulateTransaction(build(new Contract(contractId).call(method, ...argumentsOf(dryRunOf))));
  if (!rpc.Api.isSimulationSuccess(simulation)) throw new Error(`${name}: the dry run was refused`);
  // The account authorizes this very call. The footprint and the fee come from the dry run.
  const call = new xdr.InvokeContractArgs({
    contractAddress: new Address(contractId).toScAddress(),
    functionName: method,
    args: argumentsOf(amount),
  });
  const auth = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call),
      subInvocations: simulation.result?.auth[0]?.rootInvocation.subInvocations ?? [],
    }),
  });
  const operation = Operation.invokeHostFunction({ func: xdr.HostFunction.hostFunctionTypeInvokeContract(call), auth: [auth] });
  const transaction = rpc.assembleTransaction(build(operation), simulation).build();
  transaction.sign(key);
  sequence = BigInt(transaction.sequence);
  const hash = Buffer.from(transaction.hash()).toString("hex");
  const sent = await server.sendTransaction(transaction);
  if (sent.status !== "PENDING") throw new Error(`${name}: the network answered ${sent.status} ${sent.errorResult?.result.type ?? ""}`);
  for (let attempt = 0; attempt < 90; attempt += 1) {
    await pause(1_000);
    const seen = await rpcTransaction(hash);
    if (seen.status === "NOT_FOUND") continue;
    console.log(`${name.padEnd(9)} ${seen.status.padEnd(8)} https://stellar.expert/explorer/testnet/tx/${hash}`);
    return {
      name,
      hash,
      ledger: seen.ledger,
      closedAt: Number(seen.createdAt),
      successful: seen.status === "SUCCESS",
      envelopeXdr: seen.envelopeXdr,
      resultXdr: seen.resultXdr,
      resultMetaXdr: seen.resultMetaXdr,
    };
  }
  throw new Error(`${name}: testnet did not confirm ${hash}`);
}

try {
  const funded = await request(`${FRIENDBOT}?addr=${account}`);
  if (funded.status !== 200) throw new Error(`Friendbot answered ${funded.status}`);
  const { bond, vault } = contracts;
  const transactions = [
    await send("faucet", bond, "faucet", BONDS),
    await send("deposit", vault, "deposit", BONDS),
    await send("mint", vault, "mint", DOLLARS),
    await send("refused", vault, "mint", TOO_MUCH, UNIT),
    await send("repay", vault, "repay", DOLLARS),
    await send("withdraw", vault, "withdraw", BONDS),
  ];
  const body = {
    about:
      "One complete loan on Stellar testnet: signed envelopes, results and metadata as the RPC returned them. Made by pnpm record:judge-loan with a throwaway account.",
    recordedAt: new Date().toISOString(),
    network: "testnet" as const,
    account,
    transactions,
  };
  const file: LoanFile = { ...body, sha256: digestOf(body) };
  const { problems, seen } = checkLoan(file, contracts);
  if (problems.length > 0) throw new Error(problems.join("; "));
  writeFileSync(new URL(LOAN_FILE, ROOT), `${JSON.stringify(file, null, 2)}\n`);
  console.log(seen);
  console.log(`recorded in ${LOAN_FILE}`);
} catch (error) {
  console.error(`record-judge-loan: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
