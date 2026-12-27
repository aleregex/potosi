// @vitest-environment node
import { describe, expect, it } from "vitest";
import { firstScreenFigures, oneTapSeconds, type Loan, type ThirdParty } from "../../scripts/lib/first-screen";
import { read } from "../../scripts/lib/readme-pages";
import { DEFAULT_PARAMS } from "../../lib/potosi/params";

const LINES = 60;
const readme = read("README.md");
const first = readme.split("\n").slice(0, LINES).join("\n");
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

describe("the first 60 lines", () => {
  it.each([
    ["why it is needed", ["market-largest-share", "market-lending", "february-lent", "february-worth"], ["docs/february.md"]],
    ["what a holder gains", [], ["docs/vault.md"]],
    ["what it costs", ["limit-fresh", "limit-aged", "fee-sell", "fee-redeem"], []],
    ["what it cannot prevent", [], ["docs/freeze.md", "docs/mainnet.md#prices"]],
    ["the limits", [], ["docs/simulated.md#testnet", "docs/security.md#open-findings", "docs/security.md#s-14", "docs/security.md#s-15"]],
    ["the trial", ["one-tap-limit", "loan-date", "loan-links", "loan-refused"], ["https://potosi-lemon.vercel.app/proof"]],
    ["the check", ["judge-time", "contracts-time"], ["JUDGE.md"]],
    ["where to look", ["tests-app", "tests-contracts", "mutants-caught", "mutants-viable", "mutants-pricing-caught", "mutants-pricing-viable"], ["docs/verification.md#mutation-testing"]],
    ["the market", ["market-total", "assets-total", "assets-left-out", "networks-stellar", "assets-as-is", "networks-total", "networks-source"], ["docs/market.md#ring-1-ustry", "docs/market.md#ring-2-the-same-network"]],
    ["adoption and earnings", ["earn-once"], ["docs/market.md#who-adopts-it", "docs/market.md#what-it-earns"]],
    ["why now", ["quote-working-share", "quote-working-share-source"], []],
    ["who has used it", ["accounts-date", "accounts-total", "accounts-ours", "accounts-cannot-tell", "accounts-not-ours"], []],
    ["whose code it is", ["first-commit", "third-party-packages", "third-party-contracts"], []],
  ])("hold %s", (_, figures, links) => {
    for (const figure of figures) expect(first).toContain(`<!-- figure:${figure} -->`);
    for (const link of links) expect(first).toContain(`](${link})`);
  });

  it("go from the description to the trial, the check, the table, the market and whose it is", () => {
    const marks = ["# Potosí", "market-lending", "https://potosi-lemon.vercel.app**", "```bash", "| Working product |", "| Innovation |", "| Market fit |", "| Code quality |", "figure:assets-total", "figure:earn-once", "figure:quote-working-share ", "figure:accounts-total", "figure:first-commit"];
    const places = marks.map((mark) => first.indexOf(mark));
    expect(places.every((place) => place >= 0)).toBe(true);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });

  it("show the install and the check in that order, and name only commands that exist", () => {
    const commands = [...first.matchAll(/^pnpm ([a-z0-9:-]+)( --[a-z-]+)?/gm)].map(([, name, option = ""]) => name + option);
    expect(commands).toEqual(["install", "judge", "judge --live", "demo", "proof"]);
    for (const [, name] of first.matchAll(/`pnpm ([a-z0-9:-]+)/g)) expect(Object.keys(manifest.scripts)).toContain(name);
  });

  it("keep the limit of the second ring beside its number", () => {
    const line = first.split("\n").find((one) => one.includes("figure:assets-as-is"))!;
    expect(line).toContain("figure:assets-largest");
    expect(line).toContain("one price feed");
  });

  it("give every paragraph, item and row a link or a command", () => {
    const [, ...blocks] = first.replace(/^```[\s\S]*?^```/gm, "").split("\n").filter((line) => line.trim() && !/^(#|\[!\[|<!-- figure:contracts|\|---|\| \| What)/.test(line));
    expect(blocks.length).toBeGreaterThan(15);
    // The first one left out is the description, which the rest confirms.
    expect(blocks.filter((line) => !/\]\([^)]+\)|`(pnpm|git) /.test(line))).toEqual([]);
  });

  it("hold no typed number", () => expect(typedDigits(first)).toEqual([]));

  it("would show one if they did", () => {
    expect(typedDigits("It took 2 seconds.")).toHaveLength(1);
    expect(typedDigits("up to 90% ([why](docs/a.md))")).toHaveLength(1);
    expect(typedDigits("S-14 is open")).toHaveLength(1);
    expect(typedDigits("[S-14](docs/security.md#s-13)")).toHaveLength(1);
    expect(typedDigits("Node 20")).toHaveLength(1);
    expect(typedDigits(`<!-- figure:a -->7<!-- /figure --> \`x 1\` [a](b2.md) https://a.b/3 ${NODE} [S-14](docs/security.md#s-14)`)).toEqual([]);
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
  const input = { loan, accounts: { recordedAt: 1_798_360_830, totals }, params: DEFAULT_PARAMS, thirdParty, judge: { ranAt: "2026-12-27T10:00:00Z", seconds: 2 }, contractsTime: { ranAt: "2026-12-27T10:00:00Z", seconds: 181, machine: "M, 8 cores" }, oneTapTest: "const PATH_LIMIT_MS = 90_000;" };

  it("come from the records", () => {
    const figures = firstScreenFigures(input);
    expect(figures).toMatchObject({
      "limit-fresh": "90%", "limit-aged": "80%", "judge-time": "2.0 seconds", "contracts-time": "4 minutes", "contracts-machine": "M, 8 cores", "reading-age": "2 hours", "pause-age": "96 hours", "judge-date": "27 December 2026", "one-tap-limit": "90 seconds",
      "loan-date": "27 December 2026", "accounts-total": "1,205", "accounts-not-ours": "0",
      "third-party-packages": "`a` 1.0.0 and 2.0.0 (MIT), `b` 3.0.0 (Apache-2.0)", "third-party-contracts": "C ([MIT](https://example.org))",
    });
    expect(figures["loan-refused"]).toContain("/tx/3333)");
    expect(figures["loan-links"]).not.toContain("3333");
  });

  it("are refused when a record lacks what they need", () => {
    expect(() => firstScreenFigures({ ...input, loan: { ...loan, transactions: [] } })).toThrow("no transaction called");
    expect(() => oneTapSeconds("")).toThrow("PATH_LIMIT_MS");
  });

  it("name every package the app and the contracts run on, with its version and licence", () => {
    const { packages } = JSON.parse(read("docs/evidence/third-party.json")) as ThirdParty;
    const names = (from: string) => packages.filter((one) => one.from === from);
    expect(names("npm").map(({ name }) => name).sort()).toEqual(Object.keys(manifest.dependencies).sort());
    for (const { name, version, licence } of names("npm")) expect(JSON.parse(read(`node_modules/${name}/package.json`))).toMatchObject({ version, license: licence });
    const crates = ["bond", "price", "ptsi", "test-oracle", "vault"].flatMap((crate) => {
      const section = /^\[dependencies\]\n([\s\S]*?)\n\n/m.exec(read(`contracts/${crate}/Cargo.toml`))![1];
      return [...section.matchAll(/^([a-z-]+) = "=([\d.]+)"$/gm)].map(([, name, version]) => `${name} ${version}`);
    });
    expect(names("crates.io").map(({ name, version }) => `${name} ${version}`).sort()).toEqual([...new Set(crates)].sort());
  });
});
