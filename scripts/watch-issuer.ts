/**
 * Reads the bond's issuer rules on Stellar testnet and warns when they change.
 *
 * Usage:
 *   node scripts/watch-issuer.ts --source horizon --issuer <G...>
 *   node scripts/watch-issuer.ts --source contract --id <C...> [--watch-address <G... or C...>]
 *
 *   --state <file>     where the last snapshot is kept (default: the OS temp directory)
 *   --every <minutes>  one check now, then one every <minutes> until stopped
 *   --json             one JSON object per check
 *
 * Exit codes: 0 no change that needs action, 2 a change that needs action now,
 * 1 error. See docs/issuer-monitor.md.
 *
 * Read only: it sends no transaction and needs no secret key.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  diffRules,
  exitCodeFor,
  mergeRules,
  parseHorizonFlags,
  parseRules,
  RULE_LABELS,
  RULE_NAMES,
  type Change,
  type Rules,
} from "./lib/issuer-rules.ts";

const NETWORK = "testnet";
const HORIZON = "https://horizon-testnet.stellar.org";
const TIMEOUT_MS = 10_000;
/** The longest delay `setTimeout` accepts is 2^31 - 1 ms. */
const MAX_EVERY_MINUTES = 35_000;

type Target =
  | { source: "horizon"; id: string; watchAddress: null }
  | { source: "contract"; id: string; watchAddress: string | null };

interface Deployment {
  network?: string;
  accounts?: { admin?: string };
  bond?: { contractId?: string };
}

/** deployments/testnet.json, or nothing if there is no such file. */
function readDeployment(): Deployment {
  let text: string;
  try {
    text = readFileSync(new URL("../deployments/testnet.json", import.meta.url), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
  const deployment = JSON.parse(text) as Deployment;
  if (deployment.network !== NETWORK) {
    throw new Error(`deployments/testnet.json is for "${deployment.network}", not testnet`);
  }
  return deployment;
}

async function readHorizon(issuer: string): Promise<Rules> {
  let body: unknown;
  try {
    const response = await fetch(`${HORIZON}/accounts/${issuer}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`it answered ${response.status}`);
    body = await response.json();
  } catch (error) {
    throw new Error(`could not read ${issuer} from testnet Horizon: ${(error as Error).message}`);
  }
  return parseHorizonFlags(body);
}

/** Simulates a view of the contract. `--send no` means nothing is signed or sent. */
function view(contractId: string, sourceAccount: string, call: string[]): boolean {
  const env = { ...process.env };
  // Testnet only. Drop any environment override that could point elsewhere.
  for (const name of Object.keys(env)) {
    if (name.startsWith("STELLAR_")) delete env[name];
  }
  const args = ["contract", "invoke", "--id", contractId, "--source-account", sourceAccount];
  args.push("--network", NETWORK, "--send", "no", "--", ...call);
  const result = spawnSync("stellar", args, {
    env,
    encoding: "utf8",
    timeout: TIMEOUT_MS,
    killSignal: "SIGKILL",
  });
  if (result.error || result.status !== 0) {
    const timedOut = (result.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT";
    const reason = timedOut
      ? `the network did not answer in ${TIMEOUT_MS / 1000} s`
      : (result.error?.message ?? result.stderr.trim());
    throw new Error(`could not read ${call[0]} on ${contractId}: ${reason}`);
  }
  const answer = result.stdout.trim();
  if (answer !== "true" && answer !== "false") {
    throw new Error(`${call[0]} on ${contractId} returned "${answer}", not true or false`);
  }
  return answer === "true";
}

async function readRules(target: Target): Promise<Rules> {
  if (target.source === "horizon") return readHorizon(target.id);
  // The CLI wants a source account even to simulate. A public key is enough.
  const account = readDeployment().accounts?.admin;
  if (!account) {
    throw new Error("deployments/testnet.json has no accounts.admin public key to simulate with");
  }
  const { id, watchAddress } = target;
  return {
    authRequired: view(id, account, ["auth_required"]),
    revocable: null,
    immutable: null,
    clawbackEnabled: null,
    vaultFrozen: watchAddress
      ? view(id, account, ["is_frozen", "--addr", watchAddress])
      : null,
  };
}

/** The last snapshot, or null on the first run. */
function loadState(file: string, target: Target): Rules | null {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  try {
    const state = JSON.parse(text) as { target?: Partial<Target>; rules?: unknown };
    const stored = state.target;
    if (
      stored?.source !== target.source ||
      stored.id !== target.id ||
      stored.watchAddress !== target.watchAddress
    ) {
      throw new Error("it was recorded for a different source, ID or watched address");
    }
    return parseRules(state.rules);
  } catch (error) {
    throw new Error(`cannot use the state file ${file}: ${(error as Error).message}`);
  }
}

function saveState(file: string, target: Target, rules: Rules): void {
  const state = { target, rules, checkedAt: new Date().toISOString() };
  const partial = `${file}.${process.pid}.tmp`;
  writeFileSync(partial, `${JSON.stringify(state, null, 2)}\n`);
  renameSync(partial, file);
}

function report(target: Target, rules: Rules, changes: Change[], firstRun: boolean): void {
  const watched = target.watchAddress ? `, watching ${target.watchAddress}` : "";
  console.log(`${new Date().toISOString()}  ${target.source} ${target.id}${watched}`);
  for (const rule of RULE_NAMES) {
    const value = rules[rule] === null ? "not read" : rules[rule] ? "yes" : "no";
    console.log(`  ${RULE_LABELS[rule].padEnd(24)} ${value}`);
  }
  if (firstRun) {
    console.log("First run: these rules are recorded. Changes are reported from the next run.");
  } else if (changes.length === 0) {
    console.log("No change.");
  }
  for (const change of changes) {
    const severity = change.severity === "act-now" ? "ACT NOW" : change.severity.toUpperCase();
    console.log(`${severity}  ${change.meaning}`);
  }
}

async function check(target: Target, stateFile: string, json: boolean): Promise<0 | 2> {
  const previous = loadState(stateFile, target);
  const rules = await readRules(target);
  const changes = diffRules(previous, rules);
  const firstRun = previous === null;
  if (json) {
    const at = new Date().toISOString();
    console.log(JSON.stringify({ checkedAt: at, ...target, firstRun, rules, changes }));
  } else {
    report(target, rules, changes, firstRun);
  }
  // Saved after reporting, so a change is never recorded without being shown.
  saveState(stateFile, target, mergeRules(previous, rules));
  return exitCodeFor(changes);
}

function address(value: string | undefined, prefixes: string, flag: string): string {
  if (!value || !new RegExp(`^[${prefixes}][A-Z2-7]{55}$`).test(value)) {
    const kinds = [...prefixes].map((prefix) => `${prefix}...`).join(" or ");
    throw new Error(`${flag} needs a Stellar address (${kinds})`);
  }
  return value;
}

function readTarget(values: {
  source?: string;
  issuer?: string;
  id?: string;
  "watch-address"?: string;
}): Target {
  const watch = values["watch-address"];
  if (values.source === "horizon") {
    if (values.id !== undefined || watch !== undefined) {
      throw new Error("--id and --watch-address only apply to --source contract");
    }
    const id = address(values.issuer, "G", "--issuer");
    return { source: "horizon", id, watchAddress: null };
  }
  if (values.source !== undefined && values.source !== "contract") {
    throw new Error("--source is either horizon or contract");
  }
  if (values.issuer !== undefined) throw new Error("--issuer only applies to --source horizon");
  const bond = readDeployment().bond?.contractId;
  if (values.source === undefined && !bond) {
    throw new Error(
      "say what to watch: --source horizon --issuer <G...>, or --source contract --id <C...>",
    );
  }
  return {
    source: "contract",
    id: address(values.id ?? bond, "C", "--id"),
    watchAddress: watch === undefined ? null : address(watch, "GC", "--watch-address"),
  };
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      source: { type: "string" },
      issuer: { type: "string" },
      id: { type: "string" },
      "watch-address": { type: "string" },
      state: { type: "string" },
      every: { type: "string" },
      json: { type: "boolean" },
    },
  });
  const target = readTarget(values);
  const name = ["potosi-issuer-rules", target.source, target.id, target.watchAddress]
    .filter(Boolean)
    .join("-");
  // Two full addresses would make the file name longer than some systems allow.
  const short = name.replace(/([GC][A-Z2-7]{55})/g, (match) => match.slice(0, 12));
  const stateFile = values.state ?? join(tmpdir(), `${short}.json`);
  const json = values.json ?? false;

  if (values.every === undefined) {
    process.exitCode = await check(target, stateFile, json);
    return;
  }

  const minutes = Number(values.every);
  if (!(minutes > 0 && minutes <= MAX_EVERY_MINUTES)) {
    throw new Error(`--every needs a number of minutes above 0, at most ${MAX_EVERY_MINUTES}`);
  }
  for (;;) {
    await check(target, stateFile, json);
    await new Promise((resolve) => setTimeout(resolve, minutes * 60_000));
  }
}

main().catch((error: unknown) => {
  console.error(`watch-issuer: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
