/**
 * Writes README.md from docs/templates/README.template.md, and the figures of
 * JUDGE.md and four pages of docs/, from their sources, so that no number there is
 * typed by hand. In the template a figure is `{{name}}`, and README.md gets the
 * number alone. In the other pages it stands between `<!-- figure:name -->` and
 * `<!-- /figure -->`.
 *
 * Usage: pnpm readme:figures [--check | --update | --site | --time-contracts]
 *
 *   (nothing)  write README.md and fill the figures in
 *   --check    change nothing; fail if README.md is not, byte for byte, what the
 *              template and the records give, a figure is out of date, a relative
 *              link is broken or tests were added or removed since they were counted
 *   --update   first run the app's and the contracts' tests and record how many
 *              passed in docs/evidence/test-counts.json; needs cargo. Then time
 *              pnpm judge and count its checks, for docs/evidence/judge-run.json
 *   --site     look at the published site and record what it lacks, in
 *              docs/evidence/live-site.json; run it after each deployment
 *   --time-contracts
 *              time pnpm test:contracts in a copy where nothing is compiled yet,
 *              for docs/evidence/contract-tests-time.json; many minutes
 *
 * The link to the video, in the first lines, is the url of docs/templates/video.json;
 * while that is null, README.md says nothing about a video.
 *
 * Exit status: 0 when the pages are right, 1 when they are not, 2 on an error.
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import "./lib/keeper-resolve.ts";
import { siteState, siteUrl, type SiteRecord } from "./lib/live-site.ts";
import { contractTests } from "./lib/readme.ts";
import { reasonOf } from "./lib/reason.ts";
import type { ContractsTime, JudgeRun } from "./lib/first-screen.ts";
import type { Counts } from "./lib/readme-pages.ts";

// After the hook above, which lets lib/potosi load.
const { allBrokenLinks, collect, CONTRACTS_TIME, COUNTS, declared, filled, JUDGE_RUN, miscounted, PAGES, read, README, readmeDifference, ROOT, SITE } = await import("./lib/readme-pages.ts");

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

/** Times the offline check. It may fail here, for example because the figures are not filled in yet: only the time is kept. */
function timeJudge(): JudgeRun {
  console.log("timing pnpm judge");
  const { stdout, stderr } = spawnSync("pnpm", ["--silent", "judge", "--json"], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28 });
  try {
    const { seconds, checks } = JSON.parse(stdout) as { seconds: number; checks: unknown[] };
    return { ranAt: new Date().toISOString(), seconds, checks: checks.length };
  } catch {
    throw new Error(`pnpm judge gave no report: ${stderr.slice(-2000)}`);
  }
}

/** Times the contracts' tests with nothing compiled. The crates they download may be on the machine already. */
function timeContracts(): ContractsTime {
  const copy = mkdtempSync(join(tmpdir(), "potosi-cold-"));
  try {
    for (const part of ["contracts", "docs", "deployments", "scripts"]) {
      cpSync(join(ROOT, part), join(copy, part), { recursive: true, filter: (from) => basename(from) !== "target" });
    }
    const started = Date.now();
    run("bash", [join(copy, "scripts/check-contracts.sh"), "--tests-only"], true);
    const [{ model }] = cpus();
    return { ranAt: new Date(started).toISOString(), seconds: Math.round((Date.now() - started) / 1000), machine: `${model}, ${cpus().length} cores` };
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}

/** Reads the four pages of the published site that README.md speaks of. */
async function lookAtSite(): Promise<SiteRecord> {
  const url = siteUrl(read("docs/claims.json"));
  const state = await siteState(async (path) => {
    const response = await fetch(`${url}${path}`, { headers: { "accept-language": "en" }, signal: AbortSignal.timeout(20_000) });
    if (response.status === 429 || response.status >= 500) throw new Error(`${url}${path} answered ${response.status}`);
    return { status: response.status, text: await response.text() };
  });
  return { checkedAt: new Date().toISOString(), url, state };
}

async function main(): Promise<number> {
  const { values } = parseArgs({ options: { check: { type: "boolean" }, update: { type: "boolean" }, site: { type: "boolean" }, "time-contracts": { type: "boolean" } } });
  if (Object.values(values).filter(Boolean).length > 1) throw new Error("use only one of --check, --update, --site and --time-contracts");
  if (values["time-contracts"]) writeFileSync(join(ROOT, CONTRACTS_TIME), `${JSON.stringify(timeContracts(), null, 2)}\n`);
  if (values.site) writeFileSync(join(ROOT, SITE), `${JSON.stringify(await lookAtSite(), null, 2)}\n`);
  if (values.update) {
    writeFileSync(join(ROOT, COUNTS), `${JSON.stringify(countTests(), null, 2)}\n`);
    writeFileSync(join(ROOT, JUDGE_RUN), `${JSON.stringify(timeJudge(), null, 2)}\n`);
  }

  const figures = collect();
  const problems: string[] = [];
  for (const path of [README, ...PAGES]) {
    const page = filled(path, figures);
    if (page === read(path)) continue;
    if (values.check) problems.push((path === README && readmeDifference(figures)) || `${path}: a figure is out of date. Run pnpm readme:figures`);
    else writeFileSync(join(ROOT, path), page);
  }
  // After writing, so that the links are those of the pages as they are now.
  problems.push(...allBrokenLinks(), ...miscounted());
  for (const problem of problems) console.error(`MISMATCH ${problem}`);
  if (problems.length === 0) console.log(`OK: ${[README, ...PAGES].join(", ")} match their sources, and every relative link resolves`);
  return problems.length === 0 ? 0 : 1;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(`readme: ${reasonOf(error)}`);
  process.exitCode = 2;
}
