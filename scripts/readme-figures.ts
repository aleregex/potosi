/**
 * Writes the figures of README.md, docs/market.md and docs/verification.md from
 * their sources, so that no number there is typed by hand. A figure stands between
 * `<!-- figure:name -->` and `<!-- /figure -->`.
 *
 * Usage: pnpm readme:figures [--check | --update]
 *
 *   (nothing)  fill the figures in
 *   --check    change nothing; fail if a figure is out of date, a relative link
 *              is broken or tests were added or removed since they were counted
 *   --update   first run the app's and the contracts' tests and record how many
 *              passed in docs/evidence/test-counts.json; needs cargo. Then time
 *              pnpm judge, for docs/evidence/judge-run.json
 *
 * Exit status: 0 when the pages are right, 1 when they are not, 2 on an error.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import "./lib/keeper-resolve.ts";
import { contractTests } from "./lib/readme.ts";
import type { JudgeRun } from "./lib/first-screen.ts";
import type { Counts } from "./lib/readme-pages.ts";

// After the hook above, which lets lib/potosi load.
const { allBrokenLinks, collect, COUNTS, declared, filled, JUDGE_RUN, miscounted, PAGES, read, ROOT } = await import("./lib/readme-pages.ts");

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
    return { ranAt: new Date().toISOString(), seconds: (JSON.parse(stdout) as { seconds: number }).seconds };
  } catch {
    throw new Error(`pnpm judge gave no report: ${stderr.slice(-2000)}`);
  }
}

function main(): number {
  const { values } = parseArgs({ options: { check: { type: "boolean" }, update: { type: "boolean" } } });
  if (values.check && values.update) throw new Error("use --check or --update, not both");
  if (values.update) {
    writeFileSync(join(ROOT, COUNTS), `${JSON.stringify(countTests(), null, 2)}\n`);
    writeFileSync(join(ROOT, JUDGE_RUN), `${JSON.stringify(timeJudge(), null, 2)}\n`);
  }

  const figures = collect();
  const problems = allBrokenLinks();
  for (const path of PAGES) {
    const page = filled(path, figures);
    if (page === read(path)) continue;
    if (values.check) problems.push(`${path}: a figure is out of date. Run pnpm readme:figures`);
    else writeFileSync(join(ROOT, path), page);
  }
  problems.push(...miscounted());
  for (const problem of problems) console.error(`MISMATCH ${problem}`);
  if (problems.length === 0) console.log(`OK: ${PAGES.join(", ")} match their sources, and every relative link resolves`);
  return problems.length === 0 ? 0 : 1;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(`readme: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 2;
}
