/**
 * Records the first action that the hosted helper sent on a schedule, from the
 * public ledger of Stellar testnet and GitHub's own description of the run. It
 * only reads: no key, and nothing is signed or sent.
 *
 * Usage: pnpm helper:record --run <address of the workflow run> --whose owner|"<name or handle, and relation to the author>"
 *                           [--out <file>]
 *
 * The ledger does not name the run or the person, so both are asked for. The
 * run has to be one of .github/workflows/helper.yml that the schedule started,
 * and the action one that was applied while it was going. GITHUB_TOKEN or
 * GH_TOKEN, when set, is used to ask GitHub.
 *
 * Run it within about seven days of the action: the public RPC forgets after that.
 * Exit status: 0 when the record was written, 1 when something is missing.
 */
import "./lib/keeper-resolve.ts";
import "./lib/json-modules.ts";
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import type { HelperRecord } from "./lib/helper-record.ts";

// After the hooks above, which let lib/potosi load.
const { toInputValue } = await import("../lib/potosi/units.ts");
const { TESTNET_DEPLOYMENT, transactionUrl } = await import("../lib/potosi/soroban/deployment.ts");
const { readHelperActions } = await import("../lib/potosi/soroban/helper-actions.ts");
const { json } = await import("./lib/accounts-record.ts");
const { helperAddress } = await import("./lib/helper.ts");
const { projectAccounts } = await import("./lib/project-accounts.ts");
const { readRun } = await import("./lib/github-issue.ts");
const { ABOUT, firstDuring, HELPER_FILE, OWNER, recordProblems, runId, runProblems } = await import("./lib/helper-record.ts");
const { fetchRecorded } = await import("./lib/ledger-record.ts");
const { reasonOf } = await import("./lib/reason.ts");
const { githubToken } = await import("./lib/reviews.ts");

const demand = (problems: string[]) => {
  if (problems.length > 0) throw new Error(problems.join("; "));
};

try {
  const { values } = parseArgs({ options: { run: { type: "string" }, whose: { type: "string" }, out: { type: "string" } } });
  const helper = helperAddress(json("deployments/testnet.json"));
  if (helper === null) throw new Error("deployments/testnet.json records no helper.address, so there is no hosted helper yet");
  const actions = await readHelperActions(helper);
  if (actions.length === 0) throw new Error(`testnet has no action of the helper ${helper} in the last week or so`);
  for (const { kind, amount, user, time, hash } of actions) console.log(`${new Date(time * 1000).toISOString()}  ${kind} ${toInputValue(amount)} for ${user}  ${transactionUrl(hash)}`);

  const repository = json<{ repository: string }>("package.json").repository;
  if (!values.run) throw new Error(`--run is missing: the address of the run that sent the first of these on a schedule, from ${repository}/actions/workflows/helper.yml`);
  const whose = values.whose?.trim();
  if (!whose) throw new Error('--whose is missing: owner, or "<name or handle, and relation to the author>"');
  const id = runId(repository, values.run);
  if (id === null) throw new Error(`--run takes an address like ${repository}/actions/runs/<number>`);
  const run = await readRun(repository, id, githubToken());
  if (run === null) throw new Error(`GitHub has no run ${values.run}`);
  demand(runProblems(run, repository));
  const found = firstDuring(actions, run);
  if (found === null) throw new Error(`the helper sent nothing while that run was going, from ${run.startedAt} to ${run.updatedAt}`);

  const { action, before } = found;
  const record: HelperRecord = {
    ...{ about: ABOUT, network: "testnet", recordedAt: new Date().toISOString() },
    ...{ helper: action.helper, user: action.user, whose: whose === "owner" ? OWNER : whose },
    did: { kind: action.kind, amount: `${action.amount}`, left: `${action.left}` },
    run,
    transaction: await fetchRecorded(action.hash),
  };
  demand(recordProblems(record, { vault: TESTNET_DEPLOYMENT.vault, helper, repository, ours: projectAccounts() }));
  writeFileSync(values.out ?? new URL(`../${HELPER_FILE}`, import.meta.url), `${JSON.stringify(record, null, 2)}\n`);
  if (before > 0) console.log(`note: ${before} earlier action(s) are listed above. If a scheduled run sent one of them, record that run instead`);
  console.log(`recorded ${transactionUrl(action.hash)} in ${values.out ?? HELPER_FILE}`);
} catch (error) {
  console.error(`helper-record: ${reasonOf(error)}. Nothing was written`);
  process.exitCode = 1;
}
