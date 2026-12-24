/**
 * The paying side of x402 `exact` on Stellar testnet: read the 402, sign a
 * Soroban authorization entry for one token transfer, send it with the request.
 * See docs/x402.md.
 */
import {
  Account,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  authorizeEntry,
  nativeToScVal,
  rpc,
  type Keypair,
  type xdr,
} from "@stellar/stellar-sdk";
import {
  NETWORK,
  PAYMENT_REQUIRED_HEADER,
  PAYMENT_RESPONSE_HEADER,
  PAYMENT_SIGNATURE_HEADER,
  SCHEME,
  X402_VERSION,
  decodeHeader,
  encodeHeader,
  type PaymentPayload,
  type PaymentRequired,
  type PaymentRequirements,
  type ResourceInfo,
  type SettlementResponse,
} from "../../services/x402-api/protocol.ts";

/** Source of the built transaction. Not the payer, so that the payer gets its own authorization entry. */
const NOBODY = StrKey.encodeEd25519PublicKey(new Uint8Array(32));

/** What this client is willing to pay: it signs nothing outside these. */
export interface Limits {
  asset: string;
  maxAmount: bigint;
}

/** The requirement to pay, or why none of the offered ones is acceptable. */
export function chooseRequirements(required: unknown, limits: Limits): PaymentRequirements {
  const offer = required as Partial<PaymentRequired> | undefined;
  if (offer?.x402Version !== X402_VERSION || !Array.isArray(offer.accepts)) {
    throw new Error("the server did not answer with x402 version 2 payment requirements");
  }
  const found = offer.accepts.find(
    (item) =>
      item.scheme === SCHEME &&
      item.network === NETWORK &&
      item.asset === limits.asset &&
      item.extra?.areFeesSponsored === true &&
      /^[1-9][0-9]*$/.test(item.amount) &&
      BigInt(item.amount) <= limits.maxAmount,
  );
  if (!found) {
    throw new Error(
      `nothing offered is "${SCHEME}" on ${NETWORK} in ${limits.asset} for at most ${limits.maxAmount} units`,
    );
  }
  return found;
}

export interface SignOptions {
  server: rpc.Server;
  payer: Keypair;
  /** Seconds between ledgers, to turn `maxTimeoutSeconds` into an expiration ledger. */
  ledgerSeconds: number;
  /** For tests of the server's refusals: what to sign instead of what was asked. */
  instead?: {
    asset?: string;
    payTo?: string;
    amount?: bigint;
    /** Ledgers from the latest one to the expiration. */
    ledgers?: number;
    passphrase?: string;
  };
}

/** Builds the transaction of one `transfer`, with the payer's signed authorization. Returns its XDR. */
export async function signTransfer(requirements: PaymentRequirements, options: SignOptions): Promise<string> {
  const { server, payer, instead } = options;
  const args = [
    nativeToScVal(payer.publicKey(), { type: "address" }),
    nativeToScVal(instead?.payTo ?? requirements.payTo, { type: "address" }),
    nativeToScVal(instead?.amount ?? BigInt(requirements.amount), { type: "i128" }),
  ];
  const build = (auth: xdr.SorobanAuthorizationEntry[]) =>
    new TransactionBuilder(new Account(NOBODY, "0"), { fee: "100", networkPassphrase: Networks.TESTNET })
      .addOperation(
        Operation.invokeContractFunction({
          contract: instead?.asset ?? requirements.asset,
          function: "transfer",
          args,
          auth,
        }),
      )
      .setTimeout(requirements.maxTimeoutSeconds)
      .build();
  const simulate = async (auth: xdr.SorobanAuthorizationEntry[]) => {
    const transaction = build(auth);
    const reply = await server.simulateTransaction(transaction);
    if (!rpc.Api.isSimulationSuccess(reply)) {
      const why = "error" in reply ? reply.error.split("\n")[0] : "no result";
      throw new Error(`the payment does not simulate (is there enough balance?): ${why}`);
    }
    return { transaction, reply };
  };

  const wanted = (await simulate([])).reply.result?.auth ?? [];
  if (wanted.length !== 1) throw new Error(`expected one authorization to sign, found ${wanted.length}`);
  const { sequence } = await server.getLatestLedger();
  const ledgers = instead?.ledgers ?? Math.ceil(requirements.maxTimeoutSeconds / options.ledgerSeconds);
  const signed = await authorizeEntry(
    wanted[0],
    payer,
    sequence + ledgers,
    instead?.passphrase ?? Networks.TESTNET,
  );
  // A payment built to be refused would not simulate with its signature enforced.
  if (instead) return build([signed]).toXdr();
  const { transaction, reply } = await simulate([signed]);
  return rpc.assembleTransaction(transaction, reply).build().toXdr();
}

export const paymentPayload = (
  requirements: PaymentRequirements,
  transaction: string,
  resource?: ResourceInfo,
): PaymentPayload => ({ x402Version: X402_VERSION, resource, accepted: requirements, payload: { transaction } });

export interface Answer {
  status: number;
  body: unknown;
  required: PaymentRequired | undefined;
  settlement: SettlementResponse | undefined;
}

/**
 * A new connection per request. A pooled one may have been closed by the server
 * while a script sat in a blocking `stellar` call, and a payment is not a
 * request to retry blindly.
 */
export const NEW_CONNECTION = { connection: "close" };

/** `GET` the resource, with a `PAYMENT-SIGNATURE` header when one is given. */
export async function get(url: string, signature?: string): Promise<Answer> {
  const response = await fetch(url, {
    headers: { ...NEW_CONNECTION, ...(signature === undefined ? {} : { [PAYMENT_SIGNATURE_HEADER]: signature }) },
    signal: AbortSignal.timeout(120_000),
  });
  const header = (name: string) => {
    const value = response.headers.get(name);
    return value === null ? undefined : decodeHeader(value);
  };
  return {
    status: response.status,
    body: await response.json().catch(() => undefined),
    required: header(PAYMENT_REQUIRED_HEADER) as PaymentRequired | undefined,
    settlement: header(PAYMENT_RESPONSE_HEADER) as SettlementResponse | undefined,
  };
}

/** Calls the resource, pays what it asks within `limits` and calls it again. */
export async function payAndGet(
  url: string,
  limits: Limits,
  options: SignOptions,
  print: (line: string) => void,
): Promise<Answer> {
  const unpaid = await get(url);
  if (unpaid.status !== 402) return unpaid;
  const requirements = chooseRequirements(unpaid.required, limits);
  print(`402: ${requirements.amount} units of ${requirements.asset} to ${requirements.payTo}`);
  const transaction = await signTransfer(requirements, options);
  const payload = paymentPayload(requirements, transaction, unpaid.required?.resource);
  return get(url, encodeHeader(payload));
}
