/**
 * Publishes the next official value to the price contract on Stellar testnet,
 * then refreshes the three test oracles around it.
 *
 * Usage: node scripts/report-nav.ts [--once | --every <minutes>] [--weekend]
 *
 *   --once             one round (default)
 *   --every <minutes>  one round now, then one every <minutes> until stopped
 *   --weekend          simulates the issuer not publishing: no report_nav; the
 *                      oracles are refreshed with the last official value
 *
 * The values are simulated by this script. Testnet only. Contract IDs come from
 * deployments/testnet.json (scripts/deploy-price.sh). Signing is done by the
 * `stellar` CLI with its own identities; no secret passes through this script.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

const NETWORK = "testnet";
const HORIZON = "https://horizon-testnet.stellar.org";
const ADMIN = "potosi-issuer";
const REPORTER = "potosi-reporter";

/** Simulated real yield per day per unit of value, 7 decimals: 0.0001150. */
const REAL_RATE_PER_DAY = 1_150n;
const RATE_SCALE = 10_000_000n;
const DAY = 86_400n;
const BPS = 10_000n;
/** The price contract drops an oracle reading older than this. */
const ORACLE_MAX_AGE_MINUTES = 120;
const CALL_TIMEOUT_MS = 180_000;

interface Deployment {
  network: string;
  price: { contractId: string };
  testOracles: {
    standsFor: string;
    contractId: string;
    decimals: number;
    spreadBps: number;
  }[];
}

interface NavPoint {
  nav: bigint;
  timestamp: bigint;
}

function readDeployment(): Deployment {
  const file = new URL("../deployments/testnet.json", import.meta.url);
  const deployment = JSON.parse(readFileSync(file, "utf8")) as Deployment;
  if (deployment.network !== NETWORK) {
    throw new Error(`deployments/testnet.json is for "${deployment.network}", not testnet`);
  }
  return deployment;
}

/** Calls a contract function with the `stellar` CLI. */
function invoke(contractId: string, source: string, call: string[], send: "default" | "no") {
  const env = { ...process.env };
  // Testnet only. Drop any environment override that could point elsewhere.
  for (const name of Object.keys(env)) {
    if (name.startsWith("STELLAR_")) delete env[name];
  }
  const args = ["contract", "invoke", "--id", contractId, "--source-account", source];
  args.push("--network", NETWORK, "--send", send, "--", ...call);
  const result = spawnSync("stellar", args, { env, encoding: "utf8", timeout: CALL_TIMEOUT_MS });
  if (result.error || result.status !== 0) {
    const reason = result.error?.message ?? result.stderr.trim();
    throw new Error(`${call[0]} on ${contractId} failed: ${reason}`);
  }
  return { stdout: result.stdout.trim(), stderr: result.stderr };
}

/** Sends a transaction and returns its hash. */
function send(contractId: string, source: string, call: string[]): string {
  const { stderr } = invoke(contractId, source, call, "default");
  const hash = stderr.match(/Signing transaction: ([0-9a-f]{64})/)?.[1];
  if (!hash) throw new Error(`${call[0]} returned no transaction hash:\n${stderr.trim()}`);
  return hash;
}

function view(contractId: string, name: string): unknown {
  return JSON.parse(invoke(contractId, ADMIN, [name], "no").stdout);
}

/** Close time of the latest ledger. The contract rejects a time in the future. */
async function ledgerTime(): Promise<bigint> {
  const response = await fetch(`${HORIZON}/ledgers?order=desc&limit=1`, {
    signal: AbortSignal.timeout(30_000),
  }).catch((error: Error) => {
    throw new Error(`testnet Horizon did not answer: ${error.message}`);
  });
  if (!response.ok) throw new Error(`testnet Horizon answered ${response.status}`);
  const body = (await response.json()) as { _embedded: { records: { closed_at: string }[] } };
  return BigInt(Math.floor(Date.parse(body._embedded.records[0].closed_at) / 1000));
}

function lastReport(deployment: Deployment): NavPoint {
  const raw = view(deployment.price.contractId, "last_report") as {
    nav: string | number;
    timestamp: string | number;
  };
  return { nav: BigInt(raw.nav), timestamp: BigInt(raw.timestamp) };
}

/** Last value plus the simulated yield, rounded down, within the allowed jump. */
function nextNav(deployment: Deployment, last: NavPoint, now: bigint): bigint {
  const params = view(deployment.price.contractId, "params") as { max_nav_jump_bps: number };
  const growth = (last.nav * REAL_RATE_PER_DAY * (now - last.timestamp)) / (RATE_SCALE * DAY);
  const cap = (last.nav * BigInt(params.max_nav_jump_bps)) / BPS;
  return last.nav + (growth < cap ? growth : cap);
}

function refreshOracles(deployment: Deployment, nav: bigint, timestamp: bigint): void {
  for (const oracle of deployment.testOracles) {
    // `nav` has 7 decimals; every stand-in has 7 or more.
    const scaled = nav * 10n ** BigInt(oracle.decimals - 7);
    const price = (scaled * (BPS + BigInt(oracle.spreadBps))) / BPS;
    const call = ["set_price", "--price", `${price}`, "--timestamp", `${timestamp}`];
    const hash = send(oracle.contractId, ADMIN, call);
    console.log(`set_price (${oracle.standsFor} stand-in) ${price} tx ${hash}`);
  }
}

async function round(weekend: boolean): Promise<void> {
  const deployment = readDeployment();
  const last = lastReport(deployment);
  const now = await ledgerTime();

  if (weekend) {
    console.log(`Weekend: no official value published. The last one stays at ${last.nav}.`);
    refreshOracles(deployment, last.nav, now);
    return;
  }

  if (now <= last.timestamp) throw new Error("no time has passed since the last report");
  const nav = nextNav(deployment, last, now);
  const call = ["report_nav", "--nav", `${nav}`, "--timestamp", `${now}`];
  const hash = send(deployment.price.contractId, REPORTER, call);
  console.log(`report_nav ${nav} at ${now} (was ${last.nav}) tx ${hash}`);
  refreshOracles(deployment, nav, now);
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      once: { type: "boolean" },
      every: { type: "string" },
      weekend: { type: "boolean" },
    },
  });
  if (values.once && values.every !== undefined) {
    throw new Error("use either --once or --every, not both");
  }
  const weekend = values.weekend ?? false;

  if (values.every === undefined) {
    await round(weekend);
    return;
  }

  const minutes = Number(values.every);
  if (!(minutes > 0 && minutes < ORACLE_MAX_AGE_MINUTES)) {
    throw new Error(
      `--every needs a number of minutes above 0 and below ${ORACLE_MAX_AGE_MINUTES}, ` +
        "or the oracle readings go stale",
    );
  }
  for (;;) {
    await round(weekend);
    await new Promise((resolve) => setTimeout(resolve, minutes * 60_000));
  }
}

main().catch((error: unknown) => {
  console.error(`report-nav: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
