/**
 * The checks of `pnpm judge` for what only the owner can run with other people.
 * Each record is optional. While one is missing, its check without a network
 * passes and says "not recorded yet", it counts for no criterion, and `--live`
 * has no line for it. The lists of builders and of reviews are such records while they are empty.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { builderProblems, BUILDERS_FILE, recheckBuilders, recordedBuilders, type Builder } from "./builders.ts";
import { NoAnswer } from "./claims.ts";
import { ADMIN_FILE, adminProblems, liveSignerProblems, type AdminRecord } from "./admin-record.ts";
import type { AccountSigners } from "./admin-two-of-three.ts";
import { contractCodeHash, horizonTransaction, horizonUrl, request, twice } from "./judge-net.ts";
import { formatAmount } from "../../lib/potosi/units.ts";
import type { Criterion } from "./judge-report.ts";
import { againstHorizon } from "./ledger-record.ts";
import { helperAddress } from "./helper.ts";
import { HELPER_FILE, recordProblems as helperProblems, type HelperRecord } from "./helper-record.ts";
import { PAID_FILE, paidContracts, paidProblems, type PaidRecord } from "./paid.ts";
import { projectAccounts } from "./project-accounts.ts";
import { feesLine, fileProblems, KINDS, publishedSite, REAL_RUNS_FILE, STEPS, type RealRun, type RealRunsFile } from "./real-run.ts";
import { read, ROOT } from "./readme-pages.ts";
import { countStates, githubToken, recheckReviews, recordedReviews, REVIEWS_FILE, reviewProblems, type Review } from "./reviews.ts";

const json = <T>(path: string) => JSON.parse(read(path)) as T;
const recorded = (path: string) => existsSync(join(ROOT, path));
const counts = (path: string): Criterion[] => (recorded(path) ? ["working product"] : []);
const demand = (problems: string[]) => {
  if (problems.length > 0) throw new Error(problems.join("; "));
};

interface Deployment {
  accounts: { admin: string };
  helper?: { address?: unknown };
  vault: { contractId: string };
  ptsi: { contractId: string };
  markets?: { soroswap?: { router: string; usdc: string } };
}
const deployment = () => json<Deployment>("deployments/testnet.json");

function adminRecord(): AdminRecord {
  const record = json<AdminRecord>(ADMIN_FILE);
  demand(adminProblems(record, deployment().accounts.admin));
  return record;
}

function adminSigners(): string {
  if (!recorded(ADMIN_FILE)) return "not recorded yet: the admin's two-of-three signatures (S-18 stays open; pnpm admin:signers)";
  const { signers, transaction } = adminRecord();
  return `on ${transaction.createdAt.slice(0, 10)}, two keys were added to the admin's, 2 of 3: ${signers.map(({ who, relation }) => `${who} (${relation})`).join(", ")}`;
}

async function adminSignersOnNetwork(): Promise<string> {
  const record = adminRecord();
  const { status, text } = await twice(() => request(`${horizonUrl()}/accounts/${record.account}`));
  if (status !== 200) throw new Error(`Horizon answered ${status} for the admin's account`);
  const problems = liveSignerProblems(record, JSON.parse(text) as AccountSigners);
  const found = await horizonTransaction(record.transaction.hash);
  if (found === null || !found.successful) problems.push("testnet does not show the recorded transaction as successful");
  else if (found.envelope_xdr !== record.transaction.envelopeXdr) problems.push("the network has another envelope");
  demand(problems);
  return "testnet shows the three recorded signers, two needed, and the transaction that added them";
}

function paidRecord(): PaidRecord {
  const record = json<PaidRecord>(PAID_FILE);
  demand(paidProblems(record, paidContracts(deployment())));
  return record;
}

function paid(): string {
  if (!recorded(PAID_FILE)) return "not recorded yet: one person paying another in PTSI, who swaps it (pnpm paid:record)";
  const { payer, payee, transactions } = paidRecord();
  const day = new Date(transactions.swap.closedAt * 1000).toISOString().slice(0, 10);
  return `${payer.name} (${payer.relation}) paid ${payee.name} (${payee.relation}) in PTSI, swapped for test USDC on ${day}; who they are is as stated`;
}

async function paidOnNetwork(): Promise<string> {
  demand(await againstHorizon(Object.entries(paidRecord().transactions)));
  return "the recorded transactions are on testnet, with the envelopes and results the record holds";
}

function realRuns(): RealRunsFile {
  const file = json<RealRunsFile>(REAL_RUNS_FILE);
  const contracts = { vault: deployment().vault.contractId };
  const site = publishedSite(read("docs/claims.json"));
  demand(fileProblems(file, contracts, site));
  return file;
}

function realRunsChecked(): string {
  const none = "not recorded yet";
  if (!recorded(REAL_RUNS_FILE)) return `${none}: a run with a real wallet extension or a real passkey, or through Pollar with Google, an own wallet or a passkey (pnpm real-run:record)`;
  return realRunsLine(realRuns().runs);
}

/** Each kind and who made its runs. What is stated is called so, apart from the fees that the ledger shows. */
export function realRunsLine(runs: readonly RealRun[]): string {
  const said = (run: RealRun) => {
    const { by, device } = "stated" in run ? run.stated : run;
    return `a whole loan by ${by} on ${device}, as stated${"ledger" in run ? ` (on the ledger: ${feesLine(run)})` : ""}`;
  };
  return KINDS.map((kind) => `${kind}: ${runs.filter((run) => run.kind === kind).map(said).join(", ") || "not recorded yet"}`).join("; ");
}

async function realRunsOnNetwork(): Promise<string> {
  const { runs } = realRuns();
  const passkeyCode = json<{ accountWasmSha256: string }>("deployments/passkey-testnet.json").accountWasmSha256;
  const problems: string[] = [];
  for (const { kind, account, transactions } of runs) {
    problems.push(...(await againstHorizon(STEPS.map((step) => [`${kind} ${step}`, transactions[step]] as const))));
    if (kind === "passkey" && (await contractCodeHash(account)) !== passkeyCode) problems.push(`${account} does not run the passkey account's code`);
  }
  demand(problems);
  return `the transactions of ${runs.length} recorded run${runs.length === 1 ? "" : "s"} are on testnet as recorded`;
}

function helperRecord(): HelperRecord {
  const record = json<HelperRecord>(HELPER_FILE);
  const deployed = deployment();
  const { repository } = json<{ repository: string }>("package.json");
  demand(helperProblems(record, { vault: deployed.vault.contractId, helper: helperAddress(deployed), repository, ours: projectAccounts() }));
  return record;
}

function hostedHelper(): string {
  if (!recorded(HELPER_FILE)) return "not recorded yet: an action that the hosted helper sent on a schedule (pnpm helper:record)";
  const { did, whose, run, transaction } = helperRecord();
  const day = new Date(transaction.closedAt * 1000).toISOString().slice(0, 10);
  const what = `${formatAmount(BigInt(did.amount), { maxDecimals: 7 })} ${did.kind === "topup" ? "bonds added to" : "PTSI paid back on"} a loan`;
  return `on ${day}, ${what}, signed by the hosted helper while a scheduled run was going (${run.url}); the account's owner, as stated: ${whose}`;
}

async function hostedHelperOnNetwork(): Promise<string> {
  demand(await againstHorizon([["the helper's action", helperRecord().transaction]]));
  return "the recorded transaction is on testnet, with the envelope and result the record holds; the run was not asked for again";
}

/** The list is always there; empty, it counts for no criterion and `--live` has no line for it. */
function builders(): Builder[] {
  const list = json<Builder[]>(BUILDERS_FILE);
  demand(builderProblems(list, json<{ repository: string }>("package.json").repository));
  return list;
}

const anyBuilder = () => recorded(BUILDERS_FILE) && json<unknown[]>(BUILDERS_FILE).length > 0;

function buildersChecked(): string {
  const list = builders();
  if (list.length === 0) return `${recordedBuilders(0)} (pnpm builders:add)`;
  return `${recordedBuilders(list.length)}: ${list.map(({ name, relation }) => `${name} (${relation})`).join(", ")}; who they are is as stated`;
}

async function buildersOnNetwork(): Promise<string> {
  const list = builders();
  const { problems, unread } = recheckBuilders(list);
  demand(problems);
  if (unread.length > 0) throw new NoAnswer(`could not check ${unread.join("; ")}`);
  return `${recordedBuilders(list.length)}, and each public repository still names and imports the client package`;
}

/** The same for the reviews from outside. */
function reviews(): Review[] {
  const list = json<Review[]>(REVIEWS_FILE);
  demand(reviewProblems(list, json<{ repository: string }>("package.json").repository, { file: (path) => (recorded(path) ? read(path) : null) }));
  return list;
}

const anyReview = () => recorded(REVIEWS_FILE) && json<unknown[]>(REVIEWS_FILE).length > 0;

function reviewsChecked(): string {
  const list = reviews();
  if (list.length === 0) return `${recordedReviews(0)} (pnpm reviews:add)`;
  return `${recordedReviews(list.length)}, none of them an audit: ${list.map(({ name, relation, findings }) => `${name} (${relation}), ${countStates(findings)}`).join("; ")}; who they are is as stated`;
}

async function reviewsOnGitHub(): Promise<string> {
  const list = reviews();
  const { problems, unread, newly, look } = await recheckReviews(list, json<{ repository: string }>("package.json").repository, githubToken());
  demand(problems);
  if (unread.length > 0) throw new NoAnswer(`could not check ${unread.join("; ")}`);
  const left = [...(newly.length === 0 ? [] : [`${newly.join(", ")} confirmed by the reviewer and not recorded yet: pnpm reviews:add --check`]), ...look];
  return `${recordedReviews(list.length)}, and each issue on GitHub still says what the record says; ${countStates(list.flatMap(({ findings }) => findings))}${left.map((one) => `; ${one}`).join("")}`;
}

export const OWNER_RUNS = {
  admin: { criteria: counts(ADMIN_FILE), offline: adminSigners },
  paid: { criteria: counts(PAID_FILE), offline: paid },
  real: { criteria: counts(REAL_RUNS_FILE), offline: realRunsChecked },
  helper: { criteria: counts(HELPER_FILE), offline: hostedHelper },
  reviews: { criteria: (anyReview() ? ["code quality"] : []) as Criterion[], offline: reviewsChecked },
  builders: { criteria: (anyBuilder() ? ["market fit"] : []) as Criterion[], offline: buildersChecked },
};

/** The checks against testnet, a repository or GitHub, one for each record there is. */
export function ownerRunsLive() {
  const criteria: Criterion[] = ["working product"];
  const runs = [
    { file: ADMIN_FILE, id: "admin-signers-live", title: "admin signers agree with testnet", criteria, run: adminSignersOnNetwork },
    { file: PAID_FILE, id: "paid-live", title: "PTSI payment is on testnet", criteria, run: paidOnNetwork },
    { file: REAL_RUNS_FILE, id: "real-runs-live", title: "real runs are on testnet", criteria, run: realRunsOnNetwork },
    { file: HELPER_FILE, id: "hosted-helper-live", title: "hosted helper's action is on testnet", criteria, run: hostedHelperOnNetwork },
  ].filter(({ file }) => recorded(file));
  const [market, quality]: Criterion[][] = [["market fit"], ["code quality"]];
  if (anyBuilder()) runs.push({ file: BUILDERS_FILE, id: "builders-live", title: "builders still import the client", criteria: market, run: buildersOnNetwork });
  if (anyReview()) runs.push({ file: REVIEWS_FILE, id: "reviews-live", title: "reviews agree with their issues", criteria: quality, run: reviewsOnGitHub });
  return runs;
}
