/**
 * The checks of scheme_exact_stellar.md on what the client signed. Pure: they
 * take the transaction, the ledger number and the simulation's events, and ask
 * nothing of the network. Reason codes are those of the official
 * implementation (typescript/packages/mechanisms/stellar in the x402
 * repository).
 */
import {
  Address,
  Networks,
  Transaction,
  extractBaseAddress,
  scValToNative,
  type Operation,
  type xdr,
} from "@stellar/stellar-sdk";
import type { PaymentRequirements } from "./protocol.ts";

export interface Refusal {
  ok: false;
  reason: string;
  message?: string;
  payer?: string;
}

export interface Transfer {
  ok: true;
  payer: string;
  /** Nonce of the payer's authorization. The network accepts each one once. */
  nonce: string;
  operation: Operation.InvokeHostFunction;
  /** Latest expiration ledger among the authorization entries. */
  expiration: number;
  /** Earliest one. */
  firstExpiration: number;
}

const refuse = (reason: string, payer?: string, message?: string): Refusal => ({
  ok: false,
  reason: `invalid_exact_stellar_${reason}`,
  payer,
  message,
});

/** V1 and CAP-71 V2 address credentials. Source-account and delegated ones give nothing. */
function addressCredentials(credentials: xdr.SorobanCredentials) {
  if (credentials.type === "sorobanCredentialsAddress") return credentials.address;
  if (credentials.type === "sorobanCredentialsAddressV2") return credentials.addressV2;
  return undefined;
}

/** Checks structure, call, amount, recipient, sources and authorization entries. */
export function inspectTransfer(
  transactionXdr: string,
  requirements: PaymentRequirements,
  facilitator: string,
): Transfer | Refusal {
  let transaction: Transaction;
  let contract: string;
  let from: unknown;
  let to: unknown;
  let amount: unknown;
  try {
    // The passphrase does not change how the envelope is read.
    transaction = new Transaction(transactionXdr, Networks.TESTNET);
  } catch {
    return refuse("payload_malformed");
  }
  if (transaction.operations.length !== 1) return refuse("payload_wrong_operation");
  const operation = transaction.operations[0];
  if (operation.type !== "invokeHostFunction") return refuse("payload_wrong_operation");
  // A muxed form (M...) of the facilitator's account is still the facilitator.
  const sources = [transaction.source, operation.source];
  if (sources.some((source) => source && extractBaseAddress(source) === facilitator)) {
    return refuse("payload_unsafe_tx_or_op_source");
  }
  const { func } = operation;
  if (func.type !== "hostFunctionTypeInvokeContract") return refuse("payload_wrong_operation");
  const call = func.invokeContract;
  try {
    contract = Address.fromScAddress(call.contractAddress).toString();
  } catch {
    return refuse("payload_malformed");
  }
  if (contract !== requirements.asset) return refuse("payload_wrong_asset");
  if (call.functionName.toString() !== "transfer" || call.args.length !== 3) {
    return refuse("payload_wrong_function_name");
  }
  try {
    [from, to, amount] = call.args.map((arg) => scValToNative(arg));
  } catch {
    return refuse("payload_malformed");
  }
  if (typeof from !== "string" || call.args[2].type !== "scvI128") return refuse("payload_malformed");
  const payer = from;
  if (payer === facilitator) return refuse("payload_facilitator_is_payer", payer);
  if (to !== requirements.payTo) return refuse("payload_wrong_recipient", payer);
  if (amount !== BigInt(requirements.amount)) return refuse("payload_wrong_amount", payer);

  const entries = operation.auth ?? [];
  if (entries.length === 0) return refuse("payload_no_auth_entries", payer);
  let nonce: string | undefined;
  let pending = false;
  const expirations: number[] = [];
  for (const entry of entries) {
    const credentials = addressCredentials(entry.credentials);
    if (!credentials) return refuse("payload_unsupported_credential_type", payer);
    const signer = Address.fromScAddress(credentials.address).toString();
    if (signer === facilitator) return refuse("payload_facilitator_in_auth", payer);
    if (entry.rootInvocation.subInvocations.length > 0) {
      return refuse("payload_has_subinvocations", payer);
    }
    expirations.push(credentials.signatureExpirationLedger);
    const signed = credentials.signature.type !== "scvVoid";
    if (!signed) pending = true;
    if (signed && signer === payer) nonce = credentials.nonce.toString();
  }
  if (nonce === undefined) return refuse("payload_missing_payer_signature", payer);
  if (pending) return refuse("payload_unexpected_pending_signatures", payer);
  return {
    ok: true,
    payer,
    nonce,
    operation,
    expiration: Math.max(...expirations),
    firstExpiration: Math.min(...expirations),
  };
}

/**
 * The authorization must still be valid and must not outlive
 * `currentLedger + ceil(maxTimeoutSeconds / ledgerSeconds)`.
 */
export function checkExpiration(
  transfer: Transfer,
  currentLedger: number,
  maxTimeoutSeconds: number,
  ledgerSeconds: number,
): Refusal | null {
  if (transfer.firstExpiration <= currentLedger) {
    // The network would refuse it in simulation; saying why is kinder.
    return refuse(
      "payload_simulation_failed",
      transfer.payer,
      `the authorization expired at ledger ${transfer.firstExpiration}; the latest is ${currentLedger}`,
    );
  }
  const max = currentLedger + Math.ceil(maxTimeoutSeconds / ledgerSeconds);
  if (transfer.expiration > max) {
    return {
      ok: false,
      reason: "invalid_exact_stellar_signature_expiration_too_far",
      payer: transfer.payer,
      message: `expiration ledger ${transfer.expiration} is after ${max}`,
    };
  }
  return null;
}

/** A contract event of the simulation, in the shape `humanizeEvents` gives. */
export interface SimulatedEvent {
  type: string;
  contractId?: string;
  topics: unknown[];
  data: unknown;
}

/** The only balance change may be the payment itself: one `transfer` event of the asset. */
export function checkEvents(
  events: SimulatedEvent[],
  payer: string,
  requirements: PaymentRequirements,
): Refusal | null {
  const emitted = events.filter((event) => event.type === "contract");
  if (emitted.length === 0) return refuse("payload_no_transfer_events", payer);
  for (const event of emitted) {
    if (event.topics[0] !== "transfer" || event.topics.length < 3) {
      return refuse("payload_event_not_transfer", payer);
    }
    if (event.contractId !== requirements.asset) return refuse("payload_event_wrong_asset", payer);
  }
  if (emitted.length > 1) return refuse("payload_multiple_transfers", payer);
  const [{ topics, data }] = emitted;
  if (topics[1] !== payer) return refuse("payload_event_wrong_from", payer);
  if (topics[2] !== requirements.payTo) return refuse("payload_event_wrong_to", payer);
  if (data !== BigInt(requirements.amount)) return refuse("payload_event_wrong_amount", payer);
  return null;
}
