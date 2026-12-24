/**
 * The x402 v2 messages this service speaks, and the pure work on them. Names
 * and fields are those of the specification; see docs/x402.md for the sources.
 */

export const X402_VERSION = 2;
export const SCHEME = "exact";
/** The only network served. CAIP-2, as in scheme_exact_stellar.md. */
export const NETWORK = "stellar:testnet";
export const MAX_TIMEOUT_SECONDS = 60;
/** 0.01 PTSI, with 7 decimals. */
export const PRICE_PER_CALL = 100_000n;

/** HTTP headers of the x402 v2 transport (specs/transports-v2/http.md). */
export const PAYMENT_REQUIRED_HEADER = "PAYMENT-REQUIRED";
export const PAYMENT_SIGNATURE_HEADER = "PAYMENT-SIGNATURE";
export const PAYMENT_RESPONSE_HEADER = "PAYMENT-RESPONSE";

export interface PaymentRequirements {
  scheme: string;
  network: string;
  /** Atomic units, as a decimal string. */
  amount: string;
  asset: string;
  payTo: string;
  maxTimeoutSeconds: number;
  extra: { areFeesSponsored: boolean };
}

export interface ResourceInfo {
  url: string;
  description?: string;
  mimeType?: string;
  serviceName?: string;
}

export interface PaymentRequired {
  x402Version: number;
  error?: string;
  resource: ResourceInfo;
  accepts: PaymentRequirements[];
}

export interface PaymentPayload {
  x402Version: number;
  resource?: ResourceInfo;
  accepted: PaymentRequirements;
  payload: { transaction: string };
}

export interface VerifyResponse {
  isValid: boolean;
  invalidReason?: string;
  invalidMessage?: string;
  payer?: string;
}

export interface SettlementResponse {
  success: boolean;
  errorReason?: string;
  errorMessage?: string;
  payer?: string;
  /** Empty when nothing was broadcast. */
  transaction: string;
  network: string;
}

export function buildRequirements(asset: string, payTo: string): PaymentRequirements {
  return {
    scheme: SCHEME,
    network: NETWORK,
    amount: PRICE_PER_CALL.toString(),
    asset,
    payTo,
    maxTimeoutSeconds: MAX_TIMEOUT_SECONDS,
    extra: { areFeesSponsored: true },
  };
}

export function buildPaymentRequired(
  resource: ResourceInfo,
  requirements: PaymentRequirements,
  error: string,
): PaymentRequired {
  return { x402Version: X402_VERSION, error, resource, accepts: [requirements] };
}

export const encodeHeader = (value: unknown): string =>
  Buffer.from(JSON.stringify(value), "utf8").toString("base64");

/** The JSON in a base64 header, or `undefined` when it is not that. */
export function decodeHeader(header: string): unknown {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(header)) return undefined;
  try {
    return JSON.parse(Buffer.from(header, "base64").toString("utf8"));
  } catch {
    return undefined;
  }
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A `PaymentPayload` of this scheme, or the specification's code for what is wrong with it. */
export function parsePaymentPayload(
  value: unknown,
): { payload: PaymentPayload } | { reason: string } {
  if (!isRecord(value)) return { reason: "invalid_payload" };
  if (value.x402Version !== X402_VERSION) return { reason: "invalid_x402_version" };
  const { accepted, payload } = value;
  if (!isRecord(accepted) || !isRecord(payload)) return { reason: "invalid_payload" };
  if (typeof accepted.scheme !== "string" || typeof accepted.network !== "string") {
    return { reason: "invalid_payload" };
  }
  if (typeof payload.transaction !== "string" || payload.transaction === "") {
    return { reason: "invalid_exact_stellar_payload_malformed" };
  }
  return { payload: value as unknown as PaymentPayload };
}

/** Whether `value` states exactly the terms of `offered`. */
export function sameTerms(value: unknown, offered: PaymentRequirements): boolean {
  if (!isRecord(value) || !isRecord(value.extra)) return false;
  return (
    value.scheme === offered.scheme &&
    value.network === offered.network &&
    value.amount === offered.amount &&
    value.asset === offered.asset &&
    value.payTo === offered.payTo &&
    value.maxTimeoutSeconds === offered.maxTimeoutSeconds &&
    value.extra.areFeesSponsored === offered.extra.areFeesSponsored
  );
}

/** Codes that mean the request itself is malformed: HTTP 400. Any other refusal is 402. */
export const MALFORMED = new Set([
  "invalid_payload",
  "invalid_x402_version",
  "invalid_exact_stellar_payload_malformed",
]);
