/**
 * Records a review that somebody from outside filed as an issue of this
 * repository, in docs/evidence/reviews.json, and the state of each finding.
 *
 * Usage:
 *   pnpm reviews:add --source <address of the issue> --name "<name>" --relation "<relation to the owner>"
 *                    [--read "<what they read, in short, for README.md>"]
 *   pnpm reviews:add --set <id>=<state> [--commit <sha> --test <path::name> --command "<command>"] [--reason "<why>"]
 *   pnpm reviews:add --severity <id>="<ours>" --reason "<why it is another>"
 *   pnpm reviews:add --check
 *
 *   --source    read the issue through GitHub's public API and record it, every
 *               finding open. It is refused when its author is the owner or can
 *               write to the repository, or when something is missing
 *   --set       open, fixed, accepted, not true today, not true, or waiting for
 *               the contract release. "fixed" needs its commit, test and command;
 *               "accepted" and the two of "not true" need the reason
 *   --severity  what we think it is, beside the reviewer's, which stays
 *   --check     read every issue again, compare it with the record and record the
 *               findings that a comment of the reviewer confirms
 *   --dry-run   with any of them: print, and write nothing
 *
 * It never writes on GitHub. GITHUB_TOKEN or GH_TOKEN, if set, only raises the
 * hourly limit of requests. The text of an issue is kept, never followed or run.
 * Exit status: 0 when done, 1 when a review cannot be recorded, the record no
 * longer holds or something could not be checked, 2 for wrong arguments.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import "./lib/keeper-resolve.ts";
import "./lib/json-modules.ts";
import type { Review } from "./lib/reviews.ts";

const USAGE = `Usage:
  pnpm reviews:add --source <address of the issue> --name "<name>" --relation "<relation to the owner>" [--read "<what they read, in short>"]
  pnpm reviews:add --set <id>=<state> [--commit <sha> --test <path::name> --command "<command>"] [--reason "<why>"]
  pnpm reviews:add --severity <id>="<ours>" --reason "<why>"
  pnpm reviews:add --check
Add --dry-run to write nothing.`;
const ROOT = resolve(import.meta.dirname, "..");

const text = { type: "string" } as const;
const flag = { type: "boolean" } as const;
const OPTIONS = { source: text, name: text, relation: text, read: text, set: text, commit: text, test: text, command: text, severity: text, reason: text, "dry-run": flag, check: flag };
/** What each way of using it needs, and what it may take. */
const MODES = {
  source: { needs: ["name", "relation"], takes: ["read"] },
  set: { needs: [], takes: ["commit", "test", "command", "reason"] },
  severity: { needs: ["reason"], takes: [] },
  check: { needs: [], takes: [] },
} as const;

function wrong(why?: string): never {
  console.error(why === undefined ? USAGE : `reviews: ${why}\n${USAGE}`);
  process.exit(2);
}

function options() {
  try {
    return parseArgs({ options: OPTIONS }).values;
  } catch (error) {
    return wrong((error as Error).message);
  }
}

const { "dry-run": dry = false, ...given } = options();
const modes = (Object.keys(MODES) as (keyof typeof MODES)[]).filter((mode) => given[mode] !== undefined);
if (modes.length !== 1) wrong(modes.length === 0 ? undefined : `--${modes.join(" and --")} do not go together`);
const [mode] = modes;
const allowed: string[] = [mode, ...MODES[mode].needs, ...MODES[mode].takes];
for (const name of Object.keys(given)) if (!allowed.includes(name)) wrong(`--${name} does not go with --${mode}`);
for (const name of MODES[mode].needs) if (given[name] === undefined) wrong(`--${mode} needs --${name}`);
if (Object.values(given).some((value) => typeof value === "string" && value.trim() === "")) wrong("an option is empty");

// After the hooks above, which let lib/potosi load.
const { countStates, githubToken, readReview, recheckReviews, recordedReviews, REVIEWS_FILE, reviewProblems, withReview, withSeverity, withState } = await import("./lib/reviews.ts");

const file = (path: string) => (existsSync(join(ROOT, path)) ? readFileSync(join(ROOT, path), "utf8") : null);
const repository = (JSON.parse(file("package.json")!) as { repository: string }).repository;

/** The whole hash of a commit, or null. Only hexadecimal digits reach git. */
function commit(hash: string): string | null {
  if (!/^[0-9a-f]{7,40}$/.test(hash)) return null;
  const { status, stdout } = spawnSync("git", ["rev-parse", "--verify", "--quiet", `${hash}^{commit}`], { cwd: ROOT, encoding: "utf8" });
  return status === 0 ? stdout.trim() : null;
}
/** The same, only for a commit that HEAD comes from. */
function merged(hash: string): string | null {
  const whole = commit(hash);
  return whole !== null && spawnSync("git", ["merge-base", "--is-ancestor", whole, "HEAD"], { cwd: ROOT }).status === 0 ? whole : null;
}

/** "R1-3=fixed" in its two parts. */
function pair(value: string): [string, string] {
  const found = /^(R\d+-\d+)=(.+)$/i.exec(value.trim());
  return found ? [found[1].toUpperCase(), found[2].trim()] : wrong(`"${value}" is not <id>=<value>, such as R1-3=fixed`);
}

function save(reviews: readonly Review[], what: string): void {
  if (dry) return console.log("dry run: nothing was written");
  writeFileSync(join(ROOT, REVIEWS_FILE), `${JSON.stringify(reviews, null, 2)}\n`);
  console.log(`${what}. Now run pnpm readme:figures, and commit README.md, docs/security.md, docs/review-status.md and ${REVIEWS_FILE}`);
}

const counted = (review: Review, at: number) => `R${at + 1}, ${review.name}: ${countStates(review.findings)}`;

async function main(): Promise<number> {
  const reviews = JSON.parse(file(REVIEWS_FILE) ?? "[]") as Review[];
  const malformed = reviewProblems(reviews, repository, { file });

  if (mode === "check") {
    const { problems, unread, look, newly, reviews: after } = malformed.length > 0 ? { problems: [], unread: [], look: [], newly: [], reviews } : await recheckReviews(reviews, repository, githubToken());
    // Without the full history git cannot tell, and says so as a commit that is not here.
    const lost = reviews.flatMap(({ name, commits = [], findings = [] }) => [...commits, ...findings.flatMap((one) => one.commit ?? [])].filter((hash) => commit(hash) === null).map((hash) => `${name}: this clone has no commit ${hash}`));
    for (const problem of [...malformed, ...problems, ...lost]) console.error(`NO LONGER HOLDS  ${problem}`);
    for (const one of unread) console.error(`COULD NOT CHECK  ${one}`);
    for (const one of look) console.log(`READ IT YOURSELF  ${one}`);
    after.forEach((review, at) => malformed.length === 0 && console.log(counted(review, at)));
    if (newly.length > 0) save(after, `the reviewer confirmed ${newly.join(", ")}`);
    if (malformed.length + problems.length + lost.length + unread.length > 0) return 1;
    console.log(`OK: ${recordedReviews(reviews.length)}${reviews.length === 0 ? "" : ", and every issue says what the record says"}`);
    return 0;
  }

  if (malformed.length > 0) throw new Error(malformed.join("; "));
  if (mode === "source") {
    const { issue, written } = await readReview(given.source!.trim(), repository, githubToken());
    const list = withReview(reviews, issue, written, { name: given.name!.trim(), relation: given.relation!.trim(), readInShort: given.read?.trim() }, commit);
    console.log(JSON.stringify(list.at(-1), null, 2));
    console.log(counted(list.at(-1)!, list.length - 1));
    save(list, recordedReviews(list.length));
    return 0;
  }

  const [id, value] = pair(given[mode]!);
  const answer = Object.fromEntries((["commit", "test", "command", "reason"] as const).flatMap((name) => (given[name] === undefined ? [] : [[name, given[name].trim()]])));
  const list = mode === "set" ? withState(reviews, id, value, answer, { file, merged }, new Date().toISOString()) : withSeverity(reviews, id, value, given.reason!.trim());
  console.log(JSON.stringify(list.flatMap(({ findings }) => findings).find((one) => one.id === id), null, 2));
  save(list, `${id} is recorded`);
  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(`reviews: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
