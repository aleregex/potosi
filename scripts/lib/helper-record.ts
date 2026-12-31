/**
 * The first action that the hosted helper sent on a schedule: which transaction
 * it is, for whose loan, and the workflow run that sent it. Pure: no network.
 *
 * The ledger shows the action and who signed it, and GitHub what started the
 * run. That this run sent it rests on the two: the helper's key signed it, and
 * it was applied while the run was going.
 */
import type { HelperAction } from "../../lib/potosi/soroban/helper-actions.ts";
import type { WorkflowRun } from "./github-issue.ts";
import { eventAmount, eventData, soundCall, type Call, type RecordedTx } from "./ledger-record.ts";

export const HELPER_FILE = "docs/evidence/helper-runs.json";
export const HELPER_WORKFLOW = ".github/workflows/helper.yml";
/** How the record names the author's own account. */
export const OWNER = "the project's owner";

export interface HelperRecord {
  about: string;
  network: "testnet";
  recordedAt: string;
  helper: string;
  user: string;
  /** Whose account it is, as stated on the command line. */
  whose: string;
  /** Amounts in units of 10^-7, as decimal strings. `left`: the bonds locked after a top-up, the PTSI owed after a repayment. */
  did: { kind: HelperAction["kind"]; amount: string; left: string };
  run: WorkflowRun;
  transaction: RecordedTx;
}

export const ABOUT =
  "The first action that the project's hosted helper sent from a run that GitHub started on its schedule. " +
  "The transaction is the ledger's and the run is as GitHub described it; that this run sent it is shown by the helper's key and by the time. Whose account it was is as stated.";

export interface HelperContext {
  vault: string;
  /** `helper.address` of deployments/testnet.json. */
  helper: string | null;
  /** The address of this repository on GitHub. */
  repository: string;
  /** The accounts known to be the project's. */
  ours: ReadonlySet<string>;
}

/** The number of a run of this repository, or null for any other address. */
export function runId(repository: string, url: string): string | null {
  const rest = url.startsWith(`${repository}/actions/runs/`) ? url.slice(`${repository}/actions/runs/`.length) : "";
  return /^[1-9]\d*$/.test(rest) ? rest : null;
}

const seconds = (iso: string) => Date.parse(iso) / 1000;
/** GitHub gives whole seconds and a ledger closes at one, so both ends count. */
const during = (run: WorkflowRun, time: number) => time >= seconds(run.startedAt) && time <= seconds(run.updatedAt);

/** Why a run is not one that the schedule of the helper's workflow started and that has ended. */
export function runProblems(run: WorkflowRun, repository: string): string[] {
  const problems: string[] = [];
  if (runId(repository, run.url) === null) problems.push(`${run.url} is not a run of ${repository}`);
  if (run.path.split("@")[0] !== HELPER_WORKFLOW) problems.push(`the run is of ${run.path}, not of ${HELPER_WORKFLOW}`);
  if (run.event !== "schedule") problems.push(`the run was started by ${run.event}, not by the schedule`);
  if (run.attempt !== 1) problems.push("the run was started again by hand");
  if (run.status !== "completed") problems.push(`the run has not ended: it is ${run.status}`);
  if (!(seconds(run.startedAt) <= seconds(run.updatedAt))) problems.push("the run has no sound start and end");
  return problems;
}

/** The first of the helper's actions, oldest first, that was applied during the run, and how many came before it. */
export function firstDuring(actions: readonly HelperAction[], run: WorkflowRun): { action: HelperAction; before: number } | null {
  const before = actions.findIndex(({ time }) => during(run, time));
  return before < 0 ? null : { action: actions[before], before };
}

/** What the helper did, by the call it signed and by the vault's own event. null for any other call. */
export function actionOf(call: Call, vault: string, helper: string): { user: string; did: HelperRecord["did"] } | null {
  const kind = call.method === "agent_topup" ? "topup" : call.method === "agent_repay" ? "repay" : null;
  const [agent, user, asked] = call.args;
  if (kind === null || call.contract !== vault || call.source !== helper || agent !== helper || typeof user !== "string") return null;
  const data = eventData(call, vault, [kind === "topup" ? "agent_topped_up" : "agent_repaid", user, helper]);
  const amount = eventAmount(data);
  const left = eventAmount(data, kind === "topup" ? "collateral" : "debt");
  if (amount === null || left === null || amount !== asked) return null;
  return { user, did: { kind, amount: `${amount}`, left: `${left}` } };
}

export function recordProblems(record: HelperRecord, { vault, helper, repository, ours }: HelperContext): string[] {
  if (record.network !== "testnet") return ["it is not of testnet"];
  if (helper === null) return ["deployments/testnet.json records no hosted helper"];
  const problems = runProblems(record.run, repository);
  if (record.helper !== helper) problems.push(`it is of the helper ${record.helper}, and deployments/testnet.json records ${helper}`);
  if (!record.whose?.trim()) problems.push("it does not say whose account it was");
  else if (ours.has(record.user) && record.whose !== OWNER) problems.push(`${record.user} is one of the project's own accounts, and the record says it is of ${record.whose}`);
  let call: Call;
  try {
    call = soundCall(record.transaction);
  } catch (error) {
    return [...problems, (error as Error).message];
  }
  const found = actionOf(call, vault, record.helper);
  if (found === null) return [...problems, "the transaction is no top-up or repayment that this helper signed on the deployed vault"];
  if (found.user !== record.user) problems.push(`the transaction is for ${found.user}, not for ${record.user}`);
  for (const [name, value] of Object.entries(found.did)) {
    const recorded = record.did?.[name as keyof HelperRecord["did"]];
    if (recorded !== value) problems.push(`did.${name} is ${recorded}, and the transaction gives ${value}`);
  }
  if (!during(record.run, record.transaction.closedAt)) problems.push("the transaction was not applied while the run was going");
  return problems;
}
