/**
 * The record of reviews from outside, docs/evidence/reviews.json: who may be in
 * it, what an entry holds, and whether it still says what the issue says. Used
 * by `pnpm reviews:add`, `pnpm judge` and the generated pages. The rules are
 * pure; only `readReview` and `recheckReviews` ask GitHub.
 */
import { NoAnswer } from "./claims.ts";
import { readComments, readIssue, type Issue } from "./github-issue.ts";
import { confirmations, parseReview, type Confirmation, type WrittenReview } from "./review-issue.ts";
import { authorProblem, issueNumber, NOT_STATED } from "./testers.ts";

export const REVIEWS_FILE = "docs/evidence/reviews.json";

/** The states that the project gives a finding, with a flag. */
export const GIVEN = ["open", "fixed", "accepted", "not true today", "not true", "waiting for the contract release"] as const;
/** The one that only the reviewer's own comment gives. */
export const CONFIRMED = "confirmed by the reviewer";
export const STATES = [...GIVEN, CONFIRMED] as const;
export type Given = (typeof GIVEN)[number];
export type State = (typeof STATES)[number];

/** The states that close a finding: what a reviewer can confirm. */
const ANSWERED: readonly State[] = ["fixed", "accepted", "not true today", "not true"];
const NEEDS_REASON: readonly State[] = ["accepted", "not true today", "not true"];

/** What goes with a state. */
export interface Answer {
  commit?: string;
  /** `path::name`, from the root of the repository. */
  test?: string;
  /** The one command that runs it. It is shown, never run. */
  command?: string;
  reason?: string;
}

export interface ReviewFinding extends Answer {
  /** R1-2: the second finding of the first review. */
  id: string;
  /** These three are the reviewer's words, unchanged. */
  title: string;
  severity: string;
  where: string;
  /** Only when ours is another. */
  ourSeverity?: { severity: string; reason: string };
  state: State;
  /** The comment that confirms it, and the state it had. */
  confirmed?: { comment: string; at: string; was: State };
  /** When it was opened again: a comment from before confirms nothing any more. */
  reopenedAt?: string;
}

export interface Review {
  /** The address of the issue. */
  source: string;
  /** The GitHub user name of whoever opened it. */
  account: string;
  /** The name they agreed to. */
  name: string;
  /** Their relation to the owner: as the owner states it, and as the reviewer does. */
  relation: string;
  relationAsWritten: string;
  paid: boolean;
  paidAsWritten: string;
  /** The day the issue was opened. */
  date: string;
  /** The commit read, whole, then any other that the same line names. */
  commits: string[];
  commitAsWritten: string;
  read: string;
  ran: string;
  notCovered: string;
  time: string;
  tools: string;
  /** What they read, in fewer words, for README.md. Ours, not theirs. */
  readInShort?: string;
  findings: ReviewFinding[];
}

export const recordedReviews = (count: number) => (count === 0 ? "no review from outside is recorded yet" : count === 1 ? "one review from outside is recorded" : `${count} reviews from outside are recorded`);

/** "10 findings: 0 fixed, 0 confirmed by the reviewer, 0 accepted, 10 open". The other states only when a finding has them. */
export function countStates(findings: readonly ReviewFinding[], words: Partial<Record<State, string>> = {}): string {
  const of = (state: State) => findings.filter((one) => one.state === state).length;
  const always: State[] = ["fixed", CONFIRMED, "accepted", "open"];
  const others = STATES.filter((state) => !always.includes(state) && of(state) > 0);
  return `${findings.length} finding${findings.length === 1 ? "" : "s"}: ${[...always, ...others].map((state) => `${of(state)} ${words[state] ?? state}`).join(", ")}`;
}

/** GitHub's words for the accounts that can write to the repository. */
const OURS = ["OWNER", "MEMBER", "COLLABORATOR"];

function requireOutsider(issue: Issue, repository: string): void {
  const author = authorProblem(issue, repository);
  if (author !== null) throw new Error(author);
  if (OURS.includes(issue.association)) throw new Error(`${issue.url} is by ${issue.login}, who is part of the project: GitHub says ${issue.association}`);
}

/** The issue at `source`, by somebody from outside, cut into its parts. */
export async function readReview(source: string, repository: string, token?: string): Promise<{ issue: Issue; written: WrittenReview }> {
  const number = issueNumber(repository, source);
  if (number === null) throw new Error(`${source} is not the address of an issue of ${repository}`);
  const issue = await readIssue(repository, number, token);
  if (issue === null) throw new Error(`${repository} has no issue ${number}`);
  requireOutsider(issue, repository);
  return { issue, written: parseReview(issue.url, issue.body) };
}

const words = (text: string) => text.replace(/\s+/g, " ").trim().replace(/\.$/, "").toLowerCase();
/** Apart from spaces, capitals and a full stop at the end. */
export const sameWords = (one: string, other: string) => words(one) === words(other);
const nameProblem = (given: string, { name }: Pick<WrittenReview, "name">) => (sameWords(given, name) ? null : `they agreed to be named as "${name}", not "${given}"`);

export interface Named {
  name: string;
  relation: string;
  readInShort?: string;
}

/** What the reviewer wrote, as the record keeps it. */
const kept = ({ commitText, read, ran, notCovered, time, tools, relation, paid, paidText }: WrittenReview) => ({
  relationAsWritten: relation,
  paid,
  paidAsWritten: paidText,
  commitAsWritten: commitText,
  read,
  ran,
  notCovered,
  time,
  tools: tools || NOT_STATED,
});

/** The list with one more. `resolve` gives the whole hash of a commit of this repository, or null. */
export function withReview(reviews: readonly Review[], issue: Issue, written: WrittenReview, { name, relation, readInShort }: Named, resolve: (hash: string) => string | null): Review[] {
  if (reviews.some(({ source }) => source === issue.url)) throw new Error(`${issue.url} is already recorded`);
  const other = nameProblem(name, written);
  if (other !== null) throw new Error(other);
  const commits = written.commits.map((hash) => {
    const whole = resolve(hash);
    if (whole === null) throw new Error(`this repository has no commit ${hash}, which the issue says was read`);
    return whole;
  });
  const { relationAsWritten, paid, paidAsWritten, commitAsWritten, ...scope } = kept(written);
  const review: Review = {
    source: issue.url,
    account: issue.login,
    name,
    relation,
    relationAsWritten,
    paid,
    paidAsWritten,
    date: issue.createdAt.slice(0, 10),
    commits: [...new Set(commits)],
    commitAsWritten,
    ...scope,
    ...(readInShort === undefined ? {} : { readInShort }),
    findings: written.findings.map((finding, at) => ({ id: `R${reviews.length + 1}-${at + 1}`, ...finding, state: "open" })),
  };
  return [...reviews, review];
}

/** What of the repository a rule may look at. */
export interface Repository {
  /** The text of a file, by its path from the root, or null. */
  file: (path: string) => string | null;
}

/** Why `path::name` is not a test of this repository, or null. */
export function testProblem(test: string, { file }: Repository): string | null {
  const [, path, name] = /^([^:]+)::(.+)$/.exec(test) ?? [];
  if (path === undefined) return `"${test}" is not path::name`;
  const text = path.startsWith("/") || path.split("/").includes("..") ? null : file(path);
  if (text === null) return `there is no file ${path}`;
  return text.includes(name) ? null : `${path} has no test called "${name}"`;
}

/** What is wrong with a state and what goes with it, without asking git. */
function answerProblems({ state, commit, test, command, reason }: Pick<ReviewFinding, "state"> & Answer, repository: Repository): string[] {
  const problems: string[] = [];
  const lacks = (what: string) => problems.push(`${state} needs ${what}`);
  if (state === "fixed") {
    if (!commit) lacks("the commit that fixed it");
    if (!test) lacks("its test");
    if (!command) lacks("the command that runs it");
  }
  if (NEEDS_REASON.includes(state) && !reason) lacks("the reason");
  if (commit !== undefined && !/^[0-9a-f]{40}$/.test(commit)) problems.push(`${commit} is not a whole commit`);
  if (command !== undefined && /[`\n]/.test(command)) problems.push("the command is not one line of plain text");
  const wrong = test === undefined ? null : testProblem(test, repository);
  if (wrong !== null) problems.push(wrong);
  return problems;
}

const ID = /^R(\d+)-(\d+)$/;

/** The list with one finding changed. */
function changed(reviews: readonly Review[], id: string, change: (finding: ReviewFinding) => ReviewFinding): Review[] {
  if (!reviews.some(({ findings }) => findings.some((one) => one.id === id))) throw new Error(`no recorded finding is called ${id}`);
  return reviews.map((review) => ({ ...review, findings: review.findings.map((one) => (one.id === id ? change(one) : one)) }));
}

/** Gives a finding the state that the project says it has. `merged` gives the whole hash of a commit in the history of this branch, or null. */
export function withState(reviews: readonly Review[], id: string, state: string, answer: Answer, repository: Repository & { merged: (hash: string) => string | null }, now: string): Review[] {
  if (state === CONFIRMED) throw new Error("only a comment of the reviewer confirms a finding: pnpm reviews:add --check reads it");
  if (!GIVEN.some((one) => one === state)) throw new Error(`"${state}" is not a state: ${GIVEN.join(", ")}`);
  const commit = answer.commit === undefined ? undefined : repository.merged(answer.commit);
  if (commit === null) throw new Error(`${id}: the history of this branch has no commit ${answer.commit}`);
  const entry = { state: state as Given, ...answer, ...(commit === undefined ? {} : { commit }) };
  const problems = answerProblems(entry, repository);
  if (problems.length > 0) throw new Error(`${id}: ${problems.join("; ")}`);
  return changed(reviews, id, ({ title, severity, where, ourSeverity, state: before, reopenedAt }) => {
    const reopened = state === "open" && before !== "open" ? now : reopenedAt;
    return { id, title, severity, where, ...(ourSeverity && { ourSeverity }), ...entry, ...(reopened === undefined ? {} : { reopenedAt: reopened }) };
  });
}

/** Adds what we think of the severity, beside the reviewer's, which stays. */
export const withSeverity = (reviews: readonly Review[], id: string, severity: string, reason: string): Review[] => changed(reviews, id, (finding) => ({ ...finding, ourSeverity: { severity, reason } }));

/** The comments that count for a finding: those written after it was last opened again. */
const standing = (finding: ReviewFinding, confirmed: readonly Confirmation[]) => confirmed.filter(({ id, at }) => id === finding.id && (finding.reopenedAt === undefined || Date.parse(at) > Date.parse(finding.reopenedAt)));

const TEXTS = ["source", "account", "name", "relation", "relationAsWritten", "paidAsWritten", "date", "commitAsWritten", "notCovered", "time", "tools"] as const;

/** What is wrong with the file, by itself and by the files of the repository. No network and no git. */
export function reviewProblems(list: unknown, address: string, repository: Repository): string[] {
  if (!Array.isArray(list)) return [`${REVIEWS_FILE} is not a list`];
  const problems: string[] = [];
  const sources = new Set<string>();
  for (const [index, review] of (list as Review[]).entries()) {
    const lacking = TEXTS.filter((field) => typeof review?.[field] !== "string" || review[field].trim() === "");
    if (typeof review?.paid !== "boolean") lacking.push("paid" as never);
    if (!review?.read && !review?.ran) lacking.push("read" as never);
    if (!Array.isArray(review?.commits) || review.commits.length === 0) lacking.push("commits" as never);
    if (!Array.isArray(review?.findings)) lacking.push("findings" as never);
    if (lacking.length > 0) {
      problems.push(`review ${index + 1} lacks ${lacking.join(", ")}`);
      continue;
    }
    const { source, account, name, date, commits, findings } = review;
    if (issueNumber(address, source) === null) problems.push(`${name}: ${source} is not an issue of this repository`);
    if (sources.has(source)) problems.push(`${source} is recorded twice`);
    sources.add(source);
    const author = authorProblem({ url: source, login: account }, address);
    if (author !== null) problems.push(author);
    if (!/^\d{4}-\d\d-\d\d$/.test(date)) problems.push(`${name}: ${date} is not a day`);
    for (const commit of commits) if (!/^[0-9a-f]{40}$/.test(commit)) problems.push(`${name}: ${commit} is not a commit`);
    for (const [at, finding] of findings.entries()) {
      const { id, title, severity, where, state, confirmed, ourSeverity } = finding;
      const wanted = `R${index + 1}-${at + 1}`;
      if (id !== wanted) problems.push(`${id} stands where ${wanted} goes`);
      if (!title || !severity || !where) problems.push(`${wanted} lacks its title, its severity or where it is`);
      if (ourSeverity && (!ourSeverity.severity || !ourSeverity.reason)) problems.push(`${wanted}: our severity needs its reason`);
      if (!STATES.includes(state)) problems.push(`${wanted}: "${state}" is not a state`);
      if ((state === CONFIRMED) !== (confirmed !== undefined)) problems.push(`${wanted}: only a finding confirmed by the reviewer has their comment, and it must have it`);
      if (confirmed && (!confirmed.comment.startsWith(`${source}#`) || !ANSWERED.includes(confirmed.was))) problems.push(`${wanted}: what confirms it is not a comment of that issue on an answer`);
      problems.push(...answerProblems({ ...finding, state: confirmed?.was ?? state }, repository).map((problem) => `${wanted}: ${problem}`));
    }
  }
  return problems;
}

/** What the issue says now and the record does not. */
function edits(review: Review, issue: Issue, written: WrittenReview): string[] {
  const problems: string[] = [];
  const compare = (what: string, before: string, now: string) => {
    if (before !== now) problems.push(`${what} was "${before}" and the issue now says "${now}"`);
  };
  compare("the author", review.account, issue.login);
  const other = nameProblem(review.name, written);
  if (other !== null) problems.push(other);
  const now = kept(written);
  for (const [field, what] of [
    ["commitAsWritten", "the commit read"],
    ["read", "what was read"],
    ["ran", "what was run"],
    ["notCovered", "what was not covered"],
    ["time", "the time spent"],
    ["tools", "the tools"],
    ["relationAsWritten", "the relation to the author"],
    ["paidAsWritten", "whether they were paid"],
  ] as const) compare(what, review[field], now[field]);
  for (let at = 0; at < Math.max(review.findings.length, written.findings.length); at += 1) {
    const [before, after] = [review.findings[at], written.findings[at]];
    if (before === undefined) problems.push(`the issue has one more finding: "${after.title}"`);
    else if (after === undefined) problems.push(`${before.id}, "${before.title}", is no longer in the issue`);
    else for (const field of ["title", "severity", "where"] as const) compare(field === "where" ? `where ${before.id} is` : `the ${field} of ${before.id}`, before[field], after[field]);
  }
  return problems;
}

export interface Rechecked {
  /** The list with the new confirmations in it. */
  reviews: Review[];
  problems: string[];
  /** What could not be checked, because GitHub did not answer. */
  unread: string[];
  /** The findings that a comment confirms and the record did not say so. */
  newly: string[];
  /** Comments that somebody has to read: they change nothing by themselves. */
  look: string[];
}

function recheckOne(review: Review, confirmed: readonly Confirmation[], result: Rechecked): Review {
  const known = new Set(review.findings.map(({ id }) => id));
  for (const { id, comment } of confirmed) if (!known.has(id)) result.look.push(`${comment} confirms ${id}, which is not a finding of that review`);
  const findings = review.findings.map((finding): ReviewFinding => {
    const found = standing(finding, confirmed);
    if (finding.state === CONFIRMED) {
      if (!found.some(({ comment }) => comment === finding.confirmed?.comment)) result.problems.push(`${finding.id}: ${finding.confirmed?.comment} no longer confirms it`);
      return finding;
    }
    if (found.length === 0) return finding;
    if (!ANSWERED.includes(finding.state)) {
      result.look.push(`${found[0].comment} confirms ${finding.id}, which is recorded as "${finding.state}": record its answer first`);
      return finding;
    }
    result.newly.push(finding.id);
    return { ...finding, state: CONFIRMED, confirmed: { comment: found[0].comment, at: found[0].at, was: finding.state } };
  });
  return { ...review, findings };
}

/** Every review against its issue as it is now. Writes nothing. */
export async function recheckReviews(reviews: readonly Review[], repository: string, token?: string): Promise<Rechecked> {
  const result: Rechecked = { reviews: [], problems: [], unread: [], newly: [], look: [] };
  for (const review of reviews) {
    const { source, name } = review;
    let after = review;
    try {
      const { issue, written } = await readReview(source, repository, token);
      result.problems.push(...edits(review, issue, written).map((problem) => `${name}: ${problem}`));
      const { confirmed, unclear } = confirmations(issue.login, await readComments(repository, issueNumber(repository, source)!, token));
      result.look.push(...unclear);
      after = recheckOne(review, confirmed, result);
    } catch (error) {
      (error instanceof NoAnswer ? result.unread : result.problems).push(`${name}: ${(error as Error).message}`);
    }
    result.reviews.push(after);
  }
  return result;
}

/** A token of the environment, if there is one. It only raises GitHub's hourly limit; it is never shown or kept. */
export const githubToken = (): string | undefined => process.env.GITHUB_TOKEN || process.env.GH_TOKEN || undefined;
