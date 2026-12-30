// @vitest-environment node
import { describe, expect, it } from "vitest";
import { firstScreenFigures, oneTapSeconds, type Loan, type ThirdParty } from "../../scripts/lib/first-screen";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { findings } from "../../scripts/lib/findings";
import { ANIMATION, IMAGES, MAX_ANIMATION_BYTES, MAX_PICTURE_BYTES, PICTURES } from "../../scripts/lib/readme-images";
import { read } from "../../scripts/lib/readme-pages";
import { LIVE_PARAMS } from "../../lib/potosi/params";

const readme = read("README.md");
/** Everything before this heading is prose for somebody who is deciding whether to go on. After it come reference tables and rules. */
const REFERENCE = "\n## Contracts on testnet\n";
const first = readme.slice(0, readme.indexOf(REFERENCE));
/** The text under the heading `name`, up to the next heading of the same level. */
const section = (name: string) => readme.split(/^## /m).find((part) => part.startsWith(`${name}\n`)) ?? "";
/** Pictures of the page, in order, with the text that describes each. */
const pictures = [...readme.matchAll(/!\[([^\]]*)\]\((docs\/img\/[^)]+)\)/g)].map(([, alt, path]) => ({ alt, path }));
const manifest = JSON.parse(read("package.json")) as { engines: { node: string }; dependencies: Record<string, string>; scripts: Record<string, string> };

/** "Node 22 or 24", from the engines of package.json: the only version that may be typed. */
const NODE = `Node ${[...manifest.engines.node.matchAll(/\^(\d+)\./g)].map(([, major]) => major).join(" or ")}`;

/**
 * The digits of `text` that nobody generated. These may hold digits:
 *   - a figure, between its markers;
 *   - a command or a name in code, inline or in a fence;
 *   - a web address, and the target of a link;
 *   - the Node versions, exactly as package.json has them;
 *   - the number of a finding, only as a link to that finding in docs/security.md.
 */
function typedDigits(text: string): string[] {
  const left = text
    .replace(/<!-- figure:([a-z-]+) -->[\s\S]*?<!-- \/figure -->/g, "")
    // An open figure that goes on after the last line.
    .replace(/<!-- figure:[a-z-]+ -->[\s\S]*$/, "")
    .replace(/^```[\s\S]*?^```/gm, "")
    .replace(/`[^`\n]+`/g, "")
    .replace(/\[S-(\d+)\]\(docs\/security\.md#s-\1\)/g, "")
    .replace(/\]\([^)\s]+\)/g, "]")
    .replace(/https:\/\/[^\s*)]+/g, "")
    .replaceAll(NODE, "");
  return left.split("\n").filter((line) => /\p{N}/u.test(line));
}

/**
 * Words about grading an entry or about who grades it, in any use. The command
 * `pnpm judge` and the page JUDGE.md may be named, "basis points" is a unit, and
 * link targets and the names of figures are not read. Nothing else is let through.
 */
function scoringWords(text: string): string[] {
  const left = text.replace(/<!-- figure:[a-z-]+ -->/g, "").replace(/\bbasis points?\b/g, "").replace(/\[JUDGE\.md\]\(JUDGE\.md\)/g, "").replace(/\bpnpm judge\b/g, "").replace(/\]\([^)\s]+\)/g, "]");
  return left.match(/\b(?:scor(?:e|es|ed|ing)|rat(?:e|es|ed|ing|ings)|judg(?:e|es|ed|ing|ment|ments)|review(?:er|ers)|award(?:s|ed|ing)?|grad(?:e|es|ed|ing)|rank(?:s|ed|ing)?|evaluat(?:e|es|ed|ing|or|ors|ion)|jury|points|hackathon|LLMs?|AI|language models?)\b/gi) ?? [];
}

describe("the page before its reference part", () => {
  it.each([
    ["How it works", [], ["#the-rules"]],
    ["What is here", ["built-screens", "one-tap-limit", "built-contracts", "attacks-recorded", "judge-checks", "claims", "tests-app", "tests-contracts", "property-tests-count", "mutants-price", "mutants-vault", "mutants-pricing", "coverage-lines", "coverage-app", "built-compiled", "mainnet-steps"], ["docs/verification.md#mutation-testing", "#contracts-on-testnet"]],
    ["Why it matters", ["february-lent", "february-worth", "february-price-pushed", "quote-working-share", "quote-working-share-source", "market-lending"], ["docs/february.md", "docs/february.md#what-it-does-not-show"]],
    ["Limits today", ["findings-open", "findings-levels", "fee-redeem", "reading-age", "freshness-now", "freshness-before", "freshness-before-age", "accounts-date", "accounts-total", "accounts-ours", "accounts-cannot-tell", "accounts-not-ours", "testers-named"], ["docs/freeze.md", "docs/mainnet.md#prices", "docs/simulated.md#testnet", "docs/mainnet.md#keys", "docs/release.md", "docs/freshness.md", "docs/evidence/release-rehearsal.txt", "#open-findings", "docs/security.md#open-findings", "docs/security.md#s-14", "docs/security.md#s-15", "docs/security.md#s-18"]],
    ["Try it", ["site-state", "loan-date", "loan-links", "loan-refused"], ["https://potosi-lemon.vercel.app/proof"]],
    ["Check it", ["judge-time", "contracts-time"], ["JUDGE.md"]],
    ["Where to look", ["mutants-caught", "mutants-viable", "mutants-pricing-caught", "mutants-pricing-viable"], ["docs/verification.md#mutation-testing", "docs/market.md#the-evidence-against-us"]],
    ["Market", ["selling-sizes", "selling-usdc", "selling-most-usdc", "terms-max", "terms-liquidates", "terms-supplied", "terms-borrowed", "ptsi-floor", "earn-example", "earn-as-is", "earn-as-is-adopted", "earn-percent", "market-total", "market-largest-share", "market-reachable", "assets-total", "assets-left-out", "networks-stellar", "assets-as-is", "networks-total", "networks-source", "fee-sell", "earn-once", "first-commit", "third-party-packages", "third-party-contracts"], ["docs/market.md#selling-instead", "docs/market.md#the-lending-market-that-exists", "docs/market.md#the-evidence-against-us", "docs/market.md#ring-1-ustry", "docs/market.md#ring-2-the-same-network", "docs/market.md#who-adopts-it", "docs/market.md#what-it-earns"]],
  ])("holds its figures and links under %s", (name, figures, links) => {
    const text = section(name);
    expect(first).toContain(`\n## ${name}\n`);
    for (const figure of figures) expect(text).toContain(`<!-- figure:${figure} -->`);
    for (const link of links) expect(text).toContain(`](${link})`);
  });

  it("goes from the description to the pictures, the trial, the check, the table, why, how it works, what is built, the market and only then the limits", () => {
    const marks = ["# Potosí", "https://potosi-lemon.vercel.app**", `](${IMAGES}/${ANIMATION})`, `](${IMAGES}/phone-enter.png)`, "\n## Try it\n", "figure:loan-links", "\n## Check it\n", "```bash", "\n## Where to look\n", "| Working product |", "| Innovation |", "| Market fit |", "| Code quality |", "\n## Why it matters\n", "\n## How it works\n", "```mermaid", "\n## What is here\n", "\n## Market\n", "figure:assets-as-is", "figure:selling-sizes", "| Sell it on", "**The evidence against:**", "figure:earn-once", "figure:first-commit", "\n## Limits today\n"];
    const places = marks.map((mark) => first.indexOf(mark));
    expect(places.every((place) => place >= 0)).toBe(true);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });

  it("has the description, the live link, the trial, the check and the table in its first 60 lines", () => {
    const lines = readme.split("\n").slice(0, 60);
    const opening = lines.join("\n");
    for (const mark of ["**Potosí puts tokenized Treasury bonds to work", "**https://potosi-lemon.vercel.app**", section("Try it"), section("Check it"), section("Where to look")]) {
      expect(mark).not.toBe("");
      expect(opening).toContain(mark.trimEnd());
    }
  });

  it("states no limit in its first 60 lines, only that the link is testnet and test money, with the way to the limits", () => {
    const opening = readme.split("\n").slice(0, 60).join("\n");
    for (const word of ["testnet", "test money", "](#limits-today)"]) expect(opening).toContain(word);
    expect(opening).not.toMatch(/\]\(docs\/security\.md|\bno audit|not audited|\bstolen\b|not finished|does not show|could not|cannot\b|\bnobody\b/i);
  });

  it("keeps the limits together, in five lines at most, each with its detail in docs/", () => {
    const lines = section("Limits today").split("\n").slice(1).filter((line) => line.trim());
    expect(lines.length).toBeLessThanOrEqual(5);
    for (const line of lines) expect(line).toMatch(/^- \*\*.*\]\(docs\/[a-z-]+\.md/);
  });

  it("states every open finding of docs/security.md, and none that is fixed", () => {
    const all = findings(read("docs/security.md"));
    expect(all.length).toBeGreaterThan(0);
    const listed = readme.slice(readme.indexOf("\n### Open findings\n"));
    for (const { id, finding, state } of all) expect(listed.includes(`| [${id}](docs/security.md#${id.toLowerCase()}) |`) && listed.includes(`| ${finding} |`), id).toBe(state !== "fixed");
  });

  it("gives figures and not a verdict on the product", () => {
    expect(readme).not.toMatch(/often that is better|demand is not proven|demand may|almost nobody|is narrow\b/i);
  });

  it("keeps beside each figure what qualifies it", () => {
    const line = (figure: string) => first.split("\n").filter((one) => one.includes(`<!-- figure:${figure} -->`));
    for (const one of line("earn-once")) expect(one).toMatch(/Nothing on a loan that is opened and paid back.*once a year through both.*Assumed, not measured:.*figure:earn-percent/);
    for (const one of line("february-lent")) expect(one).toContain("docs/february.md");
    expect(section("Market")).toMatch(/with no interest and no lender.*figure:fee-redeem.*figure:ptsi-floor/);
  });

  it("shows the install and the check in that order, and names only commands that exist", () => {
    const commands = [...first.matchAll(/^pnpm ([a-z0-9:-]+)( --[a-z-]+)?/gm)].map(([, name, option = ""]) => name + option);
    expect(commands).toEqual(["install", "judge", "judge --live", "demo", "proof"]);
    for (const [, name] of first.matchAll(/`pnpm ([a-z0-9:-]+)/g)) expect(Object.keys(manifest.scripts)).toContain(name);
  });

  it("keeps the limit of the second ring beside its number", () => {
    const line = first.split("\n").find((one) => one.includes("figure:assets-as-is"))!;
    expect(line).toContain("figure:assets-largest");
    expect(line).toContain("one price feed");
  });

  it("gives every paragraph, item and row a link or a command", () => {
    const lines = first.replace(/^```[\s\S]*?^```/gm, "").split("\n").filter((line) => line.trim());
    // The heads of tables confirm nothing: their rows do. A line that ends in a colon only opens the list under it.
    const heads = new Set(lines.filter((_, at) => /^\|---/.test(lines[at + 1] ?? "")));
    const [, ...blocks] = lines.filter((line) => !heads.has(line) && !/^(#|\[!\[|\|---|<!-- \/figure -->$)/.test(line) && !line.endsWith(":**"));
    expect(blocks.length).toBeGreaterThan(45);
    // The first one left out is the description, which the rest confirms.
    expect(blocks.filter((line) => !/\]\([^)]+\)|`(pnpm|git) /.test(line))).toEqual([]);
  });

  it("holds no typed number, and neither does the rest of the page", () => expect(typedDigits(readme)).toEqual([]));

  it("would show one if it did", () => {
    expect(typedDigits("It took 2 seconds.")).toHaveLength(1);
    expect(typedDigits("up to 90% ([why](docs/a.md))")).toHaveLength(1);
    expect(typedDigits("S-14 is open")).toHaveLength(1);
    expect(typedDigits("[S-14](docs/security.md#s-13)")).toHaveLength(1);
    expect(typedDigits("Node 20")).toHaveLength(1);
    expect(typedDigits(`<!-- figure:a -->7<!-- /figure --> \`x 1\` [a](b2.md) https://a.b/3 ${NODE} [S-14](docs/security.md#s-14)`)).toEqual([]);
  });
});

describe("the pictures", () => {
  it("are the ones pnpm readme:shots takes, all of them on the page", () => {
    const taken = [ANIMATION, ...Object.keys(PICTURES)].sort();
    expect(readdirSync(IMAGES).sort()).toEqual(taken);
    expect(pictures.map(({ path }) => path).sort()).toEqual(taken.map((name) => `${IMAGES}/${name}`));
  });

  it("are light, and what their names say", () => {
    for (const { path } of pictures) {
      expect(existsSync(path)).toBe(true);
      const animation = path.endsWith(".gif");
      expect(statSync(path).size, path).toBeLessThan(animation ? MAX_ANIMATION_BYTES : MAX_PICTURE_BYTES);
      expect(readFileSync(path).subarray(0, 4).toString("latin1"), path).toBe(animation ? "GIF8" : "\x89PNG");
    }
  });

  it("are described, and the page says that they are of the simulated app", () => {
    for (const { alt } of pictures) expect(alt.split(" ").length).toBeGreaterThan(8);
    expect(first).toContain("The simulated app");
  });
});

describe("the whole page", () => {
  it("says nothing about scoring", () => expect(scoringWords(readme)).toEqual([]));

  it("would be caught if it did", () => {
    expect(scoringWords("Reviewers should rate this and award full points.")).toHaveLength(4);
    expect(scoringWords("The judge should see [this](a.md)")).toEqual(["judge"]);
    expect(scoringWords("`pnpm judge --live`, [JUDGE.md](JUDGE.md)")).toEqual([]);
  });

  it("hides no text", () => {
    const comments = readme.match(/<!--[\s\S]*?-->/g) ?? [];
    expect(comments.filter((one) => !/^<!-- (figure:[a-z-]+|\/figure) -->$/.test(one))).toEqual([]);
    expect(readme.match(/[\p{Cf}\p{Co}\u115f\u1160\u3164]|<(?!!--)[a-z][^>]*>|&[a-z#0-9]+;/giu)).toBeNull();
  });
});

describe("the figures", () => {
  const loan: Loan = { recordedAt: "", transactions: ["faucet", "deposit", "mint", "refused", "repay", "withdraw"].map((name, at) => ({ name, hash: `${at}`.repeat(4), closedAt: 1_798_357_155 })) };
  const totals = { accounts: 1_205, ours: 3, cannotTell: 1_202, notOurs: 0 } as never;
  const thirdParty: ThirdParty = {
    readOn: "2026-12-27",
    packages: [
      { name: "a", version: "1.0.0", licence: "MIT", from: "crates.io" },
      { name: "a", version: "2.0.0", licence: "MIT", from: "crates.io" },
      { name: "b", version: "3.0.0", licence: "Apache-2.0", from: "npm" },
    ],
    contracts: [{ name: "C", licence: "MIT", url: "https://example.org" }],
  };
  const input = { loan, accounts: { recordedAt: 1_798_360_830, totals }, testers: 0, params: LIVE_PARAMS, thirdParty, judge: { ranAt: "2026-12-27T10:00:00Z", seconds: 2, checks: 10 }, contractsTime: { ranAt: "2026-12-27T10:00:00Z", seconds: 181, machine: "M, 8 cores" }, oneTapTest: "const PATH_LIMIT_MS = 90_000;" };

  it("come from the records", () => {
    const figures = firstScreenFigures(input);
    expect(figures).toMatchObject({
      "limit-fresh": "90%", "limit-aged": "80%", "judge-time": "2.0 seconds", "contracts-time": "4 minutes", "contracts-machine": "M, 8 cores", "reading-age": "12 hours", "pause-age": "96 hours", "aged-age": "72 hours", "close-line": "92%", "redeem-line": "80%", "ptsi-floor": "0.996", "judge-date": "27 December 2026", "one-tap-limit": "90 seconds",
      "loan-date": "27 December 2026", "accounts-total": "1,205", "accounts-not-ours": "0",
      "third-party-packages": "`a` 1.0.0 and 2.0.0 (MIT), `b` 3.0.0 (Apache-2.0)", "third-party-contracts": "C ([MIT](https://example.org))",
    });
    expect(figures["loan-refused"]).toContain("/tx/3333)");
    expect(figures["loan-links"]).not.toContain("3333");
  });

  it.each([
    [0, "no tester is named yet"],
    [1, "one tester is named"],
    [12, "12 testers are named"],
  ])("say how many testers are named: %s", (testers, said) => expect(firstScreenFigures({ ...input, testers })["testers-named"]).toBe(said));

  it("are refused when a record lacks what they need", () => {
    expect(() => firstScreenFigures({ ...input, loan: { ...loan, transactions: [] } })).toThrow("no transaction called");
    expect(() => oneTapSeconds("")).toThrow("PATH_LIMIT_MS");
  });

  it("name every package the app and the contracts run on, with its version and licence", () => {
    const { packages } = JSON.parse(read("docs/evidence/third-party.json")) as ThirdParty;
    const names = (from: string) => packages.filter((one) => one.from === from);
    expect(names("npm").map(({ name }) => name).sort()).toEqual(Object.keys(manifest.dependencies).sort());
    for (const { name, version, licence } of names("npm")) expect(JSON.parse(read(`node_modules/${name}/package.json`))).toMatchObject({ version, license: licence });
    const crates = ["bond", "desk", "price", "ptsi", "test-oracle", "vault"].flatMap((crate) => {
      const section = /^\[dependencies\]\n([\s\S]*?)\n\n/m.exec(read(`contracts/${crate}/Cargo.toml`))![1];
      return [...section.matchAll(/^([a-z-]+) = "=([\d.]+)"$/gm)].map(([, name, version]) => `${name} ${version}`);
    });
    expect(names("crates.io").map(({ name, version }) => `${name} ${version}`).sort()).toEqual([...new Set(crates)].sort());
  });
});
