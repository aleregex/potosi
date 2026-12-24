/**
 * The HTTP side: `GET /price` for the price of 0.01 PTSI, and the facilitator's
 * `/verify`, `/settle` and `/supported`.
 *
 * A paid call follows the scheme's `authorization` flow: verify, do the work,
 * settle, answer. So a call that cannot be served is not charged.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  MALFORMED,
  NETWORK,
  PAYMENT_REQUIRED_HEADER,
  PAYMENT_RESPONSE_HEADER,
  PAYMENT_SIGNATURE_HEADER,
  buildPaymentRequired,
  decodeHeader,
  encodeHeader,
  isRecord,
  type PaymentRequirements,
  type ResourceInfo,
  type SettlementResponse,
  type VerifyResponse,
} from "./protocol.ts";

const MAX_BODY_BYTES = 64 * 1024;

export interface Service {
  requirements: PaymentRequirements;
  resource: ResourceInfo;
  facilitator: {
    supported(): unknown;
    verify(payload: unknown, requirements: unknown): Promise<VerifyResponse>;
    settle(payload: unknown, requirements: unknown): Promise<SettlementResponse>;
  };
  data(): Promise<unknown>;
}

function reply(response: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...headers });
  response.end(`${JSON.stringify(body)}\n`);
}

/** A refusal: the reason, the terms to try again with and, after a payment, how it ended. */
function refuse(
  service: Service,
  response: ServerResponse,
  reason: string,
  settlement?: SettlementResponse,
  message?: string,
) {
  const required = buildPaymentRequired(service.resource, service.requirements, reason);
  const headers: Record<string, string> = { [PAYMENT_REQUIRED_HEADER]: encodeHeader(required) };
  if (settlement) headers[PAYMENT_RESPONSE_HEADER] = encodeHeader(settlement);
  reply(response, MALFORMED.has(reason) ? 400 : 402, { error: reason, message }, headers);
}

async function price(service: Service, request: IncomingMessage, response: ServerResponse) {
  const header = request.headers[PAYMENT_SIGNATURE_HEADER.toLowerCase()];
  if (header === undefined) {
    return refuse(service, response, `${PAYMENT_SIGNATURE_HEADER} header is required`);
  }
  const payload = typeof header === "string" ? decodeHeader(header) : undefined;
  const failure = (reason: string, payer?: string, transaction = ""): SettlementResponse => ({
    success: false,
    errorReason: reason,
    payer,
    transaction,
    network: NETWORK,
  });
  if (payload === undefined) {
    return refuse(service, response, "invalid_payload", failure("invalid_payload"), "not base64 JSON");
  }

  const verdict = await service.facilitator.verify(payload, service.requirements);
  if (!verdict.isValid) {
    const reason = verdict.invalidReason ?? "unexpected_verify_error";
    return refuse(service, response, reason, failure(reason, verdict.payer), verdict.invalidMessage);
  }

  let data: unknown;
  try {
    data = await service.data();
  } catch (error) {
    console.error("price:", error instanceof Error ? error.message : error);
    return reply(response, 503, { error: "price_unavailable", message: "You were not charged." });
  }

  const settlement = await service.facilitator.settle(payload, service.requirements);
  if (!settlement.success) {
    const reason = settlement.errorReason ?? "unexpected_settle_error";
    return refuse(service, response, reason, settlement, settlement.errorMessage);
  }
  reply(response, 200, data, { [PAYMENT_RESPONSE_HEADER]: encodeHeader(settlement) });
}

async function body(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) return undefined;
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return undefined;
  }
}

export function createHandler(service: Service) {
  async function route(request: IncomingMessage, response: ServerResponse) {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    if (request.method === "GET" && path === "/price") return price(service, request, response);
    if (request.method === "GET" && path === "/supported") {
      return reply(response, 200, service.facilitator.supported());
    }
    if (request.method === "POST" && (path === "/verify" || path === "/settle")) {
      const sent = await body(request);
      if (!isRecord(sent)) return reply(response, 400, { error: "invalid_payload" });
      const call = path === "/verify" ? "verify" : "settle";
      return reply(response, 200, await service.facilitator[call](sent.paymentPayload, sent.paymentRequirements));
    }
    reply(response, 404, { error: "not_found" });
  }
  return (request: IncomingMessage, response: ServerResponse) => {
    route(request, response).catch((error: unknown) => {
      console.error(error);
      if (!response.headersSent) reply(response, 500, { error: "server_error" });
    });
  };
}
