/**
 * The record of what the tests run, `docs/evidence/coverage.json`: its shape and
 * when it is right. No process and no network, so `pnpm judge` can use it.
 * `pnpm coverage` writes it.
 */
import { changedFiles, crateFiles, hashesOf } from "./mutation.ts";

export const COVERAGE_FILE = "docs/evidence/coverage.json";
export const COVERED_CRATES = ["price", "vault", "bond", "ptsi", "test-oracle"] as const;
export type CoveredCrate = (typeof COVERED_CRATES)[number];

export interface Share {
  total: number;
  covered: number;
}

/** What each part counts: LLVM knows regions of Rust, V8 knows branches and statements. */
export type Measure = "lines" | "functions" | "regions" | "branches" | "statements";
export type Totals = Partial<Record<Measure, Share>>;

export interface FileCoverage {
  totals: Totals;
  /** Lines that no test runs. */
  missedLines: number[];
}

export interface PartCoverage {
  tool: string;
  version: string;
  command: string;
  date: string;
  seconds: number;
  totals: Totals;
  files: Record<string, FileCoverage>;
  /** SHA-256 of each file measured. */
  sources?: Record<string, string>;
  /** SHA-256 of each file of the tests. */
  tests?: Record<string, string>;
  /** Of the app, how many tests of each file passed. */
  passed?: Record<string, number>;
}

export interface CoverageRecord {
  contracts: Record<CoveredCrate, PartCoverage>;
  app: PartCoverage;
}

/** Rounded down, so that 100% means every one. */
export const percent = ({ total, covered }: Share) => (total === 0 ? "100.0%" : `${(Math.floor((covered / total) * 1000) / 10).toFixed(1)}%`);

export function sum(files: Totals[]): Totals {
  const all: Totals = {};
  for (const totals of files) {
    for (const [name, { total, covered }] of Object.entries(totals) as [Measure, Share][]) {
      const before = all[name] ?? { total: 0, covered: 0 };
      all[name] = { total: before.total + total, covered: before.covered + covered };
    }
  }
  return all;
}

/** The files of a contract, without its tests, and the files of its tests. */
export const crateSources = (root: string, crate: string) => hashesOf(root, crateFiles(root, crate).sources);
export const crateTests = (root: string, crate: string) => hashesOf(root, crateFiles(root, crate).tests);

function partProblems(part: PartCoverage | undefined, needed: Measure[]): string[] {
  if (!part) return ["no recorded run"];
  const problems: string[] = [];
  if (!part.tool || !part.version || !part.command || Number.isNaN(Date.parse(part.date))) problems.push("the tool, its version, the command or the date is missing");
  const files = Object.values(part.files);
  if (files.length === 0) problems.push("no file was measured");
  for (const totals of [part.totals, ...files.map((file) => file.totals)]) {
    for (const name of needed) {
      const share = totals[name];
      if (!share || ![share.total, share.covered].every(Number.isInteger) || share.covered < 0 || share.covered > share.total) problems.push(`the count of ${name} is not right`);
    }
  }
  if (JSON.stringify(sum(files.map((file) => file.totals))) !== JSON.stringify(part.totals)) problems.push("the files do not add up to the total");
  for (const [name, { totals, missedLines }] of Object.entries(part.files)) {
    const { total, covered } = totals.lines ?? { total: 0, covered: 0 };
    if (missedLines.length !== total - covered) problems.push(`${name}: ${total - covered} lines are not run, and ${missedLines.length} are listed`);
  }
  return [...new Set(problems)];
}

/**
 * Everything wrong with the record. The contracts and their tests have to be the ones measured.
 * Whether the app's files are still the ones that ran is a question of its own: scripts/lib/app-tests.ts.
 */
export function coverageProblems(record: CoverageRecord, root: string): string[] {
  const contracts = COVERED_CRATES.flatMap((crate) => {
    const part = record.contracts?.[crate];
    const problems = partProblems(part, ["lines", "functions", "regions"]);
    if (part && JSON.stringify(part.sources) !== JSON.stringify(crateSources(root, crate))) problems.push("the source changed after the run. Run pnpm coverage --only contracts");
    if (part && changedFiles(part.tests, crateTests(root, crate)).length > 0) problems.push("tests changed after the run. Run pnpm coverage --only contracts");
    return problems.map((problem) => `${crate}: ${problem}`);
  });
  return [...contracts, ...partProblems(record.app, ["lines", "functions", "branches", "statements"]).map((problem) => `lib/potosi: ${problem}`)];
}
