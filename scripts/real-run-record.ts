/**
 * Records a whole loan that was made with a real wallet extension or a real
 * passkey, or by an account that signed in through Pollar, from the public ledger of Stellar testnet. It only reads: no key, and
 * nothing is signed or sent.
 *
 * Usage:
 *   pnpm real-run:record --kind wallet|passkey --account G...|C... --by "<who>" --device "<what was used>" [--out <file>]
 *   pnpm real-run:record --kind pollar-google|pollar-wallet|pollar-passkey --account G... --by "<who>"
 *                        --device "<what was used>" --site <the site it was made on> [--out <file>]
 *
 * What the ledger does not show, the way in among it, is recorded as stated.
 *
 * Run it within about seven days of the loan: the public RPC forgets after that.
 * Exit status: 0 when the record was written, 1 when a step is missing.
 */
import "./lib/keeper-resolve.ts";
import "./lib/json-modules.ts";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import type { Kind, OwnRun, RealRun, RealRunsFile } from "./lib/real-run.ts";

// After the hooks above, which let lib/potosi load.
const { fetchRecorded, hashesNaming, soundCall } = await import("./lib/ledger-record.ts");
const { contractCodeHash } = await import("./lib/judge-net.ts");
const { feesLine, fileProblems, findRun, isPollar, KINDS, pollarRun, publishedSite, REAL_RUNS_FILE, STEPS, withRun } = await import("./lib/real-run.ts");

const ROOT = new URL("../", import.meta.url);
const json = <T>(path: string) => JSON.parse(readFileSync(new URL(path, ROOT), "utf8")) as T;

try {
  const { values } = parseArgs({ options: { kind: { type: "string" }, account: { type: "string" }, by: { type: "string" }, device: { type: "string" }, site: { type: "string" }, out: { type: "string" } } });
  const given = (name: "kind" | "account" | "by" | "device" | "site") => {
    const value = values[name]?.trim();
    if (!value) throw new Error(`--${name} is missing`);
    return value;
  };
  const kind = given("kind") as Kind;
  if (!KINDS.includes(kind)) throw new Error(`--kind is one of ${KINDS.join(", ")}`);
  const account = given("account");
  const [by, device] = [given("by"), given("device")];
  const contracts = { vault: json<{ vault: { contractId: string } }>("deployments/testnet.json").vault.contractId };
  const site = publishedSite(readFileSync(new URL("docs/claims.json", ROOT), "utf8"));
  if (!isPollar(kind) && values.site !== undefined) throw new Error("--site goes with the kinds of Pollar");
  const statedSite = isPollar(kind) ? new URL(given("site")).origin : null;
  if (statedSite !== null && statedSite !== site) throw new Error(`only runs on ${site} are recorded, not on ${statedSite}`);
  if (kind === "passkey") {
    const code = await contractCodeHash(account);
    if (code !== json<{ accountWasmSha256: string }>("deployments/passkey-testnet.json").accountWasmSha256) throw new Error(`${account} is not a passkey account of this project on testnet`);
  }

  const hashes = await hashesNaming([contracts.vault], [account]);
  const transactions = [];
  for (const hash of hashes) transactions.push(await fetchRecorded(hash));
  const found = findRun(kind, account, transactions, contracts, site);
  if ("missing" in found) throw new Error(`${found.missing}. Looked at ${hashes.length} transactions of the last week or so`);
  const own = (kind: OwnRun["kind"]): OwnRun => ({
    ...{ kind, account, by, device, recordedAt: new Date().toISOString() },
    site: kind === "passkey" ? site : null,
    sponsor: kind === "passkey" ? soundCall(found.transactions.deposit).source : null,
    transactions: found.transactions,
  });
  const run: RealRun = isPollar(kind) ? pollarRun(kind, account, found.transactions, { by, device, site }) : own(kind);

  const out = values.out ?? new URL(REAL_RUNS_FILE, ROOT);
  const file = withRun(existsSync(out) ? (JSON.parse(readFileSync(out, "utf8")) as RealRunsFile) : null, run);
  const problems = fileProblems(file, contracts, site);
  if (problems.length > 0) throw new Error(problems.join("; "));
  writeFileSync(out, `${JSON.stringify(file, null, 2)}\n`);
  for (const step of STEPS) console.log(`${step.padEnd(11)} https://stellar.expert/explorer/testnet/tx/${run.transactions[step].hash}`);
  if ("ledger" in run) console.log(`on the ledger: ${feesLine(run)}\nas stated:     ${run.stated.enteredWith}; ${device}; ${site}`);
  console.log(`recorded the ${kind} run of ${by} in ${values.out ?? REAL_RUNS_FILE}`);
} catch (error) {
  console.error(`real-run-record: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
