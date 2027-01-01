// @vitest-environment node
import { describe, expect, it } from "vitest";
import { firstScreenFigures, oneTapSeconds, videoLink, type Loan, type ThirdParty } from "../../scripts/lib/first-screen";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { findings } from "../../scripts/lib/findings";
import { ANIMATION, IMAGES, MAX_ANIMATION_BYTES, MAX_PICTURE_BYTES, PICTURES } from "../../scripts/lib/readme-images";
import { shownFigures } from "../../scripts/lib/readme";
import { read, TEMPLATE } from "../../scripts/lib/readme-pages";
import { LIVE_PARAMS } from "../../lib/potosi/params";
import { en } from "../../lib/i18n/en";

const readme = read("README.md");
/** Where README.md is written: the same page, with a name such as {{claims}} where each figure goes. */
const template = read(TEMPLATE);
/** Everything before this heading is prose for somebody who is deciding whether to go on. After it come the commands and the licence. */
const REFERENCE = "\n## How to run\n";
const first = readme.slice(0, readme.indexOf(REFERENCE));
const firstOfTemplate = template.slice(0, template.indexOf(REFERENCE));
/** The text of `page` under the heading `name`, up to the next heading of the same level. */
const under = (page: string, name: string) => page.split(/^##+ /m).find((part) => part.startsWith(`${name}\n`)) ?? "";
const section = (name: string) => under(readme, name);
/** Pictures of the page, in order, with the text that describes each. */
const pictures = [...readme.matchAll(/!\[([^\]]*)\]\((docs\/img\/[^)]+)\)/g)].map(([, alt, path]) => ({ alt, path }));
const manifest = JSON.parse(read("package.json")) as { engines: { node: string }; dependencies: Record<string, string>; scripts: Record<string, string> };

/** "Node 22 or 24", from the engines of package.json: the only version that may be typed. */
const NODE = `Node ${[...manifest.engines.node.matchAll(/\^(\d+)\./g)].map(([, major]) => major).join(" or ")}`;

/**
 * The digits of the template that nobody generated. README.md is the template with
 * its figures, which `pnpm readme:figures --check` and `pnpm judge` hold it to. These may hold digits:
 *   - the name of a figure, in its place;
 *   - a command or a name in code, inline or in a fence;
 *   - a web address, and the target of a link;
 *   - the Node versions, exactly as package.json has them;
 *   - the number of a finding, only as a link to that finding in docs/security.md.
 */
function typedDigits(text: string): string[] {
  const left = text
    .replace(/\{\{[a-z-]+\}\}/g, "")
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
 * link targets and the names of figures in the template are not read. Nothing else is let through.
 */
function scoringWords(text: string): string[] {
  const left = text.replace(/\{\{[a-z-]+\}\}/g, "").replace(/\bbasis points?\b/g, "").replace(/\[JUDGE\.md\]\(JUDGE\.md\)/g, "").replace(/\bpnpm judge\b/g, "").replace(/\]\([^)\s]+\)/g, "]");
  return left.match(/\b(?:scor(?:e|es|ed|ing)|rat(?:e|es|ed|ing|ings)|judg(?:e|es|ed|ing|ment|ments)|review(?:er|ers)|award(?:s|ed|ing)?|grad(?:e|es|ed|ing)|rank(?:s|ed|ing)?|evaluat(?:e|es|ed|ing|or|ors|ion)|jury|points|hackathon|LLMs?|AI|language models?)\b/gi) ?? [];
}

describe("the page before its reference part", () => {
  it.each([
    ["Who it is for", ["accounts-total", "accounts-date", "accounts-not-ours", "testers-named", "fee-sell", "fee-redeem", "reviews-outside-use"], ["docs/simulated.md#testnet", "docs/vault.md#how-it-works", "docs/market.md#who-adopts-it", "docs/market.md#what-it-earns"]],
    ["Try it", ["site-state", "loan-date", "loan-links", "loan-refused"], ["https://potosi-lemon.vercel.app/proof"]],
    ["Check it", ["judge-time", "contracts-time", "judge-checks", "claims", "tests-app", "tests-contracts", "mutants-caught", "mutants-viable"], ["JUDGE.md", "docs/verification.md#mutation-testing"]],
    ["What is different here", ["february-lent", "february-worth", "february-price-pushed", "limit-fresh", "limit-aged", "accrual-worst", "accrual-worst-silence"], ["docs/february.md", "docs/february.md#what-it-does-not-show", "docs/vault.md#when-the-price-gets-old", "docs/accrual.md"]],
    ["What holds PTSI near a dollar", ["fee-redeem", "ptsi-floor", "peg-date", "peg-steps"], ["docs/markets.md#why-the-price-returns-to-1", "docs/evidence/markets-demo.txt", "docs/markets.md#what-this-shows-and-what-it-does-not"]],
    ["What works on testnet today", ["built-screens", "one-tap-limit", "built-contracts", "attacks-recorded"], ["docs/running.md#what-is-deployed-on-testnet", "docs/simulated.md", "docs/verification.md#what-is-built-and-what-checks-it"]],
    ["Limits today", ["terms-supplied", "terms-borrowed", "market-lending", "findings-open", "findings-levels", "findings-links", "fee-redeem", "reading-age", "freshness-now", "freshness-before", "freshness-before-age", "accounts-date", "accounts-total", "accounts-ours", "accounts-cannot-tell", "accounts-not-ours", "testers-named"], ["docs/market.md#the-evidence-against-us", "docs/market.md#what-it-earns", "docs/entry.md#signing-in-through-pollar", "docs/freeze.md", "docs/mainnet.md#prices", "docs/simulated.md#testnet", "docs/mainnet.md#keys", "docs/release.md", "docs/freshness.md", "docs/evidence/release-rehearsal.txt", "docs/security.md#open-findings", "docs/security.md#s-14", "docs/security.md#s-15", "docs/security.md#s-18"]],
    ["What is not finished", ["close-line", "mainnet-steps"], ["docs/running.md#what-is-not-finished", "docs/security.md#not-defended-and-accepted", "docs/security.md#shown-on-testnet"]],
    ["Licence", ["first-commit", "third-party-packages", "third-party-contracts"], ["LICENSE"]],
  ])("holds its figures and links under %s", (name, figures, links) => {
    expect(template).toContain(`\n## ${name}\n`);
    for (const figure of figures) expect(under(template, name)).toContain(`{{${figure}}}`);
    for (const link of links) expect(section(name)).toContain(`](${link})`);
  });

  // What README.md said at length before it was cut, on the page that says it now.
  it.each([
    ["docs/verification.md", "What is built, and what checks it", ["built-screens", "one-tap-limit", "built-contracts", "attacks-recorded", "judge-checks", "claims", "tests-app", "tests-contracts", "property-tests-count", "mutants-price", "mutants-vault", "mutants-pricing", "coverage-lines", "coverage-app", "built-compiled", "mainnet-steps"], ["#mutation-testing", "running.md#what-is-deployed-on-testnet"]],
    ["JUDGE.md", "Where to look", ["mutants-caught", "mutants-viable", "mutants-pricing-caught", "mutants-pricing-viable"], ["docs/verification.md#mutation-testing", "docs/market.md#the-evidence-against-us"]],
    ["docs/market.md", "Why now", ["february-lent", "february-worth", "quote-working-share", "quote-working-share-source"], ["february.md"]],
    ["docs/market.md", "Ring 1: USTRY", ["market-lending-exact", "market-largest-share", "market-reachable"], []],
    ["docs/market.md", "What a holder who needs dollars can do", ["selling-usdc", "selling-most-usdc", "terms-max", "terms-liquidates", "ptsi-floor", "fee-redeem"], ["#the-lending-market-that-exists"]],
    ["docs/market.md", "Selling instead", ["selling-table"], []],
    ["docs/market.md", "The lending market that exists", ["terms-supplied", "terms-borrowed"], []],
    ["docs/market.md", "Ring 2: the same network", ["assets-left-out", "networks-stellar", "assets-as-is"], []],
    ["docs/market.md", "The market: how much, what it earns, who adopts it", ["market-total", "assets-total", "networks-total"], []],
    ["docs/market.md", "Ring 3: every network", ["networks-source"], []],
    ["docs/market.md", "What it earns", ["earn-example", "earn-rings", "earn-percent", "fee-sell", "earn-once"], ["#ring-2-the-same-network"]],
    ["docs/running.md", "What is deployed on testnet", ["contracts"], ["release.md#the-contracts-before"]],
  ])("%s holds the figures and links under %s", (path, name, figures, links) => {
    const text = path === "docs/market.md" && name.startsWith("The market:") ? read(path).split(/^## /m)[0] : under(read(path), name);
    expect(text).not.toBe("");
    for (const figure of figures) expect(text).toContain(`<!-- figure:${figure} -->`);
    for (const link of links) expect(text).toContain(`](${link})`);
  });

  it("goes from the description to the pictures, who it is for, the trial, the check, what is different, what works and only then the limits, with the evidence against among them", () => {
    const marks = ["# Potosí", "https://potosi-lemon.vercel.app**", `](${IMAGES}/${ANIMATION})`, `](${IMAGES}/phone-enter.png)`, "\n## Who it is for\n", "\n## Try it\n", "{{loan-links}}", "\n## Check it\n", "```bash", "\n## What is different here\n", "{{february-lent}}", "\n## What works on testnet today\n", "\n## Limits today\n", "{{terms-borrowed}}", "\n## What is not finished\n"];
    const places = marks.map((mark) => firstOfTemplate.indexOf(mark));
    expect(places.every((place) => place >= 0)).toBe(true);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });

  it("has the description, the live link, the trial, the check and what is different in its first 72 lines", () => {
    const lines = readme.split("\n").slice(0, 72);
    const opening = lines.join("\n");
    for (const mark of ["**Potosí puts tokenized Treasury bonds to work", "**https://potosi-lemon.vercel.app**", section("Try it"), section("Check it"), section("What is different here")]) {
      expect(mark).not.toBe("");
      expect(opening).toContain(mark.trimEnd());
    }
  });

  it("names the buttons of the way in as the screens do, in the order they are pressed", () => {
    const trial = section("Try it");
    const names = [en.enter.begin, en.login.without, en.login.google, en.login.wallet, en.login.passkey].map((name) => trial.indexOf(`**${name}**`));
    expect(names.every((place) => place >= 0)).toBe(true);
    expect(names).toEqual([...names].sort((a, b) => a - b));
  });

  it("states no limit in its first 72 lines, only that the link is testnet and test money, with the way to the limits", () => {
    const opening = readme.split("\n").slice(0, 72).join("\n");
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
    // The link leads to what it is, its severity and its state. A fixed one may be named in the text, and not in the list.
    const listed = /\]\(docs\/security\.md#open-findings\)\): (.*?)\. /.exec(section("Limits today"))![1];
    for (const { id, state } of all) expect(listed.includes(`[${id}](docs/security.md#${id.toLowerCase()})`), id).toBe(state !== "fixed");
  });

  it("gives figures and not a verdict on the product", () => {
    expect(readme).not.toMatch(/often that is better|demand is not proven|demand may|almost nobody|is narrow\b/i);
  });

  it("keeps beside each figure what qualifies it, here and where it was moved", () => {
    const lines = (page: string, mark: string) => page.split("\n").filter((one) => one.includes(mark));
    const market = read("docs/market.md");
    expect(lines(template, "{{february-lent}}")).toHaveLength(1);
    for (const one of lines(template, "{{february-lent}}")) expect(one).toContain("docs/february.md");
    for (const one of lines(template, "docs/market.md#what-it-earns")) expect(one).toMatch(/nothing on a loan that is opened and paid back/);
    expect(under(market, "What it earns")).toMatch(/Three assumptions, none of them measured:[\s\S]*figure:earn-percent[\s\S]*a loan that is opened and paid back: it earns nothing\. One turn a year is <!-- figure:earn-once -->/);
    expect(under(market, "What a holder who needs dollars can do")).toMatch(/with no interest and no lender.*figure:fee-redeem.*figure:ptsi-floor/);
  });

  it("shows the install and the check in that order, and names only commands that exist", () => {
    const commands = [...first.matchAll(/^pnpm ([a-z0-9:-]+)( --[a-z-]+)?/gm)].map(([, name, option = ""]) => name + option);
    expect(commands).toEqual(["install", "judge", "judge --live", "demo", "proof"]);
    for (const [, name] of first.matchAll(/`pnpm ([a-z0-9:-]+)/g)) expect(Object.keys(manifest.scripts)).toContain(name);
  });

  it("keeps the limit of the second ring beside its number", () => {
    const shown = template.split("\n").filter((one) => one.includes("{{assets-as-is}}"));
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatch(/\{\{assets-as-is\}\}[^;]*\{\{assets-one-feed\}\}[^;]*one price feed, which no bond of the app uses yet \(\[the sizes\]\(docs\/market\.md#ring-2-the-same-network\)\)/);
    const market = read("docs/market.md");
    expect(under(market, "Ring 2: the same network")).toMatch(/figure:assets-as-is[\s\S]*USDY has one, so it needs the rules of the next point[\s\S]*figure:limit-one-feed[\s\S]*no bond of the app uses them/);
    const line = under(market, "What it earns").split("\n").find((one) => one.includes("figure:assets-largest-share"))!;
    expect(line).toContain("figure:assets-largest -->");
    expect(line).toContain("one price feed");
  });

  it("gives every paragraph, item and row a link or a command", () => {
    const lines = first.replace(/^```[\s\S]*?^```/gm, "").split("\n").filter((line) => line.trim());
    // The heads of tables confirm nothing: their rows do. A line that ends in a colon only opens the list under it.
    const heads = new Set(lines.filter((_, at) => /^\|---/.test(lines[at + 1] ?? "")));
    const [, ...blocks] = lines.filter((line) => !heads.has(line) && !/^(#|\[!\[|\|---)/.test(line) && !line.endsWith(":**"));
    expect(blocks.length).toBeGreaterThan(35);
    // The first one left out is the description, which the rest confirms.
    expect(blocks.filter((line) => !/\]\([^)]+\)|`(pnpm|git) /.test(line))).toEqual([]);
  });

  it("links the video beside the live link once there is one, and says nothing before", () => {
    expect(firstOfTemplate.split("\n").find((line) => line.startsWith("**https://potosi-lemon.vercel.app**"))).toMatch(/\{\{video\}\}$/);
    expect(videoLink({ url: null })).toBe("");
    expect(videoLink({ url: "https://example.com/watch?v=a" })).toBe(" [Watch the video](https://example.com/watch?v=a).");
    for (const url of ["", "http://example.com", "example.com", "https://example.com/a) b"]) expect(() => videoLink({ url })).toThrow("video.json");
  });

  it("holds no typed number, and neither does the rest of the page", () => expect(typedDigits(template)).toEqual([]));

  it("would show one if it did", () => {
    expect(typedDigits("It took 2 seconds.")).toHaveLength(1);
    expect(typedDigits("up to 90% ([why](docs/a.md))")).toHaveLength(1);
    expect(typedDigits("S-14 is open")).toHaveLength(1);
    expect(typedDigits("[S-14](docs/security.md#s-13)")).toHaveLength(1);
    expect(typedDigits("Node 20")).toHaveLength(1);
    expect(typedDigits(`{{a}} \`x 1\` [a](b2.md) https://a.b/3 ${NODE} [S-14](docs/security.md#s-14)`)).toEqual([]);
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
  it("says nothing about scoring, apart from what people from outside wrote of their own reading", () => {
    const quoted = shownFigures(template, readme, {}).find(({ name }) => name === "reviews-limit")!.shown;
    expect(quoted).not.toBe("");
    expect([...scoringWords(readme.replace(quoted, "")), ...scoringWords(template)]).toEqual([]);
  });

  it("would be caught if it did", () => {
    expect(scoringWords("Reviewers should rate this and award full points.")).toHaveLength(4);
    expect(scoringWords("The judge should see [this](a.md)")).toEqual(["judge"]);
    expect(scoringWords("`pnpm judge --live`, [JUDGE.md](JUDGE.md)")).toEqual([]);
  });

  it("hides no text", () => {
    for (const page of [readme, template]) expect(page).not.toMatch(/<!--|-->/);
    expect(`${readme}${template}`.match(/[\p{Cf}\p{Co}\u115f\u1160\u3164]|<(?!!--)[a-z][^>]*>|&[a-z#0-9]+;/giu)).toBeNull();
  });
});

describe("the template", () => {
  it("is the only place where the page is written, which its last line says", () => {
    const last = readme.trimEnd().split("\n").at(-1)!;
    expect(last).toContain("`pnpm readme:figures`");
    expect(last).toContain(`](${TEMPLATE})`);
    expect(template.trimEnd().endsWith(last)).toBe(true);
    expect(readme).not.toMatch(/\{\{|\}\}/);
  });

  it("gives every word of the page that is not a figure", () => {
    const names = [...template.matchAll(/\{\{([a-z-]+)\}\}/g)].map(([, name]) => name);
    const shown = shownFigures(template, readme, {});
    expect(shown.map(({ name }) => name)).toEqual(names);
    let at = 0;
    expect(template.replace(/\{\{[a-z-]+\}\}/g, () => shown[at++].shown)).toBe(readme);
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
