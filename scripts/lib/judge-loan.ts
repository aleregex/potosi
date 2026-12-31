/**
 * The loan recorded in docs/evidence/judge-loan.json: six signed transactions of
 * one account on testnet, with their results, as the network returned them. This
 * decodes them and says whether they show what the README says. No network.
 *
 * What ties the parts together, without trusting the file:
 *   - a transaction's hash is computed again from its envelope;
 *   - its signature is checked with the account's public key;
 *   - the result holds the SHA-256 of the return value and the contract events,
 *     so the events are the ones the network hashed.
 * The network's own notes on a run (diagnostic events) are under no hash. The
 * contract's error code and the price it used are read from those; `--live`
 * compares them with the network while its RPC still has the transaction.
 */
import { createHash } from "node:crypto";
import { Address, FeeBumpTransaction, humanizeEvents, Keypair, Networks, scValToNative, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { ErrorCode } from "../../lib/potosi/errors.ts";
import { maxDebt } from "../../lib/potosi/pricing.ts";
import { formatAmount } from "../../lib/potosi/units.ts";

export const LOAN_FILE = "docs/evidence/judge-loan.json";
export const LOAN_NAMES = ["faucet", "deposit", "mint", "refused", "repay", "withdraw"] as const;
export type LoanName = (typeof LOAN_NAMES)[number];

export interface RecordedTransaction {
  name: LoanName;
  hash: string;
  ledger: number;
  /** Unix seconds. */
  closedAt: number;
  successful: boolean;
  envelopeXdr: string;
  resultXdr: string;
  resultMetaXdr: string;
}

export interface LoanFile {
  about: string;
  recordedAt: string;
  network: "testnet";
  account: string;
  transactions: RecordedTransaction[];
  /** Of everything above. It shows an accidental change; it proves nothing about who wrote the file. */
  sha256: string;
}

export interface Contracts {
  bond: string;
  price: string;
  ptsi: string;
  vault: string;
}

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");

export function digestOf(file: Omit<LoanFile, "sha256">): string {
  const { about, recordedAt, network, account, transactions } = file;
  return sha256(JSON.stringify({ about, recordedAt, network, account, transactions }));
}

// ---- Decoding ----

interface Event {
  contractId: string | null;
  topics: unknown[];
  data: unknown;
}

export interface Decoded {
  hash: string;
  /** Whose transaction it is. In a fee bump, the one inside. */
  source: string;
  /** Whether its source signed it, alone. */
  signed: boolean;
  /** Who wrapped it in a fee bump, and whether they signed that, alone. null for a plain transaction. */
  feeBump: { payer: string; signed: boolean } | null;
  /** What the network charged, in stroops. */
  feeCharged: bigint;
  contract: string;
  method: string;
  args: unknown[];
  /** Contracts whose instance the signed footprint names. */
  reads: Set<string>;
  successful: boolean;
  /** Contract events. The result's hash covers them. */
  events: Event[];
  /** Whether that hash matches. Always false for a failed transaction, which has none. */
  eventsHashed: boolean;
  /** The network's notes. Under no hash. */
  notes: Event[];
}

function plainEvent(event: xdr.ContractEvent): Event {
  const [{ contractId, topics, data }] = humanizeEvents([event]);
  return { contractId: contractId ?? null, topics, data };
}

function metaOf(base64: string): xdr.TransactionMetaV4 {
  const meta = xdr.TransactionMeta.fromXdr(base64, "base64");
  if (meta.type !== "v4") throw new Error(`unexpected transaction meta ${meta.type}`);
  return meta.v4;
}

const signedBy = (account: string, { signatures, hash }: { signatures: readonly xdr.DecoratedSignature[]; hash: Uint8Array }) =>
  signatures.length === 1 && Keypair.fromPublicKey(account).verify(hash, signatures[0].signature.value);

/** What the network says became of the transaction. In a fee bump, of the one inside, whose hash it has to name. */
function outcomeOf(resultXdr: string, inner: Uint8Array | null) {
  const { feeCharged, result } = xdr.TransactionResult.fromXdr(resultXdr, "base64");
  if (result.type !== "txFeeBumpInnerSuccess" && result.type !== "txFeeBumpInnerFailed") {
    if (inner !== null) throw new Error(`the result is ${result.type}, not that of a fee bump`);
    return { feeCharged, result };
  }
  const { transactionHash, result: within } = result.innerResultPair;
  if (inner === null || hex(transactionHash.value) !== hex(inner)) throw new Error("the result is that of another transaction");
  return { feeCharged, result: within.result };
}

export function decode({ envelopeXdr, resultXdr, resultMetaXdr }: Pick<RecordedTransaction, "envelopeXdr" | "resultXdr" | "resultMetaXdr">): Decoded {
  const sent = TransactionBuilder.fromXdr(envelopeXdr, Networks.TESTNET);
  const bump = sent instanceof FeeBumpTransaction ? sent : null;
  const transaction = sent instanceof FeeBumpTransaction ? sent.innerTransaction : sent;
  const [operation, ...others] = transaction.operations;
  if (others.length > 0 || operation?.type !== "invokeHostFunction") throw new Error("not a single contract call");
  if (operation.func.type !== "hostFunctionTypeInvokeContract") throw new Error("not a contract call");
  const { contractAddress, functionName, args } = operation.func.invokeContract;

  const envelope = transaction.toEnvelope();
  const ext = envelope.type === "envelopeTypeTx" ? envelope.v1.tx.ext : null;
  if (ext?.type !== "sorobanData") throw new Error("the envelope has no footprint");
  const { readOnly, readWrite } = ext.sorobanData.resources.footprint;
  const reads = new Set(
    [...readOnly, ...readWrite].flatMap((key) =>
      key.type === "contractData" && key.contractData.key.type === "scvLedgerKeyContractInstance"
        ? [Address.fromScAddress(key.contractData.contract).toString()]
        : [],
    ),
  );

  const own = transaction.hash();
  const { feeCharged, result } = outcomeOf(resultXdr, bump && own);
  const meta = metaOf(resultMetaXdr);
  const rawEvents = meta.operations.flatMap(({ events }) => events);
  let successful = false;
  let eventsHashed = false;
  if (result.type === "txSuccess") {
    const [outcome] = result.results;
    const call = outcome?.type === "opInner" && outcome.tr.type === "invokeHostFunction" ? outcome.tr.invokeHostFunctionResult : null;
    if (call?.type !== "invokeHostFunctionSuccess") throw new Error("the result is not that of a contract call");
    successful = true;
    const returnValue = meta.sorobanMeta?.returnValue;
    if (!returnValue) throw new Error("the call returned nothing");
    const covered = new xdr.InvokeHostFunctionSuccessPreImage({ returnValue, events: rawEvents });
    eventsHashed = sha256(covered.toXdr()) === hex(call.success.value);
  } else if (result.type !== "txFailed") {
    throw new Error(`the result is ${result.type}`);
  }

  return {
    hash: hex(sent.hash()),
    source: transaction.source,
    signed: signedBy(transaction.source, { signatures: transaction.signatures, hash: own }),
    feeBump: bump && { payer: bump.feeSource, signed: signedBy(bump.feeSource, { signatures: bump.signatures, hash: bump.hash() }) },
    feeCharged,
    contract: Address.fromScAddress(contractAddress).toString(),
    method: functionName.toString(),
    args: args.map((arg) => scValToNative(arg) as unknown),
    reads,
    successful,
    events: rawEvents.map(plainEvent),
    eventsHashed,
    notes: meta.diagnosticEvents.map(({ event }) => plainEvent(event)),
  };
}

/**
 * The metadata in a form two nodes agree on. Each node measures for itself how
 * long a call took, and lists the ledger entries a call changed in its own
 * order: the first is left out and the second is sorted.
 */
export function comparableMeta(base64: string): string {
  const { ext, txChangesBefore, operations, txChangesAfter, sorobanMeta, events, diagnosticEvents } = metaOf(base64);
  const kept = diagnosticEvents.filter(({ event }) => plainEvent(event).topics[0] !== "core_metrics");
  const changes = operations.map((operation) => operation.changes.map((change) => change.toXdr("base64")).sort());
  const rest = new xdr.TransactionMetaV4({
    ext,
    txChangesBefore,
    operations: operations.map((operation) => new xdr.OperationMetaV2({ ext: operation.ext, changes: [], events: operation.events })),
    txChangesAfter,
    sorobanMeta,
    events,
    diagnosticEvents: kept,
  });
  return JSON.stringify([rest.toXdr("base64"), changes]);
}

// ---- What the loan shows ----

const amountIn = (data: unknown): unknown => (typeof data === "object" && data !== null && "amount" in data ? data.amount : data);
const fieldIn = (data: unknown, name: string): unknown => (data as Record<string, unknown> | null)?.[name];

/** What the price contract answered during the call, from the network's notes. */
function answered({ notes }: Decoded, price: string, method: string): bigint {
  const note = notes.find(({ contractId, topics }) => contractId === price && topics[0] === "fn_return" && topics[1] === method);
  if (note === undefined) throw new Error(`the price contract did not answer ${method}`);
  return BigInt(note.data as bigint | number);
}

/** The code of the error the contract itself returned, or null. */
function contractError({ notes }: Decoded, contract: string): number | null {
  for (const { contractId, topics } of notes) {
    if (contractId !== contract || topics[0] !== "error") continue;
    const code = fieldIn(topics[1], "code");
    if (fieldIn(topics[1], "type") === "contract" && typeof code === "number") return code;
  }
  return null;
}

export interface LoanVerdict {
  problems: string[];
  /** One line on what was seen. Empty when something is wrong. */
  seen: string;
}

export function checkLoan(file: LoanFile, contracts: Contracts): LoanVerdict {
  const problems: string[] = [];
  const need = (condition: boolean, problem: string) => {
    if (!condition) problems.push(problem);
  };
  need(file.network === "testnet", "it is not of testnet");
  need(digestOf(file) === file.sha256, "the file changed after it was recorded: its SHA-256 differs");
  const names = file.transactions.map(({ name }) => name).join(", ");
  if (names !== LOAN_NAMES.join(", ")) return { problems: [...problems, `it holds ${names}, not ${LOAN_NAMES.join(", ")}`], seen: "" };

  const { account } = file;
  const { bond, price, ptsi, vault } = contracts;
  const all = {} as Record<LoanName, Decoded>;
  for (const [index, recorded] of file.transactions.entries()) {
    const { name } = recorded;
    try {
      const seen = decode(recorded);
      all[name] = seen;
      need(seen.hash === recorded.hash, `${name}: the envelope's hash is ${seen.hash}, not ${recorded.hash}`);
      need(seen.source === account && seen.signed, `${name}: not signed by ${account}`);
      need(seen.feeBump === null, `${name}: a fee bump, not a plain transaction`);
      need(seen.successful === recorded.successful, `${name}: the result does not say successful=${recorded.successful}`);
      need(seen.successful === (name !== "refused"), `${name}: successful=${seen.successful}`);
      need(!seen.successful || seen.eventsHashed, `${name}: the events are not the ones the result was hashed from`);
      need(index === 0 || recorded.ledger > file.transactions[index - 1].ledger, `${name}: not in a later ledger than the one before`);
    } catch (error) {
      problems.push(`${name}: cannot be decoded: ${(error as Error).message}`);
    }
  }
  if (problems.length > 0) return { problems, seen: "" };

  const { deposit, mint, refused, repay, withdraw, faucet } = all;
  const bonds = deposit.args[1] as bigint;
  const dollars = mint.args[1] as bigint;
  const tooMuch = refused.args[1] as bigint;
  const called = (name: LoanName, contract: string, method: string, amount: bigint) => {
    const { args, ...seen } = all[name];
    need(seen.contract === contract && seen.method === method, `${name}: called ${seen.method} of ${seen.contract}`);
    need(args.length === 2 && args[0] === account && args[1] === amount, `${name}: called with other arguments`);
  };
  called("faucet", bond, "faucet", bonds);
  called("deposit", vault, "deposit", bonds);
  called("mint", vault, "mint", dollars);
  called("refused", vault, "mint", tooMuch);
  called("repay", vault, "repay", dollars);
  called("withdraw", vault, "withdraw", bonds);

  const happened = ({ events }: Decoded, contract: string, topics: unknown[], amount: bigint) =>
    events.some((event) => event.contractId === contract && topics.every((topic, index) => event.topics[index] === topic) && amountIn(event.data) === amount);
  const left = ({ events }: Decoded, name: string, field: string) =>
    fieldIn(events.find(({ contractId, topics }) => contractId === vault && topics[0] === name && topics[1] === account)?.data, field);

  need(happened(faucet, bond, ["mint", account], bonds), "faucet: the bonds did not reach the account");
  need(happened(deposit, bond, ["transfer", account, vault], bonds), "deposit: the bonds did not move to the vault");
  need(left(deposit, "deposited", "collateral") === bonds, "deposit: the vault did not set the bonds aside");
  need(happened(mint, ptsi, ["mint", account], dollars), "mint: the dollars were not issued to the account");
  need(left(mint, "minted", "debt") === dollars, "mint: the vault did not write the debt down");
  need(mint.reads.has(price) && refused.reads.has(price), "mint: the price contract was not among the contracts of the call");
  need(happened(repay, ptsi, ["burn", account], dollars), "repay: the dollars were not destroyed");
  need(left(repay, "repaid", "debt") === 0n, "repay: a debt was left");
  need(happened(withdraw, bond, ["transfer", vault, account], bonds), "withdraw: the bonds did not come back");
  need(left(withdraw, "withdrawn", "collateral") === 0n, "withdraw: the vault kept bonds");

  try {
    const limitDuring = (seen: Decoded) => {
      const share = Number(answered(seen, price, "max_ltv_bps"));
      need(share <= 9000, `the limit was ${share / 100}% of the bonds' value, above 90%`);
      return maxDebt(bonds, answered(seen, price, "mint_price"), share);
    };
    need(dollars <= limitDuring(mint), "mint: more dollars came out than the limit");
    const limit = limitDuring(refused);
    need(dollars + tooMuch > limit, "refused: what was asked for is within the limit");
    const code = contractError(refused, vault);
    need(code === ErrorCode.AboveLimit, `refused: the vault's error is ${code ?? "missing"}, not AboveLimit (${ErrorCode.AboveLimit})`);
    if (problems.length > 0) return { problems, seen: "" };
    return {
      problems,
      seen:
        `${formatAmount(bonds)} bonds set aside, $${formatAmount(dollars)} out, $${formatAmount(dollars)} back, ${formatAmount(bonds)} bonds free; ` +
        `$${formatAmount(tooMuch)} more, over the $${formatAmount(limit)} limit, failed with AboveLimit (${code})`,
    };
  } catch (error) {
    return { problems: [...problems, (error as Error).message], seen: "" };
  }
}
