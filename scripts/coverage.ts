/**
 * Measures which code the tests run, and writes docs/evidence/coverage.json.
 *
 * Usage: pnpm coverage [--only contracts|app]
 *
 * The contracts need cargo-llvm-cov (`cargo install --locked cargo-llvm-cov`)
 * and the component `llvm-tools` of the Rust version in
 * contracts/rust-toolchain.toml (`rustup component add llvm-tools` in
 * contracts/). lib/potosi is measured while the app's whole test suite runs, with
 * Vitest's V8 provider. Code of tests is not counted.
 *
 * Exit status: 0 when it was recorded, 2 when it could not run.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { appTests, measuredFiles } from "./lib/app-tests.ts";
import { hashesOf } from "./lib/mutation.ts";
import { nameIn } from "./lib/paths.ts";
import { COVERAGE_FILE, COVERED_CRATES, crateSources, crateTests, percent, sum, type CoverageRecord, type FileCoverage, type PartCoverage, type Share } from "./lib/coverage.ts";

const ROOT = realpathSync(fileURLToPath(new URL("..", import.meta.url)));

function run(program: string, args: string[], cwd: string, quiet = false): string {
  const { status, error, stdout } = spawnSync(program, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", quiet ? "pipe" : "inherit", "inherit"],
    env: { ...process.env, CARGO_TARGET_DIR: undefined, POTOSI_TEST_WASM: undefined },
  });
  if (error) throw error;
  if (status !== 0) throw new Error(`${program} ${args.join(" ")} ended with ${status}`);
  return stdout ?? "";
}

/** Runs `work` with an empty directory, and times it. */
function measured(work: (dir: string) => Omit<PartCoverage, "date" | "seconds" | "totals">): PartCoverage {
  const dir = mkdtempSync(join(tmpdir(), "potosi-coverage-"));
  const started = Date.now();
  try {
    const { files, sources, tests, passed, ...how } = work(dir);
    const ordered = Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)));
    const seconds = Math.round((Date.now() - started) / 1000);
    return { ...how, date: new Date(started).toISOString(), seconds, totals: sum(Object.values(ordered).map(({ totals }) => totals)), files: ordered, sources, tests, ...(passed ? { passed } : {}) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

interface LlvmSummary {
  data: { files: { filename: string; summary: Record<"lines" | "functions" | "regions", { count: number; covered: number }> }[] }[];
}

/** Lines counted and lines never run, by file, from an lcov report. */
function readLcov(text: string): Map<string, { total: number; missed: number[] }> {
  const files = new Map<string, { total: number; missed: number[] }>();
  for (const record of text.split("end_of_record")) {
    const name = /^SF:(.+)$/m.exec(record)?.[1];
    if (!name) continue;
    const lines = [...record.matchAll(/^DA:(\d+),(\d+)/gm)];
    files.set(name, { total: lines.length, missed: lines.filter(([, , times]) => times === "0").map(([, line]) => Number(line)) });
  }
  return files;
}

function contract(crate: string): PartCoverage {
  return measured((dir) => {
    const cwd = join(ROOT, "contracts", crate);
    const [summary, lcov] = [join(dir, "summary.json"), join(dir, "lcov.info")];
    run("cargo", ["llvm-cov", "--json", "--summary-only", "--output-path", summary], cwd);
    run("cargo", ["llvm-cov", "report", "--lcov", "--output-path", lcov], cwd);
    const sources = crateSources(ROOT, crate);
    const tests = crateTests(ROOT, crate);
    const lines = readLcov(readFileSync(lcov, "utf8"));
    const files: Record<string, FileCoverage> = {};
    for (const { filename, summary: found } of (JSON.parse(readFileSync(summary, "utf8")) as LlvmSummary).data[0].files) {
      const file = nameIn(ROOT, filename);
      if (!(file in sources)) continue;
      const share = ({ count, covered }: { count: number; covered: number }): Share => ({ total: count, covered });
      const { total, missed } = lines.get(filename)!;
      files[file] = {
        totals: { lines: { total, covered: total - missed.length }, functions: share(found.functions), regions: share(found.regions) },
        missedLines: missed,
      };
    }
    // Over a gigabyte per crate, and of no use to other builds.
    rmSync(join(cwd, "target", "llvm-cov-target"), { recursive: true, force: true });
    const version = run("cargo", ["llvm-cov", "--version"], cwd, true).trim().split(" ").at(-1)!;
    return { tool: "cargo-llvm-cov", version, command: "pnpm coverage --only contracts", files, sources, tests };
  });
}

type Istanbul = Record<string, {
  statementMap: Record<string, { start: { line: number } }>;
  s: Record<string, number>;
  f: Record<string, number>;
  b: Record<string, number[]>;
}>;

function app(): PartCoverage {
  return measured((dir) => {
    const only = ["--coverage.include=lib/potosi/**/*.ts", "--coverage.exclude=**/*.test.ts", "--coverage.exclude=lib/potosi/__tests__/**", "--coverage.exclude=lib/potosi/soroban/testing.ts"];
    const results = join(dir, "results.json");
    const [sources, tests] = [hashesOf(ROOT, measuredFiles(ROOT)), appTests(ROOT)];
    run("pnpm", ["exec", "vitest", "run", "--coverage.enabled", "--coverage.provider=v8", "--coverage.reporter=json", `--coverage.reportsDirectory=${join(dir, "report")}`, "--reporter=default", "--reporter=json", `--outputFile.json=${results}`, ...only], ROOT);
    const passed = Object.fromEntries(
      (JSON.parse(readFileSync(results, "utf8")) as { testResults: { name: string; assertionResults: { status: string }[] }[] }).testResults
        .map(({ name, assertionResults }) => [nameIn(ROOT, name), assertionResults.filter(({ status }) => status === "passed").length] as const)
        .sort(([a], [b]) => (a < b ? -1 : 1)),
    );
    if (JSON.stringify([sources, tests]) !== JSON.stringify([hashesOf(ROOT, measuredFiles(ROOT)), appTests(ROOT)])) throw new Error("a file changed during the run");
    const report = JSON.parse(readFileSync(join(dir, "report", "coverage-final.json"), "utf8")) as Istanbul;
    const share = (times: number[]): Share => ({ total: times.length, covered: times.filter((time) => time > 0).length });
    const files: Record<string, FileCoverage> = {};
    for (const [filename, { statementMap, s, f, b }] of Object.entries(report)) {
      // As Istanbul counts: a line ran as often as the statement on it that ran most.
      const lines = new Map<number, number>();
      for (const [id, { start }] of Object.entries(statementMap)) lines.set(start.line, Math.max(lines.get(start.line) ?? 0, s[id]));
      files[nameIn(ROOT, filename)] = {
        totals: { lines: share([...lines.values()]), functions: share(Object.values(f)), branches: share(Object.values(b).flat()), statements: share(Object.values(s)) },
        missedLines: [...lines].filter(([, times]) => times === 0).map(([line]) => line).sort((a, b) => a - b),
      };
    }
    const { version } = JSON.parse(readFileSync(join(ROOT, "node_modules/@vitest/coverage-v8/package.json"), "utf8")) as { version: string };
    return { tool: "@vitest/coverage-v8", version, command: "pnpm coverage --only app", files, sources, tests, passed };
  });
}

function main(): void {
  const { values } = parseArgs({ options: { only: { type: "string" } } });
  if (values.only !== undefined && values.only !== "contracts" && values.only !== "app") throw new Error("--only can be contracts or app");
  const path = join(ROOT, COVERAGE_FILE);
  const record = (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : { contracts: {} }) as CoverageRecord;
  try {
    if (values.only !== "app") for (const crate of COVERED_CRATES) record.contracts[crate] = contract(crate);
    if (values.only !== "contracts") record.app = app();
  } finally {
    // Not before: the app's tests compare the record with the pages. And also after a failure, to keep what was measured.
    writeFileSync(path, `${JSON.stringify(record, null, 2)}\n`);
  }
  for (const [name, part] of [...Object.entries(record.contracts), ["lib/potosi", record.app] as const]) {
    if (!part) continue;
    const shares = Object.entries(part.totals).map(([measure, share]) => `${measure} ${percent(share)} (${share.covered} of ${share.total})`);
    console.log(`${name.padEnd(12)}${shares.join(", ")}`);
  }
}

try {
  main();
} catch (error) {
  console.error(`coverage: ${(error as Error).message}`);
  process.exitCode = 2;
}
