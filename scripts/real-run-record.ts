/**
 * Records a whole loan that was made with a real wallet extension or a real
 * passkey, from the public ledger of Stellar testnet. It only reads: no key, and
 * nothing is signed or sent.
 *
 * Usage: pnpm real-run:record --kind wallet|passkey --account G...|C... --by "<who>" --device "<what was used>" [--out <file>]
 *
 * Run it within about seven days of the loan: the public RPC forgets after that.
 * Exit status: 0 when the record was written, 1 when a step is missing.
 */
import "./lib/keeper-resolve.ts";
import "./lib/json-modules.ts";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import type { Kind, RealRun, RealRunsFile } from "./lib/real-run.ts";

// After the hooks above, which let lib/potosi load.
const { fetchRecorded, hashesNaming, soundCall } = await import("./lib/ledger-record.ts");
const { contractCodeHash } = await import("./lib/judge-net.ts");
const { findRun, publishedSite, REAL_RUNS_FILE, runProblems, STEPS, withRun } = await import("./lib/real-run.ts");

const ROOT = new URL("../", import.meta.url);
const json = <T>(path: string) => JSON.parse(readFileSync(new URL(path, ROOT), "utf8")) as T;

try {
  const { values } = parseArgs({ options: { kind: { type: "string" }, account: { type: "string" }, by: { type: "string" }, device: { type: "string" }, out: { type: "string" } } });
  const given = (name: "kind" | "account" | "by" | "device") => {
    const value = values[name]?.trim();
    if (!value) throw new Error(`--${name} is missing`);
    return value;
  };
  const kind = given("kind") as Kind;
  if (kind !== "wallet" && kind !== "passkey") throw new Error("--kind is wallet or passkey");
  const account = given("account");
  const [by, device] = [given("by"), given("device")];
  const contracts = { vault: json<{ vault: { contractId: string } }>("deployments/testnet.json").vault.contractId };
  const site = publishedSite(readFileSync(new URL("docs/claims.json", ROOT), "utf8"));
  if (kind === "passkey") {
    const code = await contractCodeHash(account);
    if (code !== json<{ accountWasmSha256: string }>("deployments/passkey-testnet.json").accountWasmSha256) throw new Error(`${account} is not a passkey account of this project on testnet`);
  }

  const hashes = await hashesNaming([contracts.vault], [account]);
  const transactions = [];
  for (const hash of hashes) transactions.push(await fetchRecorded(hash));
  const found = findRun(kind, account, transactions, contracts, site);
  if ("missing" in found) throw new Error(`${found.missing}. Looked at ${hashes.length} transactions of the last week or so`);
  const run: RealRun = {
    ...{ kind, account, by, device, recordedAt: new Date().toISOString() },
    site: kind === "passkey" ? site : null,
    sponsor: kind === "passkey" ? soundCall(found.transactions.deposit).source : null,
    transactions: found.transactions,
  };
  const problems = runProblems(run, contracts, site);
  if (problems.length > 0) throw new Error(problems.join("; "));

  const out = values.out ?? new URL(REAL_RUNS_FILE, ROOT);
  const file = existsSync(out) ? (JSON.parse(readFileSync(out, "utf8")) as RealRunsFile) : null;
  writeFileSync(out, `${JSON.stringify(withRun(file, run), null, 2)}\n`);
  for (const step of STEPS) console.log(`${step.padEnd(11)} https://stellar.expert/explorer/testnet/tx/${run.transactions[step].hash}`);
  console.log(`recorded the ${kind} run of ${by} in ${values.out ?? REAL_RUNS_FILE}`);
} catch (error) {
  console.error(`real-run-record: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
