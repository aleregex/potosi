/**
 * What the sponsor does with a request, whatever carried it: the standalone
 * service (server.ts) and the web app's route (in-app.ts) both answer with this.
 */
import type { Chain } from "./chain.ts";
import { originKey, paidKey, type Meter } from "./limits.ts";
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
  /** The caller's network address, for the limits of one sender. */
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

      // What is refused before anything is sent counts only against its sender's address, in a
      // bucket of its own: on reading, because its account is not a passkey account, or by the
      // network's simulation, which is what looks at the signature. Anybody can send the site's
      // origin and name anybody's account, so counting these against either would let junk shut
      // visitors out. The trade-off: junk is not limited by origin, so from many addresses it
      // costs the server more reading, a lookup and a simulation each (never a fee). Callers
      // behind one address share its bucket, and one that fills it is refused for a minute. With
      // no address to tell callers apart, this bucket refuses nobody.
      const rejected = address ? `rejected ${address}` : undefined;
      if (rejected) meter.check(rejected);
      let asked: Request;
      try {
        asked = checkRequest(await readBody(body));
      } catch (error) {
        if (rejected) meter.request(rejected);
        throw error;
      }
      // What is paid for is counted for its origin, which every visitor shares, and for the address
      // it came from, which may have only a part of the origin's minute and of the sponsor's day:
      // passkey accounts cost nothing to make, so one sender with many of them would otherwise
      // take all of both. Callers behind one address share that part. With no address to tell
      // callers apart nobody has a part of their own, and only the shared limits hold.
      const mine = address ? [paidKey(address)] : [];
      // Lookups and simulations are calls to the network: limited by address, and not made for an
      // origin or a sender that has had its minute.
      meter.check(originKey(origin), ...mine);
      meter.request(`address ${address ?? "unknown"}`);
      if (asked.kind === "call" && (await chain.wasmHashOf(asked.account)) !== ACCOUNT_WASM) {
        if (rejected) meter.request(rejected);
        throw new Refusal(422, "Only passkey accounts are sponsored.");
      }
      let release: (() => void) | undefined;
      /** Only what is about to be sent counts against the origin, its sender's minute and the calls of the day. */
      const passed = () => {
        const undo = meter.reserve(asked.account, address || undefined);
        try {
          meter.request(originKey(origin), ...mine);
        } catch (error) {
          undo();
          throw error;
        }
        release = undo;
      };
      const sent = await chain.send(asked.func, asked.auth, asked.account, passed).catch((error: unknown) => {
        if (release) release();
        else if (rejected && error instanceof Refusal && error.status === 422) meter.request(rejected);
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
