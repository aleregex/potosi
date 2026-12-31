// @vitest-environment node
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { repository } from "@/package.json";
import { fill, relativeLinks } from "../../scripts/lib/readme";
import { confirmations, parseReview } from "../../scripts/lib/review-issue";
import { CONFIRMED, countStates, readReview, recheckReviews, reviewProblems, withReview, withSeverity, withState, type Review } from "../../scripts/lib/reviews";
import { inline, reviewFigures } from "../../scripts/lib/reviews-page";

/** The first review, as its author wrote it on GitHub. */
const BODY = readFileSync("tests/unit/outside-review.fixture.md", "utf8");
const SOURCE = `${repository}/issues/1`;
const AUTHOR = "dexalien";
const READ = "3adf8349d8b740bd8c13cbe48c3b7a3d5e0bc9dc";
const EARLIER = "448ce39dc38fae9b5c333bd944daccde7687c389";
const FIX = "a".repeat(40);
const NAMED = { name: "dexalien", relation: "friend of the author, not part of the project" };
const NOW = "2027-01-10T00:00:00.000Z";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

interface Said {
  login?: string;
  body: string;
  at?: string;
}

/** GitHub with issue 1 and its comments, a hundred to a page. */
function github({ body = BODY, login = AUTHOR, association = "NONE", comments = [] as Said[], status = 200 } = {}) {
  const fetched = vi.fn(async (address: string, init: { headers: Record<string, string> }) => {
    void init;
    const url = new URL(address);
    if (status !== 200) return new Response("{}", { status });
    if (url.pathname === "/repos/aleregex/potosi/issues/1") return Response.json({ html_url: SOURCE, user: { login }, created_at: "2026-12-31T01:02:03Z", author_association: association, body });
    if (url.pathname !== "/repos/aleregex/potosi/issues/1/comments") return new Response("{}", { status: 404 });
    const page = Number(url.searchParams.get("page"));
    const replies = comments.map((one, at) => ({ html_url: `${SOURCE}#issuecomment-${at + 1}`, user: { login: one.login ?? AUTHOR }, created_at: one.at ?? "2027-01-05T00:00:00Z", body: one.body }));
    return Response.json(replies.slice((page - 1) * 100, page * 100));
  });
  vi.stubGlobal("fetch", fetched);
  return fetched;
}

const resolve = (hash: string) => [READ, EARLIER].find((whole) => whole.startsWith(hash)) ?? null;
const repo = { file: (path: string) => (path === "tests/unit/a.test.ts" ? 'it("closes it", () => {});' : null), merged: (hash: string) => (FIX.startsWith(hash) ? FIX : null) };
const FIXED = { commit: "aaaaaaa", test: "tests/unit/a.test.ts::closes it", command: "pnpm exec vitest run tests/unit/a.test.ts" };

async function recorded(body = BODY): Promise<Review[]> {
  github({ body });
  const { issue, written } = await readReview(SOURCE, repository);
  return withReview([], issue, written, NAMED, resolve);
}
const fixed = async (id = "R1-1") => withState(await recorded(), id, "fixed", FIXED, repo, NOW);
const without = (label: string) => BODY.split("\n").filter((line) => !line.startsWith(`- **${label}`)).join("\n");

describe("a complete issue", () => {
  it("gives the ten findings, in the reviewer's words", async () => {
    const [review] = await recorded();
    expect(review).toMatchObject({ source: SOURCE, account: AUTHOR, name: "dexalien", paid: false, paidAsWritten: "no.", commits: [READ, EARLIER], date: "2026-12-31" });
    expect(review.time).toBe("about an hour and a quarter of work by the AI agent, on 30 December 2026, the use of the site included.");
    expect(review.tools).toMatch(/^Claude Code/);
    expect(review.findings.map(({ id }) => id)).toEqual(Array.from({ length: 10 }, (_, at) => `R1-${at + 1}`));
    expect(review.findings.map(({ severity }) => severity.split(".")[0])).toEqual(["Medium", "Medium", ...Array(4).fill("Low"), ...Array(4).fill("Informational")]);
    for (const { title, severity, where, state } of review.findings) {
      expect(BODY).toContain(`. ${title}\n`);
      expect(BODY).toContain(`** ${severity}\n`);
      expect(BODY).toContain(`** ${where}\n`);
      expect(state).toBe("open");
    }
    expect(reviewProblems([review], repository, repo)).toEqual([]);
  });

  it("is read with sections in bold, Windows line endings and headings without a number", () => {
    const other = BODY.replace(/^## (Scope|About me|Findings)$/gm, "**$1**").replace(/^### \d+\. /gm, "### ").replaceAll("\n", "\r\n");
    expect(parseReview(SOURCE, other)).toEqual(parseReview(SOURCE, BODY));
  });

  it("may have found nothing, if it says so", () => {
    const upTo = BODY.slice(0, BODY.indexOf("## Findings"));
    expect(parseReview(SOURCE, `${upTo}## Findings\n\nNone.\n`).findings).toEqual([]);
    expect(() => parseReview(SOURCE, `${upTo}## Findings\n\nThe sponsor can be drained.\n`)).toThrow("no heading of the third level");
  });

  it("is asked for without a token, or with the one of the caller, and says nothing of who asks", async () => {
    const plain = github();
    await readReview(SOURCE, repository);
    expect(plain.mock.calls).toEqual([["https://api.github.com/repos/aleregex/potosi/issues/1", expect.objectContaining({ headers: { accept: "application/vnd.github+json" } })]]);
    const signed = github();
    await readReview(SOURCE, repository, "a-token");
    expect(signed.mock.calls[0][1].headers.authorization).toBe("Bearer a-token");
    vi.stubEnv("POTOSI_GITHUB_API_URL", "https://example.org");
    const elsewhere = github();
    await readReview(SOURCE, repository, "a-token");
    expect(elsewhere.mock.calls[0][1].headers).not.toHaveProperty("authorization");
  });
});

describe("an issue that is refused", () => {
  it.each([
    ["Commit read", "it does not name the commit read"],
    ["What I did not cover", "it does not say what was not covered"],
    ["Time spent", "it does not say how long it took"],
    ["Relation to the author", "it does not state the relation to the author"],
    ["Paid for this review", "whether they were paid"],
    ["I agree to be named", "it does not agree to be named, and how"],
    ["Severity, and what", "finding 1: it has no severity"],
    ["Where", "finding 1: it does not say where"],
  ])("lacks %s", (label, says) => expect(() => parseReview(SOURCE, without(label))).toThrow(says));

  it("lacks both what was read and what was run, and one of them is enough", () => {
    expect(parseReview(SOURCE, without("What I read")).read).toBe("");
    expect(() => parseReview(SOURCE, without("What I r"))).toThrow("it does not say what was read or run");
  });

  it.each([
    ["**Paid for this review (yes or no):** no.", "**Paid for this review (yes or no):** nothing to say", "whether they were paid"],
    ["as:** dexalien", "as:** <your name>", "does not agree to be named"],
    ["as:** dexalien", "as:** no, thanks", "does not agree to be named"],
    ["### 3. ", "### 4. ", "finding 3: it is numbered 4"],
    ["## Findings", "## What I found", 'no section "Findings"'],
    ["## About me", "## Scope", 'two sections called "scope"'],
    ["### 1. Twenty", "### 1. <!-- /figure -->Twenty", "a page would hide"],
  ])("has %s as %s", (from, to, says) => expect(() => parseReview(SOURCE, BODY.replace(from, to))).toThrow(says));

  it("is by the owner, by somebody of the project or by nobody", async () => {
    github({ login: "AleRegex" });
    await expect(readReview(SOURCE, repository)).rejects.toThrow("who owns the repository");
    github({ association: "COLLABORATOR" });
    await expect(readReview(SOURCE, repository)).rejects.toThrow("who is part of the project");
    github({ login: "" });
    await expect(readReview(SOURCE, repository)).rejects.toThrow("no author any more");
  });

  it("is of another repository, names an unknown commit or another name, or is there already", async () => {
    await expect(readReview("https://github.com/somebody/else/issues/1", repository)).rejects.toThrow("is not the address of an issue of");
    github();
    const { issue, written } = await readReview(SOURCE, repository);
    expect(() => withReview([], issue, written, NAMED, () => null)).toThrow(`no commit ${READ}`);
    expect(() => withReview([], issue, written, { ...NAMED, name: "Somebody" }, resolve)).toThrow('agreed to be named as "dexalien"');
    const once = withReview([], issue, written, NAMED, resolve);
    expect(() => withReview(once, issue, written, NAMED, resolve)).toThrow("already recorded");
  });
});

describe("a state", () => {
  it("is fixed with its whole commit, a test that is there and its command", async () => {
    const [{ findings }] = await fixed();
    expect(findings[0]).toMatchObject({ state: "fixed", ...FIXED, commit: FIX });
    expect(countStates(findings)).toBe("10 findings: 1 fixed, 0 confirmed by the reviewer, 0 accepted, 9 open");
  });

  it.each([
    ["fixed", {}, "needs the commit that fixed it; fixed needs its test; fixed needs the command"],
    ["fixed", { ...FIXED, commit: "bbbbbbb" }, "has no commit bbbbbbb"],
    ["fixed", { ...FIXED, test: "tests/unit/b.test.ts::closes it" }, "there is no file tests/unit/b.test.ts"],
    ["fixed", { ...FIXED, test: "tests/unit/a.test.ts::another" }, 'has no test called "another"'],
    ["fixed", { ...FIXED, test: "../a.test.ts::closes it" }, "there is no file"],
    ["accepted", {}, "accepted needs the reason"],
    ["not true", {}, "not true needs the reason"],
    [CONFIRMED, {}, "only a comment of the reviewer"],
    ["done", {}, "is not a state"],
  ])("is refused: %s with %j", async (state, answer, says) => {
    const list = await recorded();
    expect(() => withState(list, "R1-1", state, answer, repo, NOW)).toThrow(says);
  });

  it("is of a finding that is recorded, and leaves the reviewer's severity as it was", async () => {
    const list = await recorded();
    expect(() => withState(list, "R2-1", "open", {}, repo, NOW)).toThrow("no recorded finding is called R2-1");
    const [before] = list[0].findings;
    expect(withSeverity(list, "R1-1", "Low", "one instance only")[0].findings[0]).toEqual({ ...before, ourSeverity: { severity: "Low", reason: "one instance only" } });
  });

  it("is caught when it was written by hand and does not hold", async () => {
    const [review] = await fixed();
    const change = (finding: object) => reviewProblems([{ ...review, findings: [{ ...review.findings[0], ...finding }] }], repository, repo).join();
    expect(change({})).toBe("");
    expect(change({ test: "tests/unit/gone.test.ts::x" })).toContain("R1-1: there is no file tests/unit/gone.test.ts");
    expect(change({ state: CONFIRMED })).toContain("it must have it");
    expect(change({ id: "R1-9" })).toContain("R1-9 stands where R1-1 goes");
    expect(reviewProblems([{ ...review, time: "" }], repository, repo).join()).toContain("lacks time");
    expect(reviewProblems([{ ...review, account: "aleregex" }], repository, repo).join()).toContain("owns the repository");
    expect(reviewProblems([review, review], repository, repo).join()).toContain("recorded twice");
  });
});

describe("what confirms a finding", () => {
  const says = (body: string, login = AUTHOR) => confirmations(AUTHOR, [{ url: "c", login, createdAt: NOW, body }]);
  const ids = (body: string) => says(body).confirmed.map(({ id }) => id);

  it.each([
    ["R1-2 confirmed", ["R1-2"]],
    ["- **R1-2:** Confirmed, thanks!", ["R1-2"]],
    ["Confirmed: R1-1, R1-2 and r1-3.", ["R1-1", "R1-2", "R1-3"]],
    ["R1-1 confirmed\nR1-2 still wrong", ["R1-1"]],
  ])("%j", (body, found) => expect(ids(body)).toEqual(found));

  it.each(["R1-2 is not confirmed", "R1-1 confirmed, R1-2 still wrong", "R1-2 confirmed?", "R1-2 unconfirmed", "R1-2 fixed", "All confirmed", "> R1-2 confirmed", "```\nR1-2 confirmed\n```", 'R1-2: answer "confirmed", or tell us'])("not %j", (body) => expect(ids(body)).toEqual([]));

  it("is never what somebody else wrote, and a line that comes close is shown to a person", () => {
    expect(says("R1-2 confirmed", "aleregex")).toEqual({ confirmed: [], unclear: [] });
    expect(says("R1-2 is not confirmed").unclear.join()).toContain("among other words");
  });
});

describe("reading an issue again", () => {
  it("takes in the author's confirmation of an answer, and nobody else's", async () => {
    const list = await fixed();
    github({ comments: [{ login: "a-stranger", body: "R1-1 confirmed" }] });
    expect(await recheckReviews(list, repository)).toEqual({ reviews: list, problems: [], unread: [], newly: [], look: [] });
    github({ comments: [{ login: "a-stranger", body: "hello" }, { body: "R1-1 confirmed" }] });
    const { reviews, newly } = await recheckReviews(list, repository);
    expect(newly).toEqual(["R1-1"]);
    expect(reviews[0].findings[0]).toMatchObject({ state: CONFIRMED, commit: FIX, confirmed: { comment: `${SOURCE}#issuecomment-2`, was: "fixed" } });
    expect(reviewProblems(reviews, repository, repo)).toEqual([]);
    expect(await recheckReviews(reviews, repository)).toMatchObject({ problems: [], newly: [] });
    github();
    expect((await recheckReviews(reviews, repository)).problems.join()).toContain("no longer confirms it");
  });

  it("finds the confirmation after a hundred comments", async () => {
    const list = await fixed();
    github({ comments: [...Array.from({ length: 100 }, () => ({ body: "a note" })), { body: "R1-1 confirmed" }] });
    expect((await recheckReviews(list, repository)).newly).toEqual(["R1-1"]);
  });

  it("does not take an open finding as confirmed, nor an old comment for one opened again", async () => {
    const comments = [{ body: "R1-1 confirmed", at: "2027-01-05T00:00:00Z" }];
    const list = await recorded();
    github({ comments });
    expect(await recheckReviews(list, repository)).toMatchObject({ reviews: list, newly: [], look: [expect.stringContaining('recorded as "open"')] });
    const again = withState(withState(await fixed(), "R1-1", "open", {}, repo, NOW), "R1-1", "fixed", FIXED, repo, NOW);
    github({ comments });
    expect((await recheckReviews(again, repository)).newly).toEqual([]);
    github({ comments: [...comments, { body: "R1-1 confirmed", at: "2027-01-11T00:00:00Z" }] });
    expect((await recheckReviews(again, repository)).newly).toEqual(["R1-1"]);
  });

  it.each([
    ["a title", "### 7. A minimal loan", "### 7. A tiny loan", 'the title of R1-7 was "A minimal loan leaves a debt the app shows as $0.00" and the issue now says "A tiny loan'],
    ["a severity", "Medium. Nothing: no account", "High. Nothing: no account", "the severity of R1-1 was"],
    ["the time", "about an hour and a quarter", "about a week", "the time spent was"],
    ["the payment", "no):** no.", "no):** yes.", "whether they were paid was"],
    ["a finding", "## Checked, nothing found", "### 11. One more\n\n- **Severity:** Low\n- **Where:** here\n\n## Checked", 'one more finding: "One more"'],
  ])("says that %s was edited", async (_, from, to, says) => {
    const list = await recorded();
    github({ body: BODY.replace(from, to) });
    const { problems, reviews } = await recheckReviews(list, repository);
    expect(problems).toEqual([expect.stringContaining(says)]);
    expect(reviews).toEqual(list);
  });

  it("does not blame the record when GitHub is silent", async () => {
    const list = await recorded();
    github({ status: 403 });
    expect(await recheckReviews(list, repository)).toMatchObject({ reviews: list, problems: [], unread: [expect.stringContaining("answered 403")] });
  });
});

describe("the pages", () => {
  it("say what they said before the first review", () => {
    const figures = reviewFigures([], repository);
    expect(figures["reviews-limit"]).toBe("**Testnet, and no audit.** Nobody outside the project has audited it.");
    expect(figures["reviews-fixed"]).toBe("");
    expect(figures["reviews-outside-use"]).toBe("No review from outside is recorded yet.");
    for (const name of ["reviews-status", "reviews-tables"]) expect(figures[name]).toContain("No review from outside is recorded yet.");
  });

  it("name who, what, at which commit, how long and the count, and call no review an audit", async () => {
    const figures = reviewFigures(await fixed(), repository);
    const limit = figures["reviews-limit"];
    expect(limit).toMatch(/^\*\*No audit\.\*\* \[dexalien\]\(/);
    for (const part of [SOURCE, "`3adf834`", "`448ce39`", "not paid", "about an hour and a quarter of work by the AI agent", "10 findings: 1 fixed, 0 confirmed by them, 0 accepted, 9 open", "docs/review-status.md#r1-dexalien"]) expect(limit).toContain(part);
    expect(limit).not.toContain("\n");
    expect(figures["reviews-outside-use"]).toBe(`One review from outside is recorded: [dexalien](${SOURCE}), 10 findings: 1 fixed, 0 confirmed by them, 0 accepted, 9 open ([each one](docs/review-status.md#r1-dexalien)).`);
    expect(Object.values(figures).join().match(/audit\w*/gi)).toEqual(["audit"]);
    expect(reviewFigures([{ ...(await recorded())[0], readInShort: "the vault" }], repository)["reviews-limit"]).toContain("What they read: the vault.");
  });

  it("have a row for each finding, with its state, commit and test, and the fixed one among the fixed", async () => {
    const figures = reviewFigures(await fixed("R1-2"), repository);
    for (const name of ["reviews-status", "reviews-tables"]) expect(figures[name].match(/^\| R1-\d+\. /gm)).toHaveLength(10);
    expect(figures["reviews-tables"]).toMatch(/^\| R1-2\. .* \| fixed \| \[`aaaaaaa`\].* \| `tests\/unit\/a\.test\.ts::closes it` \| \[#1\]/m);
    expect(figures["reviews-status"]).toContain("`pnpm exec vitest run tests/unit/a.test.ts` runs `tests/unit/a.test.ts::closes it`");
    expect(figures["reviews-fixed"].match(/^\| R1-/gm)).toHaveLength(1);
  });

  it("show the words of an issue as text and nothing else", async () => {
    const title = "[Click](https://evil.example) <b>me</b> | now";
    const list = await recorded(BODY.replace("A passkey account cannot use the emergency exit", title));
    expect(list[0].findings[2].title).toBe(title);
    const page = reviewFigures(list, repository)["reviews-tables"];
    expect(page).toContain("| R1-3. \\[Click\\]\\(https://evil.example) \\<b>me\\</b> \\| now |");
    expect(inline("`a[0]` b[0]\n c")).toBe("`a[0]` b\\[0\\] c");
    expect(inline("\\[a](b)")).toBe("\\\\\\[a\\]\\(b)");
    expect(relativeLinks(inline("[a](b.md)"))).toEqual([]);
    expect(fill("<!-- figure:reviews-tables --><!-- /figure -->", { "reviews-tables": page })).toContain("R1-10");
  });
});
