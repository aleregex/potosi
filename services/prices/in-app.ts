/**
 * The price refresh behind app/api/prices. When a visitor arrives and the
 * readings of the stand-in sources are old, it does one round of
 * scripts/report-nav.ts. Server only: it reads two secret keys.
 *
 * A request can only ask. It carries nothing: no price, no amount, no address.
 */
import { Keypair } from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json";
import { TESTNET_URLS } from "../../lib/potosi/soroban/deployment.ts";
import { latestValue } from "../../scripts/lib/accrual-source.ts";
import { followOf } from "../../scripts/lib/report-nav.ts";
import { testnetPrices, type Role } from "./chain.ts";
import { priceRefresher, type Outcome } from "./refresh.ts";

const VARIABLES: Record<Role, string> = { sources: "POTOSI_SOURCES_SECRET", reporter: "POTOSI_REPORTER_SECRET" };

const STATUS: Record<Outcome | "unavailable" | "refused" | "forbidden", number> = {
  fresh: 200,
  updated: 200,
  limited: 429,
  failed: 502,
  unavailable: 503,
  refused: 400,
  forbidden: 403,
};

const log = (line: string) => console.log(`${new Date().toISOString()} prices: ${line}`);

/** Kept for the life of the server: the limits are counted in it. */
let refresh: (() => Promise<Outcome>) | null = null;

/** The message names the variable and never its value, which the library's own error could repeat. */
function keyOf(role: Role): Keypair {
  let key: Keypair;
  try {
    key = Keypair.fromSecret(process.env[VARIABLES[role]]!);
  } catch {
    throw new Error(`${VARIABLES[role]} is not a Stellar secret key`);
  }
  if (key.publicKey() === deployment.accounts.admin) {
    throw new Error(`${VARIABLES[role]} is the key that administers the contracts, which does not belong on a web server`);
  }
  return key;
}

/** null when this deployment does not refresh prices. */
function load(): typeof refresh {
  const names = Object.values(VARIABLES);
  if (process.env.NEXT_PUBLIC_POTOSI_MODE !== "testnet" || names.some((name) => !process.env[name])) return null;
  if (refresh !== null) return refresh;
  try {
    const keys = { sources: keyOf("sources"), reporter: keyOf("reporter") };
    const sources = deployment.testOracles;
    const contracts = { price: deployment.price.contractId, sources: sources.map(({ contractId }) => contractId) };
    refresh = priceRefresher({ chain: testnetPrices(TESTNET_URLS.rpc, contracts, keys), sources, follow: followOf(deployment), readMainnet: latestValue, log });
    return refresh;
  } catch (error) {
    log(`the refresh is off: ${error instanceof Error ? error.message : "unknown error"}`);
    return null;
  }
}

/** Whether a page of this same host asks. */
function ownPage(request: Request): boolean {
  try {
    return new URL(request.headers.get("origin") ?? "").host === request.headers.get("host");
  } catch {
    return false;
  }
}

/** Whether the request brings anything besides itself: a query or a single byte of body. */
async function bringsInput(request: Request): Promise<boolean> {
  if (request.url.includes("?")) return true;
  const reader = request.body?.getReader();
  if (reader === undefined) return false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return false;
    if (value.length === 0) continue;
    await reader.cancel();
    return true;
  }
}

export async function answerPrices(request: Request): Promise<Response> {
  const reply = (status: keyof typeof STATUS) =>
    Response.json({ status }, { status: STATUS[status], headers: { "cache-control": "no-store" } });
  if (!ownPage(request)) return reply("forbidden");
  if (await bringsInput(request)) return reply("refused");
  const run = load();
  return reply(run === null ? "unavailable" : await run());
}
