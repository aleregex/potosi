/**
 * Verifies every claim in docs/claims.json against Stellar testnet.
 *
 * Usage: node scripts/proof.ts [--claims <file>] [--only <id>] [--json] [--record]
 *
 *   --claims <file>  another claims file (default docs/claims.json)
 *   --only <id>      check one claim
 *   --json           print the results as JSON instead of a table
 *   --record         also save what was seen, with the date, in
 *                    docs/evidence/claims-observed.json, which `pnpm judge` reads;
 *                    with --only, that claim's answer alone is replaced
 *
 * Exit status: 0 when every claim passes, 1 when any fails, 2 when the
 * arguments or the claims file are wrong.
 *
 * Nothing is signed or sent. Transactions are looked up on Horizon; contract
 * calls are simulated with `stellar contract invoke --send=no` from a public
 * key, with an empty CLI config directory so that no identity is available.
 *
 * POTOSI_HORIZON_URL and POTOSI_RPC_URL replace the testnet endpoints (used to
 * rehearse an outage). A "command" claim runs a local program, so only use a
 * claims file you trust.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  answerTo,
  checkClaims,
  NoAnswer,
  parseClaims,
  renderTable,
  summarize,
  type Answers,
  type Claim,
  type ClaimsFile,
  type Observation,
  type Result,
} from "./lib/claims.ts";

const HORIZON = "https://horizon-testnet.stellar.org";
const PASSPHRASE = "Test SDF Network ; September 2015";
const NETWORK_TIMEOUT_MS = 10_000;
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const RECORD = join(ROOT, "docs", "evidence", "claims-observed.json");
/** CLI messages that mean the RPC server gave no usable answer. */
const RPC_SILENT =
  /client error|error sending request|tcp connect|dns error|timed out|connection (refused|reset|closed)|(status code:|rejected) ?(429|5\d\d)/i;

interface Run {
  exitCode: number | null;
  timedOut: boolean;
  stdout: string;
  stderr: string;
}

/** Runs a program, killing it and its children after `timeoutMs`. */
function run(command: string[], timeoutMs: number, env = process.env): Promise<Run> {
  return new Promise((resolve, reject) => {
    const [program, ...args] = command;
    const child = spawn(program, args, {
      cwd: ROOT,
      env,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-child.pid!, "SIGKILL");
      } catch {
        // Already gone.
      }
    }, timeoutMs);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(new Error(`could not run ${program}: ${error.message}`));
    });
    child.on("close", (exitCode) => {
      clearTimeout(timer);
      resolve({ exitCode, timedOut, stdout, stderr });
    });
  });
}

/** Runs the `stellar` CLI against testnet and returns what it printed. */
async function stellar(configDir: string, args: string[]): Promise<string> {
  const env = { ...process.env };
  // Testnet only. Drop any environment override that could point elsewhere.
  for (const name of Object.keys(env)) {
    if (name.startsWith("STELLAR_")) delete env[name];
  }
  const rpc = process.env.POTOSI_RPC_URL;
  const network = rpc
    ? ["--rpc-url", rpc, "--network-passphrase", PASSPHRASE]
    : ["--network", "testnet"];
  const split = args.indexOf("--");
  const own = split === -1 ? args : args.slice(0, split);
  const call = split === -1 ? [] : args.slice(split);
  const command = ["stellar", "--config-dir", configDir, ...own, ...network, ...call];

  const result = await run(command, NETWORK_TIMEOUT_MS, env);
  if (result.timedOut) throw new NoAnswer(`no reply within ${NETWORK_TIMEOUT_MS / 1000} s`);
  if (result.exitCode !== 0) {
    const reason = result.stderr.trim().split("\n")[0] || `exit ${result.exitCode}`;
    if (RPC_SILENT.test(result.stderr)) throw new NoAnswer(reason);
    throw new Error(reason);
  }
  return result.stdout.trim();
}

/** Looks a transaction up on Horizon. Failed transactions are found too. */
async function transaction(hash: string): Promise<Observation> {
  const base = (process.env.POTOSI_HORIZON_URL ?? HORIZON).replace(/\/+$/, "");
  let status: number;
  let body: { successful?: unknown };
  try {
    const response = await fetch(`${base}/transactions/${hash}`, {
      signal: AbortSignal.timeout(NETWORK_TIMEOUT_MS),
    });
    status = response.status;
    if (status === 404) return { kind: "tx", found: false };
    if (!response.ok) throw new Error(`Horizon answered ${status}`);
    body = (await response.json()) as { successful?: unknown };
  } catch (error) {
    const cause = (error as Error).cause as Error | undefined;
    throw new NoAnswer(`${base}: ${cause?.message || (error as Error).message}`);
  }
  if (typeof body.successful !== "boolean") {
    throw new Error(`Horizon reply has no "successful" field`);
  }
  return { kind: "tx", found: true, successful: body.successful };
}

async function observe(claim: Claim, file: ClaimsFile, configDir: string): Promise<Observation> {
  switch (claim.kind) {
    case "tx":
      return transaction(claim.hash);
    case "wasm": {
      const args = ["contract", "info", "hash", "--contract-id", claim.contractId];
      return { kind: "wasm", sha256: await stellar(configDir, args) };
    }
    case "view": {
      const named = Object.entries(claim.args).flatMap(([name, value]) => [`--${name}`, value]);
      const stdout = await stellar(configDir, [
        "contract",
        "invoke",
        "--id",
        claim.contractId,
        "--source-account",
        file.sourceAccount,
        "--send=no",
        "--no-cache",
        "--",
        claim.function,
        ...named,
      ]);
      return { kind: "view", value: stdout === "" ? null : JSON.parse(stdout) };
    }
    case "command": {
      const result = await run(claim.command, claim.timeoutSecs * 1000);
      const { exitCode, timedOut } = result;
      // The last line is the one that is shown: the error of a failure, the result of a success.
      const output = exitCode === 0 ? result.stderr + result.stdout : result.stdout + result.stderr;
      return { kind: "command", exitCode, timedOut, output };
    }
  }
}

/** Saves what was seen. Without `all`, the answers of the other claims stay as they were. */
function record(file: ClaimsFile, results: Result[], seen: Map<string, Observation>, all: boolean): void {
  const before: Answers = all ? {} : (JSON.parse(readFileSync(RECORD, "utf8")) as { answers: Answers }).answers;
  const at = new Date().toISOString();
  const answers: Answers = {};
  for (const claim of file.claims) {
    const result = results.find(({ id }) => id === claim.id);
    if (result) answers[claim.id] = answerTo(claim, result, seen.get(claim.id), at);
    else if (before[claim.id]) answers[claim.id] = before[claim.id];
  }
  const about = "What pnpm proof last saw for each claim of docs/claims.json. Written by pnpm proof --record.";
  writeFileSync(RECORD, `${JSON.stringify({ about, answers }, null, 2)}\n`);
}

function usage(message: string): never {
  console.error(`proof: ${message}`);
  process.exit(2);
}

function readArguments() {
  try {
    return parseArgs({
      options: {
        claims: { type: "string" },
        only: { type: "string" },
        json: { type: "boolean" },
        record: { type: "boolean" },
      },
    }).values;
  } catch (error) {
    usage((error as Error).message);
  }
}

async function main(): Promise<void> {
  const values = readArguments();
  const path = values.claims ?? join(ROOT, "docs", "claims.json");
  let file: ClaimsFile;
  try {
    file = parseClaims(readFileSync(path, "utf8"));
  } catch (error) {
    usage(`${path}: ${(error as Error).message}`);
  }
  let claims = file.claims;
  if (values.only !== undefined) {
    claims = claims.filter((claim) => claim.id === values.only);
    if (claims.length === 0) usage(`no claim has the id "${values.only}"`);
  }
  if (values.record && values.claims) usage("--record keeps answers to docs/claims.json only");
  for (const name of ["POTOSI_HORIZON_URL", "POTOSI_RPC_URL"]) {
    if (process.env[name]) console.error(`proof: using ${name}=${process.env[name]}`);
  }

  const configDir = mkdtempSync(join(tmpdir(), "potosi-proof-"));
  try {
    const seen = new Map<string, Observation>();
    const results = await checkClaims(claims, async (claim) => {
      const observation = await observe(claim, file, configDir);
      seen.set(claim.id, observation);
      return observation;
    });
    if (values.record) record(file, results, seen, values.only === undefined);
    console.log(
      values.json
        ? JSON.stringify(results, null, 2)
        : `${renderTable(results)}\n\n${summarize(results)}`,
    );
    process.exitCode = results.every((r) => r.result === "PASS") ? 0 : 1;
  } finally {
    rmSync(configDir, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  console.error(`proof: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
