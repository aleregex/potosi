/**
 * Writes the figures of README.md and docs/market.md from their sources, so
 * that no number there is typed by hand. A figure stands between
 * `<!-- figure:name -->` and `<!-- /figure -->`.
 *
 * Usage: pnpm readme:figures [--check | --update]
 *
 *   (nothing)  fill the figures in
 *   --check    change nothing; fail if a figure is out of date, a relative link
 *              is broken or tests were added or removed since they were counted
 *   --update   first run the app's and the contracts' tests and record how many
 *              passed in docs/evidence/test-counts.json; needs cargo
 *
 * Exit status: 0 when the pages are right, 1 when they are not, 2 on an error.
 */
import { spawnSync } from "node:child_process";
import { existsSync, globSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import "./lib/keeper-resolve.ts";
import { parseClaims } from "./lib/claims.ts";
import type { MarketAssets } from "./lib/market-assets.ts";
import { marketFiguresText, type Quote } from "./lib/market-page.ts";
import type { MarketFigures } from "./lib/market.ts";
import {
  anchors,
  contractTests,
  declaredTests,
  fill,
  grouped,
  longDate,
  millions,
  relativeLinks,
} from "./lib/readme.ts";

// After the hook above, which lets lib/potosi load.
const { analyse, figures: accrualFigures } = await import("./lib/accrual.ts");
const { readHistory } = await import("./lib/accrual-main.ts");

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PAGES = ["README.md", "docs/market.md"];
const LINKED = [...PAGES, "docs/running.md", "docs/several-bonds.md"];
const SNIPPET = "examples/spend-without-selling.tsx";
const COUNTS = "docs/evidence/test-counts.json";
const EXPLORER = "https://stellar.expert/explorer/testnet/contract";

const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

interface Counts {
  countedAt: string;
  /** Tests that passed. A table of cases counts once per case. */
  passed: { app: number; contracts: number };
  /** Tests written in the sources when they were counted. */
  declared: { app: number; contracts: number };
}

function run(program: string, args: string[], show: boolean): string {
  const result = spawnSync(program, args, {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 1 << 28,
    stdio: ["ignore", "pipe", show ? "inherit" : "pipe"],
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${program} ${args.join(" ")} failed:\n${result.stdout.slice(-2000)}`);
  }
  return result.stdout;
}

function declared(): Counts["declared"] {
  const count = (patterns: string[], language: "ts" | "rust") =>
    globSync(patterns, { cwd: ROOT, exclude: (name) => /(^|\/)(target|node_modules)$/.test(String(name)) })
      .reduce((sum, path) => sum + declaredTests(read(path), language), 0);
  return {
    // The files vitest.config.mts includes.
    app: count(["{lib,services}/**/*.test.ts", "app/**/*.test.tsx", "tests/unit/**/*.test.{ts,tsx}"], "ts"),
    contracts: count(["contracts/{bond,price,ptsi,test-oracle,vault}/{src,tests}/**/*.rs"], "rust"),
  };
}

function countTests(): Counts {
  const dir = mkdtempSync(join(tmpdir(), "potosi-tests-"));
  try {
    const report = join(dir, "vitest.json");
    console.log("running the app's tests");
    run("pnpm", ["exec", "vitest", "run", "--reporter=json", `--outputFile=${report}`], true);
    const app = (JSON.parse(readFileSync(report, "utf8")) as { numPassedTests: number }).numPassedTests;
    console.log("running the contracts' tests");
    const contracts = contractTests(run("bash", ["scripts/check-contracts.sh", "--tests-only"], true));
    return { countedAt: new Date().toISOString(), passed: { app, contracts }, declared: declared() };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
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
    markets: { soroswap: { pair: string }; blend: { pool: string } };
  };
  const rows: [string, string][] = [
    ["Vault: holds the bonds, issues the dollars", deployed.vault.contractId],
    ["PTSI: the dollars", deployed.ptsi.contractId],
    ["Price: official value, accrual, limits", deployed.price.contractId],
    ["Bond: our test bond, TBOND", deployed.bond.contractId],
    ["PTSI/USDC pool on Soroswap", deployed.markets.soroswap.pair],
    ["PTSI and USDC lending pool on Blend", deployed.markets.blend.pool],
  ];
  const lines = rows.map(([name, id]) => `| ${name} | [\`${id}\`](${EXPLORER}/${id}) |`);
  return `\n\n| Contract on testnet | ID |\n|---|---|\n${lines.join("\n")}\n\n`;
}

/** The date of the first commit, or null in a clone without the full history. */
function firstCommit(): string | null {
  if (run("git", ["rev-parse", "--is-shallow-repository"], false).trim() !== "false") return null;
  return run("git", ["log", "--max-parents=0", "--format=%as"], false).trim().split("\n").sort()[0];
}

function collect(): Record<string, string> {
  const market = JSON.parse(read("docs/evidence/market-figure.json")) as { readAt: string; dollars: MarketFigures };
  const { total, swap, lending, largestAccount } = market.dollars;
  const assets = JSON.parse(read("docs/evidence/market-assets.json")) as MarketAssets;
  const { quotes } = JSON.parse(read("docs/evidence/market-sources.json")) as { quotes: Quote[] };
  const february = JSON.parse(read("docs/evidence/february-2026.json")) as {
    expected: { naiveLent: string; bondsWorth: string };
    facts: { id: string; value: string }[];
  };
  const fact = (id: string) => february.facts.find((one) => one.id === id)!.value;
  const wholeDollars = (units: string) => `$${grouped(Number(BigInt(units) / 10_000_000n))}`;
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
    "market-total-exact": grouped(total),
    "market-swap-exact": grouped(swap),
    "market-lending-exact": grouped(lending),
    "market-largest-exact": grouped(largestAccount),
    "accrual-updates": accrual.intervals,
    "accrual-above": accrual.overshoots,
    "accrual-falls": accrual.falls,
    "accrual-worst": bps(accrual.worstSingleMilliBps),
    "accrual-worst-silence": bps(accrual.worstAnySilenceMilliBps),
    "accrual-first": longDate(accrual.first),
    "accrual-last": longDate(accrual.last),
    contracts: contractTable(),
    ...marketFiguresText(assets, quotes),
    "february-lent": wholeDollars(february.expected.naiveLent),
    "february-worth": wholeDollars(february.expected.bondsWorth),
    "february-reported-high": `$${fact("reported-loss-1")} million`,
    "february-reported-low": `$${fact("reported-loss-2")} million`,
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

function main(): number {
  const { values } = parseArgs({ options: { check: { type: "boolean" }, update: { type: "boolean" } } });
  if (values.check && values.update) throw new Error("use --check or --update, not both");
  if (values.update) writeFileSync(join(ROOT, COUNTS), `${JSON.stringify(countTests(), null, 2)}\n`);

  const figures = collect();
  const problems = LINKED.flatMap(brokenLinks);
  for (const path of PAGES) {
    const page = read(path);
    // Without the full history the date of the first commit is left as it is.
    const kept = /<!-- figure:first-commit -->(.*?)<!--/.exec(page)?.[1] ?? "";
    const filled = fill(page, { "first-commit": kept, ...figures });
    if (filled === page) continue;
    if (values.check) problems.push(`${path}: a figure is out of date. Run pnpm readme:figures`);
    else writeFileSync(join(ROOT, path), filled);
  }
  const recorded = (JSON.parse(read(COUNTS)) as Counts).declared;
  const now = declared();
  for (const suite of ["app", "contracts"] as const) {
    if (recorded[suite] === now[suite]) continue;
    problems.push(
      `${suite}: ${now[suite]} tests are written, ${recorded[suite]} when they were counted. Run pnpm readme:figures --update`,
    );
  }
  for (const problem of problems) console.error(`MISMATCH ${problem}`);
  if (problems.length === 0) console.log(`OK: ${PAGES.join(" and ")} match their sources, and every relative link resolves`);
  return problems.length === 0 ? 0 : 1;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(`readme: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 2;
}
