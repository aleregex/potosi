/**
 * What the front page should say and whether it does. README.md is written whole
 * from TEMPLATE; the pages in PAGES keep their figures between markers. Here is
 * each figure worked out from its source file, every relative link, and whether tests were added since
 * they were counted. Used by `pnpm readme:figures` and `pnpm judge`. No network.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseTesters, type AccountsRecord } from "../../lib/potosi/accounts.ts";
import { LIVE_PARAMS } from "../../lib/potosi/params.ts";
import { analyse, figures as accrualFigures } from "./accrual.ts";
import { readHistory } from "./accrual-main.ts";
import { builtFigures } from "./built.ts";
import { freshnessFigures } from "./freshness-main.ts";
import { parseClaims } from "./claims.ts";
import type { MarketAssets } from "./market-assets.ts";
import { marketFiguresText, type LendingTerms, type Quote } from "./market-page.ts";
import { roundTripFigures, ROUND_TRIPS_FILE, type SavedRecord } from "./round-trips-record.ts";
import { sellingFigures, type SellingRecord } from "./market-selling.ts";
import type { MarketFigures } from "./market.ts";
import { COVERAGE_FILE, type CoverageRecord } from "./coverage.ts";
import { firstScreenFigures, videoLink, type ContractsTime, type JudgeRun, type Loan, type ThirdParty, type Video } from "./first-screen.ts";
import { attacksInSource, siteFigures, type SiteRecord } from "./live-site.ts";
import { findingFigures } from "./findings.ts";
import { LOCAL_RATES, localRateFigures, type LocalRates } from "./local-rates.ts";
import { MAINNET_PATH, mainnetPathFigures, type PathStep } from "./mainnet-path.ts";
import { MUTATION_FILE, type MutationRecord } from "./mutation.ts";
import { PEG_RUN, pegRunFigures } from "./peg-run.ts";
import { filesIn } from "./paths.ts";
import { propertyTable, rustProperties, typescriptProperties, type PropertyTest } from "./property-tests.ts";
import { qualityFigures } from "./quality-page.ts";
import { reviewFigures } from "./reviews-page.ts";
import { REVIEWS_FILE, type Review } from "./reviews.ts";
import { TESTERS_FILE } from "./testers.ts";
import { anchors, declaredTests, fill, firstDifference, grouped, longDate, millions, relativeLinks, render, shownFigures, type Shown } from "./readme.ts";

export const ROOT = fileURLToPath(new URL("../..", import.meta.url));
export const README = "README.md";
/** README.md with a name such as {{claims}} where each figure goes. Its links are those of README.md, from the root. */
export const TEMPLATE = "docs/templates/README.template.md";
/** The pages with figures between markers. */
export const PAGES = ["JUDGE.md", "docs/market.md", "docs/february.md", "docs/verification.md", "docs/running.md", "docs/security.md", "docs/review-status.md"];
const LINKED = [README, ...PAGES, "docs/several-bonds.md", "docs/vault.md"];
const SNIPPET = "examples/spend-without-selling.tsx";
export const COUNTS = "docs/evidence/test-counts.json";
export const JUDGE_RUN = "docs/evidence/judge-run.json";
export const SITE = "docs/evidence/live-site.json";
const VIDEO = "docs/templates/video.json";
export const BREAK_IT_SCREEN = "app/break-it/break-it-screen.tsx";
export const CONTRACTS_TIME = "docs/evidence/contract-tests-time.json";
const EXPLORER = "https://stellar.expert/explorer/testnet/contract";

export const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

export interface Counts {
  countedAt: string;
  /** Tests that passed. A table of cases counts once per case. */
  passed: { app: number; contracts: number };
  /** Tests written in the sources when they were counted. */
  declared: { app: number; contracts: number };
}

export function declared(): Counts["declared"] {
  const count = (patterns: string[], language: "ts" | "rust") =>
    filesIn(ROOT, patterns).reduce((sum, path) => sum + declaredTests(read(path), language), 0);
  return {
    // The files vitest.config.mts includes.
    app: count(["{lib,services}/**/*.test.ts", "app/**/*.test.tsx", "tests/unit/**/*.test.{ts,tsx}"], "ts"),
    contracts: count(["contracts/{bond,desk,price,ptsi,test-oracle,vault}/{src,tests}/**/*.rs"], "rust"),
  };
}

/** Every property test in the sources. `prng` is the generator of the app's tests. */
export function propertyTests(): PropertyTest[] {
  const files = (pattern: string) => filesIn(ROOT, pattern);
  return [
    ...files("contracts/*/src/**/*.rs").flatMap((file) => rustProperties(file, read(file))),
    ...files("{lib,services,app,tests/unit}/**/*.test.{ts,tsx}").flatMap((file) => (/^import .*\bprng\b.* from /m.test(read(file)) ? typescriptProperties(file, read(file)) : [])),
  ];
}

/** Pages of the app: the screens of the first path, without the four beside it (three show records, one is the settings), and those behind "Advanced". */
function screens(): { first: number; advanced: number } {
  const pages = filesIn(ROOT, "app/[[]lang]/**/page.tsx");
  const within = (group: string) => pages.filter((path) => path.includes(`/(${group})/`));
  return { first: within("first").filter((path) => !/\/(proof|accounts|movements|settings)\/page\.tsx$/.test(path)).length, advanced: within("advanced").length };
}

/** The contracts of deployments/testnet.json as a table. */
function contractTable(): string {
  interface Deployed {
    contractId: string;
  }
  const deployed = JSON.parse(read("deployments/testnet.json")) as {
    bond: Deployed;
    price: Deployed;
    ptsi: Deployed;
    vault: Deployed;
    desk: Deployed & { usdc: Deployed };
    markets: { soroswap: { pair: string }; blend: { pool: string } };
  };
  const rows: [string, string][] = [
    ["Vault: holds the bonds, issues the dollars", deployed.vault.contractId],
    ["PTSI: the dollars", deployed.ptsi.contractId],
    ["Price: official value, accrual, limits", deployed.price.contractId],
    ["Bond: our test bond, TBOND", deployed.bond.contractId],
    ["Desk: a stand-in for the bond's issuer, sells TBOND for test USDC", deployed.desk.contractId],
    ["The desk's test USDC, TUSDC: a token of ours, not Circle's", deployed.desk.usdc.contractId],
    ["PTSI/USDC pool on Soroswap", deployed.markets.soroswap.pair],
    ["PTSI and USDC lending pool on Blend", deployed.markets.blend.pool],
  ];
  const lines = rows.map(([name, id]) => `| ${name} | [\`${id}\`](${EXPLORER}/${id}) |`);
  return `\n\n| Contract on testnet | ID |\n|---|---|\n${lines.join("\n")}\n\n`;
}

/** The date of the first commit, or null without git or in a copy without the full history. */
function firstCommit(): string | null {
  const git = (...args: string[]) => spawnSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  if (git("rev-parse", "--is-shallow-repository").stdout?.trim() !== "false") return null;
  const log = git("log", "--max-parents=0", "--format=%as");
  return log.status === 0 ? log.stdout.trim().split("\n").sort()[0] : null;
}

/** Every figure by name. `first-commit` is missing when git cannot tell. */
export function collect(): Record<string, string> {
  const market = JSON.parse(read("docs/evidence/market-figure.json")) as { readAt: string; dollars: MarketFigures };
  const { total, swap, lending, largestAccount, secondAccount, otherAccounts, otherHolders, elsewhere } = market.dollars;
  const assets = JSON.parse(read("docs/evidence/market-assets.json")) as MarketAssets;
  const { quotes, terms } = JSON.parse(read("docs/evidence/market-sources.json")) as { quotes: Quote[]; terms: LendingTerms };
  const mutation = JSON.parse(read(MUTATION_FILE)) as MutationRecord;
  const coverage = JSON.parse(read(COVERAGE_FILE)) as CoverageRecord;
  const judge = JSON.parse(read(JUDGE_RUN)) as JudgeRun;
  const properties = propertyTests();
  const february = JSON.parse(read("docs/evidence/february-2026.json")) as {
    expected: { naiveLent: string; bondsWorth: string };
    facts: { id: string; value: string; at?: string }[];
  };
  const fact = (id: string) => february.facts.find((one) => one.id === id)!;
  const wholeDollars = (units: string) => `$${grouped(Number(BigInt(units) / 10_000_000n))}`;
  const selling = JSON.parse(read("docs/evidence/market-selling.json")) as SellingRecord;
  const accrual = accrualFigures(analyse(readHistory(read("docs/evidence/accrual-history.json")).points));
  const counts = JSON.parse(read(COUNTS)) as Counts;
  // Rounded up, because the page says "at most".
  const bps = (milli: string) => (Math.ceil(Number(milli) / 10) / 100).toFixed(2);
  const share = (part: number) => `${Math.round((part / total) * 100)}%`;
  const first = firstCommit();
  return {
    claims: String(parseClaims(read("docs/claims.json")).claims.length),
    "tests-app": grouped(counts.passed.app),
    "tests-contracts": grouped(counts.passed.contracts),
    "market-date": longDate(market.readAt),
    "market-total": millions(total),
    "market-swap": millions(swap),
    "market-lending": `$${grouped(lending)}`,
    "market-largest-share": share(largestAccount),
    "market-swap-share": share(swap),
    "market-total-exact": grouped(total),
    "market-swap-exact": grouped(swap),
    "market-lending-exact": grouped(lending),
    "market-largest-exact": grouped(largestAccount),
    "market-second-exact": grouped(secondAccount),
    "market-others-exact": grouped(otherAccounts),
    "market-others-count": grouped(otherHolders),
    "market-elsewhere-exact": grouped(elsewhere),
    "accrual-updates": accrual.intervals,
    "accrual-above": accrual.overshoots,
    "accrual-falls": accrual.falls,
    "accrual-worst": bps(accrual.worstSingleMilliBps),
    "accrual-worst-silence": bps(accrual.worstAnySilenceMilliBps),
    "accrual-oldest": `${accrual.oldestHours} hours`,
    "accrual-lowest-limit": `${Number(accrual.lowestLimitBps) / 100}%`,
    "accrual-below-top": `${accrual.belowTopPercent}%`,
    "accrual-first": longDate(accrual.first),
    "accrual-last": longDate(accrual.last),
    contracts: contractTable(),
    video: videoLink(JSON.parse(read(VIDEO)) as Video),
    ...marketFiguresText(assets, quotes, terms),
    ...sellingFigures(selling),
    ...localRateFigures(JSON.parse(read(LOCAL_RATES)) as LocalRates, { value: fact("official-value").value, at: fact("official-value").at! }, { value: selling.official, at: selling.readAt }),
    ...mainnetPathFigures(JSON.parse(read(MAINNET_PATH)) as { steps: PathStep[] }),
    ...roundTripFigures(JSON.parse(read(ROUND_TRIPS_FILE)) as SavedRecord),
    ...pegRunFigures(read(PEG_RUN)),
    ...findingFigures(read("docs/security.md")),
    ...reviewFigures(JSON.parse(read(REVIEWS_FILE)) as Review[], (JSON.parse(read("package.json")) as { repository: string }).repository),
    ...freshnessFigures(),
    ...qualityFigures(mutation, coverage),
    ...builtFigures({
      deployed: JSON.parse(read("deployments/testnet.json")),
      compiled: filesIn(ROOT, "deployments/wasm/*.wasm").length,
      screens: screens(),
      judgeChecks: judge.checks,
      properties: properties.length,
      mutation,
      coverage,
      rehearsal: read("docs/evidence/mainnet-rehearsal.txt"),
      attacks: (JSON.parse(read("docs/evidence/break-it.json")) as { attacks: { status: string }[] }).attacks,
    }),
    "property-tests": propertyTable(properties),
    "february-date": longDate(fact("loan-1").at!),
    "february-price-before": `$${Number(fact("reading-0010").value).toFixed(2)}`,
    "february-price-pushed": `$${Number(fact("reading-0020").value).toFixed(2)}`,
    "february-lent": wholeDollars(february.expected.naiveLent),
    "february-worth": wholeDollars(february.expected.bondsWorth),
    "february-reported-high": `$${fact("reported-loss-1").value} million`,
    "february-reported-low": `$${fact("reported-loss-2").value} million`,
    "february-reported-frozen": `$${fact("reported-frozen").value} million`,
    ...siteFigures(JSON.parse(read(SITE)) as SiteRecord, attacksInSource(read(BREAK_IT_SCREEN))),
    ...firstScreenFigures({
      loan: JSON.parse(read("docs/evidence/judge-loan.json")) as Loan,
      accounts: JSON.parse(read("docs/evidence/accounts.json")) as AccountsRecord,
      testers: parseTesters(JSON.parse(read(TESTERS_FILE))).length,
      params: LIVE_PARAMS,
      thirdParty: JSON.parse(read("docs/evidence/third-party.json")) as ThirdParty,
      judge,
      contractsTime: JSON.parse(read(CONTRACTS_TIME)) as ContractsTime,
      oneTapTest: read("tests/e2e/one-tap.spec.ts"),
    }),
    snippet: `\n\n\`\`\`tsx\n${read(SNIPPET)}\`\`\`\n\n`,
    ...(first ? { "first-commit": longDate(first) } : {}),
  };
}

function brokenLinks(path: string): string[] {
  const page = read(path);
  return relativeLinks(page).flatMap((target) => {
    const [file, hash] = target.split("#");
    const full = file ? resolve(ROOT, dirname(path), file) : join(ROOT, path);
    if (relative(ROOT, full).startsWith("..") || !existsSync(full)) return [`${path}: ${target} does not exist`];
    if (!hash || statSync(full).isDirectory()) return [];
    return anchors(readFileSync(full, "utf8")).has(hash) ? [] : [`${path}: ${target} has no such heading`];
  });
}

export const allBrokenLinks = () => LINKED.flatMap(brokenLinks);

/** How many relative links `path` has. */
export const linkCount = (path: string) => relativeLinks(read(path)).length;

/** The figures, with the date of the first commit as README.md has it when git cannot tell: without the full history it is left as it is. */
function withFirstCommit(figures: Record<string, string>): Record<string, string> {
  if (Object.hasOwn(figures, "first-commit")) return figures;
  const before = /([^{}\n]{1,40})\{\{first-commit\}\}/.exec(read(TEMPLATE))?.[1];
  const page = read(README);
  const at = before === undefined ? -1 : page.indexOf(before);
  const kept = at < 0 ? undefined : /^\d{1,2} [A-Z][a-z]+ \d{4}/.exec(page.slice(at + before!.length))?.[0];
  if (kept === undefined) throw new Error("the date of the first commit needs the full git history: README.md does not have it either");
  return { ...figures, "first-commit": kept };
}

/** The page as its sources would have it. */
export const filled = (path: string, figures: Record<string, string>): string =>
  path === README ? render(read(TEMPLATE), withFirstCommit(figures)) : fill(read(path), figures);

/** Every figure of a page: what it shows, and what its source gives. */
export function figuresOn(path: string, figures: Record<string, string>): Shown[] {
  const page = read(path);
  if (path === README) return shownFigures(read(TEMPLATE), page, withFirstCommit(figures));
  const right = filled(path, figures);
  return [...page.matchAll(/<!-- figure:([a-z-]+) -->/g)].map(([, name]) => ({ name, shown: shown(page, name), right: shown(right, name) }));
}

/** Why README.md is not what the template and the records give, or null when it is, byte for byte. */
export function readmeDifference(figures: Record<string, string>): string | null {
  const found = firstDifference(read(README), filled(README, figures));
  return found && `${README}: ${found}. Change ${TEMPLATE} and not ${README}, then run pnpm readme:figures`;
}

/** What stands in `page` for the figure `name`. */
export function shown(page: string, name: string): string {
  const found = new RegExp(`<!-- figure:${name} -->([\\s\\S]*?)<!-- /figure -->`).exec(page)?.[1];
  if (found === undefined) throw new Error(`the page has no figure called "${name}"`);
  return found;
}

/** Suites with more or fewer tests than when they were counted. */
export function miscounted(): string[] {
  const recorded = (JSON.parse(read(COUNTS)) as Counts).declared;
  const now = declared();
  return (["app", "contracts"] as const)
    .filter((suite) => recorded[suite] !== now[suite])
    .map((suite) => `${suite}: ${now[suite]} tests are written, ${recorded[suite]} when they were counted. Run pnpm readme:figures --update`);
}
