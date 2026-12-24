/** The sponsor's HTTP face. `POST /` takes `{ func, auth }`, `GET /health` says it is there. */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Chain } from "./chain.ts";
import type { Config } from "./config.ts";
import { Meter } from "./limits.ts";
import { Refusal } from "./refusal.ts";
import { ACCOUNT_WASM, checkRequest } from "./rules.ts";

const MAX_BODY_BYTES = 48_000;

export interface SponsorOptions {
  config: Pick<Config, "origins" | "limits">;
  chain: Chain;
  meter?: Meter;
  log?: (line: string) => void;
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new Refusal(413, "The request is too large.");
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Refusal(400, "The request is not readable.");
  }
}

export function sponsorServer({ config, chain, meter = new Meter(config.limits), log = () => {} }: SponsorOptions): Server {
  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const origin = request.headers.origin;
    const allowed = origin !== undefined && config.origins.includes(origin);
    const reply = (status: number, body: unknown) => {
      response.writeHead(status, {
        "content-type": "application/json",
        ...(allowed ? { "access-control-allow-origin": origin, vary: "Origin" } : {}),
      });
      response.end(JSON.stringify(body));
    };

    try {
      if (request.method === "GET" && request.url === "/health") return reply(200, { status: "ok", network: "testnet" });
      if (!allowed) throw new Refusal(403, "This origin is not allowed to use the sponsor.");
      if (request.method === "OPTIONS") {
        response.writeHead(204, {
          "access-control-allow-origin": origin,
          "access-control-allow-methods": "GET, POST",
          // The two extra names are what Smart Account Kit sends.
          "access-control-allow-headers": "content-type, x-client-name, x-client-version",
          "access-control-max-age": "600",
          vary: "Origin",
        });
        return void response.end();
      }
      if (request.method !== "POST" || request.url !== "/") throw new Refusal(404, "Nothing here.");

      meter.request(`origin ${origin}`, `address ${request.socket.remoteAddress ?? "unknown"}`);
      const asked = checkRequest(await readBody(request));
      if (asked.kind === "call" && (await chain.wasmHashOf(asked.account)) !== ACCOUNT_WASM) {
        throw new Refusal(422, "Only passkey accounts are sponsored.");
      }
      const release = meter.reserve(asked.account);
      const sent = await chain.send(asked.func, asked.auth).catch((error: unknown) => {
        release();
        throw error;
      });
      log(`sent ${asked.label} for ${asked.account}: ${sent.hash}`);
      reply(200, { success: true, ...sent });
    } catch (error) {
      if (error instanceof Refusal) {
        log(`refused (${error.status}): ${error.message}`);
        return reply(error.status, { success: false, error: error.message, contractError: error.contractError });
      }
      log(`failed: ${error instanceof Error ? error.message : "unknown error"}`);
      reply(502, { success: false, error: "The sponsor could not reach testnet. Try again in a moment." });
    }
  }

  const server = createServer((request, response) => void handle(request, response));
  server.requestTimeout = 30_000;
  return server;
}
