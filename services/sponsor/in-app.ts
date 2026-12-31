/**
 * The same sponsor inside the web app, behind app/api/sponsor, so that a hosted
 * site needs no second host. Server only: it reads the secret key.
 *
 * The limits are counted in memory. On serverless hosting every instance has its
 * own count and loses it when it is recycled, so the daily caps and the
 * per-minute limit hold per instance, not for the site. What does not depend on
 * memory, and so always holds: the fee cap of each transaction, the account
 * Wasm a sponsored account has to run, and the list of calls paid for.
 */
import { testnetChain } from "./chain.ts";
import { readConfig } from "./config.ts";
import { sponsorHandler, type Incoming, type Reply } from "./handler.ts";
import { Meter } from "./limits.ts";

const NOT_SET_UP = "The fee sponsor is not set up on this site.";

type Handle = (incoming: Incoming) => Promise<Reply>;

const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);

/** Kept for the life of the instance: the counts and the sequence number live in it. */
let sponsor: Handle | null = null;

/** null when this deployment has no sponsor. */
function load(): Handle | null {
  if (process.env.NEXT_PUBLIC_POTOSI_MODE !== "testnet" || !process.env.POTOSI_SPONSOR_SECRET) return null;
  if (sponsor !== null) return sponsor;
  try {
    const config = readConfig(process.env);
    // Unlike the service, no localhost by default: only origins somebody listed.
    const listed = process.env.POTOSI_SPONSOR_ORIGINS ? config.origins : [];
    sponsor = sponsorHandler({
      allows: (origin, host) => listed.includes(origin) || (host !== undefined && hostOf(origin) === host),
      chain: testnetChain(config.rpcUrl, config.keypair, config.maxFee),
      meter: new Meter(config.limits),
      log,
    });
    return sponsor;
  } catch (error) {
    // readConfig's messages name the variable and never repeat its value.
    log(`the sponsor is off: ${error instanceof Error ? error.message : "unknown error"}`);
    return null;
  }
}

function hostOf(origin: string): string | undefined {
  try {
    return new URL(origin).host;
  } catch {
    return undefined;
  }
}

/** Answers a request of the route with what the service would have answered. */
export async function answerInApp(request: Request, path: "/" | "/health"): Promise<Response> {
  // Read before anything else: it also keeps Next.js from answering at build time.
  const host = request.headers.get("host") ?? undefined;
  const handle = load();
  if (handle === null) {
    return Response.json(
      path === "/health" ? { status: "unavailable", error: NOT_SET_UP } : { success: false, error: NOT_SET_UP },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
  const { status, body, headers } = await handle({
    method: request.method,
    path,
    origin: request.headers.get("origin") ?? undefined,
    host,
    // Set by the host's proxy. Without one, every caller shares a count, and nobody has a part of the minute or of the day of their own.
    address: request.headers.get("x-forwarded-for")?.split(",")[0].trim(),
    // Node reads a web stream this way; the DOM types do not say so.
    body: request.body as AsyncIterable<Uint8Array> | null,
  });
  return new Response(body === null ? null : JSON.stringify(body), { status, headers: { ...headers, "cache-control": "no-store" } });
}
