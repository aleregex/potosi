/**
 * Copies the real bond's newest official value from Stellar mainnet to the
 * price contract on testnet, then refreshes the three test oracles around the
 * official value testnet holds.
 *
 * Usage: node scripts/report-nav.ts [--once | --every <minutes>] [--weekend | --simulated]
 *        node scripts/report-nav.ts --check
 *
 *   --once             one round (default)
 *   --every <minutes>  one round now, then one every <minutes> until stopped
 *   --weekend          simulates the issuer not publishing: no report_nav; the
 *                      oracles are refreshed with the last official value
 *   --simulated        reports an INVENTED value instead: the last one plus a
 *                      made-up yield, dated now. For demos without mainnet
 *   --check            sends nothing; exits 0 only if testnet's official value
 *                      is one that the real feed stored
 *
 * The real value is USTRY's, read with one simulated call: no key and nothing
 * sent on mainnet (scripts/lib/accrual-source.ts). It is reported with its own
 * time, and only if it is newer than testnet's and passes the contract's rules
 * (scripts/lib/report-nav.ts). Transactions go to testnet only. Contract IDs
 * come from deployments/testnet.json (scripts/deploy-price.sh). Signing is done
 * by the `stellar` CLI with its own identities; no secret passes through this
 * script.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import "./lib/keeper-resolve.ts";
import type { NavPoint, Reading, ReportRules } from "./lib/report-nav.ts";

// After the hook above, which lets lib/potosi load.
const { decide, describe, dollars, failureOf, highestAllowed, isReal, tooSoon } = await import("./lib/report-nav.ts");
const { latestValue, liveValues } = await import("./lib/accrual-source.ts");
const { readHistory } = await import("./lib/accrual-main.ts");

const NETWORK = "testnet";
const HORIZON = "https://horizon-testnet.stellar.org";
const ADMIN = "potosi-issuer";
const REPORTER = "potosi-reporter";

/** --simulated only: made-up yield per day per unit of value, 7 decimals: 0.0001150. */
const SIMULATED_RATE_PER_DAY = 1_150n;
const RATE_SCALE = 10_000_000n;
const DAY = 86_400n;
const BPS = 10_000n;
/** The price contract drops an oracle reading older than this. */
const ORACLE_MAX_AGE_MINUTES = 120;
const CALL_TIMEOUT_MS = 180_000;

interface Deployment {
  network: string;
  accounts: { admin: string };
  price: { contractId: string };
  testOracles: {
    standsFor: string;
    contractId: string;
    decimals: number;
    spreadBps: number;
  }[];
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

/** Reads the price contract. Simulated from a public key, so it needs no identity. */
function view(deployment: Deployment, name: string): unknown {
  return JSON.parse(invoke(deployment.price.contractId, deployment.accounts.admin, [name], "no").stdout);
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
  const raw = view(deployment, "last_report") as {
    nav: string | number;
    timestamp: string | number;
  };
  return { nav: BigInt(raw.nav), timestamp: BigInt(raw.timestamp) };
}

/** The first price contract has no least time between reports and only looks at the last value. */
function reportRules(deployment: Deployment, last: NavPoint): ReportRules {
  const params = view(deployment, "params") as { max_nav_jump_bps: number; min_report_gap_secs?: string | number };
  const maxJumpBps = params.max_nav_jump_bps;
  if (params.min_report_gap_secs === undefined) {
    return { maxJumpBps, minGapSecs: 0, recent: [{ nav: last.nav, since: Number(last.timestamp) }] };
  }
  const recent = view(deployment, "recent_values") as { nav: string | number; since: string | number }[];
  return {
    maxJumpBps,
    minGapSecs: Number(params.min_report_gap_secs),
    recent: recent.map(({ nav, since }) => ({ nav: BigInt(nav), since: Number(since) })),
  };
}

/** The newest official value on mainnet. An unreadable one is an answer, not a crash. */
async function readMainnet(): Promise<Reading> {
  try {
    return await latestValue();
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

function reportNav(deployment: Deployment, { nav, timestamp }: NavPoint): string {
  const call = ["report_nav", "--nav", `${nav}`, "--timestamp", `${timestamp}`];
  return send(deployment.price.contractId, REPORTER, call);
}

/** Last value plus the made-up yield, rounded down, within what the contract allows. */
function simulatedNav(rules: ReportRules, last: NavPoint, now: bigint): bigint {
  const growth = (last.nav * SIMULATED_RATE_PER_DAY * (now - last.timestamp)) / (RATE_SCALE * DAY);
  const highest = highestAllowed(now, rules);
  return last.nav + growth < highest ? last.nav + growth : highest;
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

type Mode = "mirror" | "weekend" | "simulated";

async function round(mode: Mode): Promise<void> {
  const deployment = readDeployment();
  const last = lastReport(deployment);

  if (mode === "weekend") {
    console.log(`Weekend: no official value published. The last one stays at ${last.nav}.`);
    refreshOracles(deployment, last.nav, await ledgerTime());
    return;
  }

  if (mode === "simulated") {
    const now = await ledgerTime();
    if (now <= last.timestamp) throw new Error("no time has passed since the last report");
    const rules = reportRules(deployment, last);
    if (tooSoon(now, last, now, rules)) {
      console.log(`Too soon after the last report: nothing reported. The value stays at ${last.nav}.`);
      refreshOracles(deployment, last.nav, now);
      return;
    }
    const nav = simulatedNav(rules, last, now);
    const hash = reportNav(deployment, { nav, timestamp: now });
    console.log(`SIMULATED value, not the real bond's: report_nav ${nav} at ${now} (was ${last.nav}) tx ${hash}`);
    refreshOracles(deployment, nav, now);
    return;
  }

  const real = await readMainnet();
  const now = await ledgerTime();
  const decision = decide(real, last, now, reportRules(deployment, last));
  const hash = decision.kind === "report" ? reportNav(deployment, decision.point) : undefined;
  console.log(describe(real, decision, last, now, hash));
  refreshOracles(deployment, decision.kind === "report" ? decision.point.nav : last.nav, now);
  const failure = failureOf(decision, last, now);
  if (failure) throw new Error(failure);
}

/** Compares testnet's official value with every value the real feed is known to have stored. */
async function check(): Promise<void> {
  const last = lastReport(readDeployment());
  const shown = `${dollars(last.nav, 7)} of ${new Date(Number(last.timestamp) * 1000).toISOString()}`;
  const file = new URL("../docs/evidence/accrual-history.json", import.meta.url);
  if (isReal(last, readHistory(readFileSync(file, "utf8")).points)) {
    console.log(`testnet's official value ${shown} is in the committed history of USTRY`);
  } else if (isReal(last, (await liveValues()).values)) {
    console.log(`testnet's official value ${shown} is one the USTRY feed on mainnet holds now`);
  } else {
    throw new Error(`testnet's official value ${shown} is not one the USTRY feed stored`);
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      once: { type: "boolean" },
      every: { type: "string" },
      weekend: { type: "boolean" },
      simulated: { type: "boolean" },
      check: { type: "boolean" },
    },
  });
  if (values.once && values.every !== undefined) {
    throw new Error("use either --once or --every, not both");
  }
  if (values.weekend && values.simulated) {
    throw new Error("use either --weekend or --simulated, not both");
  }
  if (values.check) {
    if (Object.keys(values).length > 1) throw new Error("use --check alone");
    await check();
    return;
  }
  const mode = values.weekend ? "weekend" : values.simulated ? "simulated" : "mirror";

  if (values.every === undefined) {
    await round(mode);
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
    await round(mode);
    await new Promise((resolve) => setTimeout(resolve, minutes * 60_000));
  }
}

main().catch((error: unknown) => {
  console.error(`report-nav: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
