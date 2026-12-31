/**
 * What the sponsor does with a request, whatever carried it: the standalone
 * service (server.ts) and the web app's route (in-app.ts) both answer with this.
 */
import type { Chain } from "./chain.ts";
import type { Meter } from "./limits.ts";
import { webOrigin } from "./origin.ts";
import { Refusal } from "./refusal.ts";
import { ACCOUNT_WASM, checkRequest, type Request } from "./rules.ts";

const MAX_BODY_BYTES = 48_000;

export interface Incoming {
  method: string | undefined;
  /** `/` or `/health`, however the carrier names them. */
  path: string | undefined;
  origin: string | undefined;
  /** The host the request was addressed to, where pages of it are let in. */
  host?: string;
  /** The caller's network address, for the per-minute limit. */
  address: string | undefined;
  /** Read only once the caller is let in. */
  body: AsyncIterable<Uint8Array> | null;
}

export interface Reply {
  status: number;
  /** null for an answer without one. */
  body: unknown;
  headers: Record<string, string>;
}

export interface HandlerOptions {
  /** Whether a web page of this origin may ask. */
  allows: (origin: string, host: string | undefined) => boolean;
  chain: Chain;
  meter: Meter;
  log?: (line: string) => void;
}

async function readBody(body: AsyncIterable<Uint8Array> | null): Promise<unknown> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of body ?? []) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new Refusal(413, "The request is too large.");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Refusal(400, "The request is not readable.");
  }
}

export function sponsorHandler({ allows, chain, meter, log = () => {} }: HandlerOptions): (incoming: Incoming) => Promise<Reply> {
  return async ({ method, path, origin: sent, host, address, body }) => {
    // Checked, counted and echoed in this one form.
    const origin = sent === undefined ? undefined : webOrigin(sent);
    const allowed = origin !== undefined && allows(origin, host);
    const reply = (status: number, answer: unknown): Reply => ({
      status,
      body: answer,
      headers: { "content-type": "application/json", ...(allowed ? { "access-control-allow-origin": origin, vary: "Origin" } : {}) },
    });

    try {
      if (method === "GET" && path === "/health") return reply(200, { status: "ok", network: "testnet" });
      if (!allowed) throw new Refusal(403, "This origin is not allowed to use the sponsor.");
      if (method === "OPTIONS") {
        return {
          status: 204,
          body: null,
          headers: {
            "access-control-allow-origin": origin,
            "access-control-allow-methods": "GET, POST",
            // The two extra names are what Smart Account Kit sends.
            "access-control-allow-headers": "content-type, x-client-name, x-client-version",
            "access-control-max-age": "600",
            vary: "Origin",
          },
        };
      }
      if (method !== "POST" || path !== "/") throw new Refusal(404, "Nothing here.");

      // A request refused on reading, or because its account is not a passkey account, counts
      // only against its sender's address, in a bucket of its own: anybody can send the site's
      // origin, so counting these against it would let junk shut every visitor out. The
      // trade-off: such junk is not limited by origin, so from many addresses it costs the
      // server more reading and one lookup each (never a fee). Callers behind one address share
      // its bucket, and one that fills it is refused for a minute. With no address to tell
      // callers apart, this bucket refuses nobody.
      const rejected = address ? `rejected ${address}` : undefined;
      if (rejected) meter.check(rejected);
      let asked: Request;
      try {
        asked = checkRequest(await readBody(body));
      } catch (error) {
        if (rejected) meter.request(rejected);
        throw error;
      }
      // Looking an account up is a call to the network: limited by address, and not made for an
      // origin that has had its minute. Only what passes counts against the origin.
      meter.check(`origin ${origin}`);
      meter.request(`address ${address ?? "unknown"}`);
      if (asked.kind === "call" && (await chain.wasmHashOf(asked.account)) !== ACCOUNT_WASM) {
        if (rejected) meter.request(rejected);
        throw new Refusal(422, "Only passkey accounts are sponsored.");
      }
      meter.request(`origin ${origin}`);
      const release = meter.reserve(asked.account);
      const sent = await chain.send(asked.func, asked.auth, asked.account).catch((error: unknown) => {
        release();
        throw error;
      });
      log(`sent ${asked.label} for ${asked.account}: ${sent.hash}`);
      return reply(200, { success: true, ...sent });
    } catch (error) {
      if (error instanceof Refusal) {
        log(`refused (${error.status}): ${error.message}`);
        return reply(error.status, { success: false, error: error.message, contractError: error.contractError });
      }
      log(`failed: ${error instanceof Error ? error.message : "unknown error"}`);
      return reply(502, { success: false, error: "The sponsor could not reach testnet. Try again in a moment." });
    }
  };
}
