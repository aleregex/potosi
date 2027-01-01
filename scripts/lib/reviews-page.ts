/**
 * What the pages say of the reviews from outside, from docs/evidence/reviews.json:
 * docs/review-status.md, two parts of docs/security.md and the first limit of
 * README.md. The words of an issue are somebody else's, so here they are only
 * text: no link, no markup of a page and no marker. Pure.
 */
import { anchor } from "./readme.ts";
import { CONFIRMED, countStates, recordedReviews, sameWords, type Review, type ReviewFinding } from "./reviews.ts";
import { NOT_STATED } from "./testers.ts";

/** Somebody's words on one line of a page. Their code stays code. */
export const inline = (text: string): string =>
  text
    .replace(/\s+/g, " ")
    .trim()
    .split(/(`[^`]*`)/)
    .map((part, at) => (at % 2 === 1 ? part : part.replace(/[\\[\]<]/g, "\\$&").replace(/\\\]\(/g, "\\]\\(")))
    .join("");

/** The same in a cell of a table. */
const cell = (text: string) => inline(text).replaceAll("|", "\\|");
const code = (text: string) => `\`${text.replaceAll("|", "\\|")}\``;

const table = (head: string[], rows: string[][]) => [`| ${head.join(" | ")} |`, `|${"---|".repeat(head.length)}`, ...rows.map((row) => `| ${row.join(" | ")} |`)].join("\n");

const commitLink = (repository: string, commit: string) => `[\`${commit.slice(0, 7)}\`](${repository}/commit/${commit})`;
const list = (items: string[]) => items.join(", ").replace(/, ([^,]*)$/, " and $1");
const heading = ({ name }: Review, at: number) => `R${at + 1}: ${inline(name)}`;

/** The state, and for one that the reviewer confirmed what they confirmed. */
const stateOf = ({ state, confirmed }: ReviewFinding) => (confirmed === undefined ? state : `${state}, [in a comment](${confirmed.comment}); before that, ${confirmed.was}`);

function check({ command, test, reason }: ReviewFinding): string {
  const run = command === undefined ? [] : [`${code(command)}${test === undefined ? "" : ` runs ${code(test)}`}`];
  return [...run, ...(reason === undefined ? [] : [cell(reason)])].join(". ") || "nothing yet";
}

function statusOf(review: Review, at: number, repository: string): string {
  const { source, account, date, relation, relationAsWritten, paidAsWritten, commitAsWritten, read, ran, notCovered, time, tools, findings } = review;
  const facts: [string, string][] = [
    ["The issue", `[${source.replace("https://github.com/", "")}](${source}), opened by \`${account}\` on ${date}`],
    ["Relation to the author", inline(relation)],
    ...(sameWords(relation, relationAsWritten) ? [] : [["The same, as they wrote it", inline(relationAsWritten)] as [string, string]]),
    ["Paid for it", inline(paidAsWritten)],
    ["Commit read", inline(commitAsWritten)],
    ["What they read", inline(read || NOT_STATED)],
    ["What they ran", inline(ran || NOT_STATED)],
    ["What they did not cover", inline(notCovered)],
    ["Time spent", inline(time)],
    ["Tools", inline(tools)],
  ];
  const rows = findings.map((one) => [
    `${one.id}. ${cell(one.title)}`,
    `${cell(one.severity)}${one.ourSeverity === undefined ? "" : ` **Ours:** ${cell(one.ourSeverity.severity)}, because ${cell(one.ourSeverity.reason)}`}`,
    `${stateOf(one)}${one.commit === undefined ? "" : `, ${commitLink(repository, one.commit)}`}`,
    check(one),
  ]);
  return [
    `## ${heading(review, at)}`,
    facts.map(([what, said]) => `- **${what}:** ${said}`).join("\n"),
    `${countStates(findings)}.`,
    ...(rows.length === 0 ? [] : [table(["Finding", "Severity, as they wrote it", "State", "How to check it, or why"], rows)]),
  ].join("\n\n");
}

const securityTable = ({ source, findings }: Review, repository: string) =>
  table(
    ["Finding", "Where", "State", "Commit", "Test", "Issue"],
    findings.map((one) => [`${one.id}. ${cell(one.title)}`, cell(one.where), stateOf(one), one.commit === undefined ? "none" : commitLink(repository, one.commit), one.test === undefined ? "none" : code(one.test), `[#${source.split("/").at(-1)}](${source})`]),
  );

const isFixed = ({ state, confirmed }: ReviewFinding) => state === "fixed" || confirmed?.was === "fixed";

/**
 * The states as a page tells them. A finding that was fixed with a commit and that its reviewer then confirmed
 * has "confirmed by the reviewer" as its state: it is counted as fixed too, or the page would say that nothing was fixed.
 */
function statesForPage(findings: Review["findings"]): string {
  const alsoFixed = findings.filter((one) => one.state === CONFIRMED && Boolean(one.commit)).length;
  const text = countStates(findings, { [CONFIRMED]: "confirmed by them" });
  return alsoFixed === 0 ? text : text.replace(/: (\d+) fixed,/, (_, fixed: string) => `: ${Number(fixed) + alsoFixed} fixed,`);
}

function limitOf(review: Review, at: number, repository: string): string {
  const { name, source, relation, paid, commits, read, ran, readInShort, time, findings } = review;
  const sentence = (text: string) => inline(text).replace(/\.$/, "");
  const what = readInShort === undefined ? `What they ${read ? "read" : "ran"}, in their words: ${sentence(read || ran)}` : `What they read: ${sentence(readInShort)}`;
  const at7 = list(commits.map((commit) => commitLink(repository, commit)));
  const states = statesForPage(findings);
  return `[${inline(name)}](${source}) (${sentence(relation)}; ${paid ? "paid" : "not paid"}) looked at it from outside, at ${at7}. ${what}. Time, in their words: ${sentence(time)}. ${states} ([each one](docs/review-status.md#${anchor(heading(review, at))})).`;
}

/** One review beside the count of who used it: who, how many findings and their states, and no more than the record says. */
const useOf = (review: Review, at: number) =>
  `[${inline(review.name)}](${review.source}), ${statesForPage(review.findings)} ([each one](docs/review-status.md#${anchor(heading(review, at))}))`;

const block = (text: string) => (text === "" ? "" : `\n\n${text}\n\n`);

export function reviewFigures(reviews: readonly Review[], repository: string): Record<string, string> {
  const none = "No review from outside is recorded yet.";
  const fixed = reviews.flatMap((review) => review.findings.filter(isFixed).map((one) => [`${one.id}. ${cell(one.title)}`, commitLink(repository, one.commit!), `Fixed. Found by [${cell(review.name)}](${review.source})${one.confirmed === undefined ? "" : ", who confirmed it"}`]));
  return {
    "reviews-status": block(reviews.map((review, at) => statusOf(review, at, repository)).join("\n\n") || none),
    "reviews-tables": block(reviews.map((review, at) => `### ${heading(review, at)}\n\n${review.findings.length === 0 ? "No findings." : securityTable(review, repository)}`).join("\n\n") || none),
    "reviews-fixed": block(fixed.length === 0 ? "" : `Found from outside, and fixed:\n\n${table(["Problem", "Fixed in", "Status"], fixed)}`),
    "reviews-outside-use": reviews.length === 0 ? none : `${recordedReviews(reviews.length).replace(/^./, (first) => first.toUpperCase())}: ${reviews.map(useOf).join("; ")}.`,
    "reviews-limit": reviews.length === 0 ? "**Testnet, and no audit.** Nobody outside the project has audited it." : `**No audit.** ${reviews.map((review, at) => limitOf(review, at, repository)).join(" ")}`,
  };
}
