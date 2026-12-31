/**
 * The record of the mutation runs, `docs/evidence/mutation.json`: its shape, how
 * it is put together and when it is right. No process and no network, so
 * `pnpm judge` can use it. `pnpm mutants` writes it.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { filesIn, slashed } from "./paths.ts";

export const MUTATION_FILE = "docs/evidence/mutation.json";
export const SUITES = ["price", "vault", "pricing", "world"] as const;
export type Suite = (typeof SUITES)[number];
export type TypescriptSuite = Exclude<Suite, "price" | "vault">;

/** The one file that each TypeScript suite changes. */
export const TYPESCRIPT_FILES: Record<TypescriptSuite, string> = { pricing: "lib/potosi/pricing.ts", world: "lib/potosi/mock/world.ts" };

export const OUTCOMES = ["caught", "missed", "timeout", "unviable"] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** One changed place of the source. */
export interface Mutant {
  file: string;
  line: number;
  column: number;
  mutation: string;
}

/** A mutant that no test noticed, or that ran out of time, and why that is not a hole. */
export interface Survivor extends Mutant {
  outcome: "missed" | "timeout";
  /** The line as it is in the source. */
  source: string;
  reason: string;
}

export interface SuiteRecord {
  tool: string;
  version: string;
  command: string;
  date: string;
  /** Of a run in parts, those of the longest part. */
  seconds: number;
  jobs: number;
  /** Where it ran. A record from before this was kept has none. */
  machine?: string;
  /** In how many parts it ran, each on a machine of its own, if it was not in one. */
  parts?: number;
  /** What each pass ran. The second one runs only on what the first did not catch. */
  passes: string[];
  mutants: number;
  caught: number;
  missed: number;
  timeout: number;
  unviable: number;
  /** SHA-256 of every file that was mutated. */
  sources: Record<string, string>;
  /** SHA-256 of every test file that ran, so that a changed test makes the record old too. */
  tests: Record<string, string>;
  survivors: Survivor[];
  /**
   * The mutants that ran out of time beside others, and what became of each when
   * it ran again with nothing beside it. That is the outcome counted above. A
   * run from before this was done has no list.
   */
  rerun?: (Mutant & { outcome: Outcome })[];
}

export type MutationRecord = Record<Suite, SuiteRecord>;

/** SHA-256 of each file, by its name with "/". */
export const hashesOf = (root: string, files: string[]): Record<string, string> =>
  Object.fromEntries(files.map(slashed).sort().map((file) => [file, createHash("sha256").update(readFileSync(join(root, file))).digest("hex")]));

/** Every source file of a contract, apart from its tests, which live beside them. */
export function crateFiles(root: string, crate: string): { sources: string[]; tests: string[] } {
  const files = filesIn(root, `contracts/${crate}/src/**/*.rs`);
  const isTest = (file: string) => /\/test(\/|\.rs$)/.test(file);
  return { sources: files.filter((file) => !isTest(file)), tests: files.filter(isTest) };
}

/** The mutated files of a suite, without its tests. */
export const sourcesOf = (root: string, suite: Suite) => hashesOf(root, suite === "price" || suite === "vault" ? crateFiles(root, suite).sources : [TYPESCRIPT_FILES[suite]]);

/** The files of the tests that a suite runs, and of what they share. */
export const testsOf = (root: string, suite: Suite) =>
  hashesOf(root, suite === "price" || suite === "vault" ? crateFiles(root, suite).tests : filesIn(root, ["lib/potosi/**/*.test.ts", "lib/potosi/__tests__/**/*.ts"]));

/** The files that are not the ones recorded: changed, added or gone. */
export function changedFiles(recorded: Record<string, string> | undefined, now: Record<string, string>): string[] {
  const before = recorded ?? {};
  return [...new Set([...Object.keys(before), ...Object.keys(now)])].filter((file) => before[file] !== now[file]).sort();
}

export const nameOf = ({ file, line, column, mutation }: Mutant) => `${file}:${line}:${column}: ${mutation}`;

/** Mutants that compile. The others test nothing. */
export const viable = ({ mutants, unviable }: Pick<SuiteRecord, "mutants" | "unviable">) => mutants - unviable;

/** Everything wrong with the record, given the sources as they are now. */
export function mutationProblems(record: MutationRecord, root: string): string[] {
  const problems: string[] = [];
  for (const suite of SUITES) {
    const run = record[suite];
    const say = (problem: string) => problems.push(`${suite}: ${problem}`);
    if (!run) {
      say("no recorded run");
      continue;
    }
    if (!run.tool || !run.version || !run.command || Number.isNaN(Date.parse(run.date))) say("the tool, its version, the command or the date is missing");
    const counts = [run.mutants, ...OUTCOMES.map((outcome) => run[outcome])];
    if (!counts.every((count) => Number.isInteger(count) && count >= 0) || run.mutants === 0) say("a count is not a number");
    else if (OUTCOMES.reduce((sum, outcome) => sum + run[outcome], 0) !== run.mutants) say("the outcomes do not add up to the number of mutants");
    for (const outcome of ["missed", "timeout"] as const) {
      const listed = run.survivors.filter((survivor) => survivor.outcome === outcome).length;
      if (listed !== run[outcome]) say(`${run[outcome]} mutants with outcome "${outcome}", and ${listed} are listed`);
    }
    if (run.rerun) {
      const again = new Map(run.rerun.map((mutant) => [nameOf(mutant), mutant.outcome]));
      const left = new Map(run.survivors.map((survivor) => [nameOf(survivor), survivor.outcome as Outcome]));
      for (const [name, outcome] of left) if (outcome === "timeout" && !again.has(name)) say(`${name} timed out and did not run again alone`);
      for (const [name, outcome] of again) if ((left.get(name) ?? "caught") !== outcome) say(`${name} is not recorded with the outcome it had alone`);
    }
    if (new Set(run.survivors.map(nameOf)).size !== run.survivors.length) say("a mutant is listed twice");
    const now = sourcesOf(root, suite);
    if (JSON.stringify(now) !== JSON.stringify(run.sources)) {
      say(`the source changed after the run. Run pnpm mutants --only ${suite}`);
      continue;
    }
    const tests = changedFiles(run.tests, testsOf(root, suite));
    if (tests.length > 0) say(`tests changed after the run (${tests.slice(0, 3).join(", ")}${tests.length > 3 ? ` and ${tests.length - 3} more` : ""}). Run pnpm mutants --only ${suite}`);
    for (const survivor of run.survivors) {
      if (!survivor.reason?.trim()) say(`${nameOf(survivor)} has no written reason`);
      if (!(survivor.file in now)) say(`${survivor.file} is not a mutated file`);
      else if (lineOf(root, survivor) !== survivor.source) say(`${nameOf(survivor)} does not quote its line`);
    }
  }
  return problems;
}

export const lineOf = (root: string, { file, line }: Pick<Mutant, "file" | "line">) => (readFileSync(join(root, file), "utf8").split("\n")[line - 1] ?? "").trim();

/** Reasons written for an earlier run stay with the same change on the same text. */
export function withReasons(survivors: Survivor[], earlier: Survivor[]): Survivor[] {
  const unused = [...earlier];
  return survivors.map((survivor) => {
    const same = (other: Survivor) => other.file === survivor.file && other.mutation === survivor.mutation && other.source === survivor.source;
    // The exact place first: a line can hold the same change twice.
    let at = unused.findIndex((other) => same(other) && other.line === survivor.line && other.column === survivor.column);
    if (at < 0) at = unused.findIndex(same);
    const reason = at < 0 ? "" : unused.splice(at, 1)[0].reason;
    return { ...survivor, reason };
  });
}

/** The mutants of a run by name, with what became of each. */
export type Found = Map<string, Mutant & { outcome: Outcome }>;

/** The record of a run: the counts, and the mutants left with the reasons written for them before. */
export function suiteRecord(root: string, run: Omit<SuiteRecord, "mutants" | "survivors" | Outcome>, found: Found, earlier: Survivor[]): SuiteRecord {
  const all = [...found.values()].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column || a.mutation.localeCompare(b.mutation));
  const count = (outcome: Outcome) => all.filter((mutant) => mutant.outcome === outcome).length;
  const survivors = all.flatMap(({ outcome, ...mutant }) =>
    outcome === "missed" || outcome === "timeout" ? [{ ...mutant, outcome, source: lineOf(root, mutant), reason: "" }] : [],
  );
  const { sources, tests, rerun, ...how } = run;
  return {
    ...how,
    mutants: all.length,
    caught: count("caught"),
    missed: count("missed"),
    timeout: count("timeout"),
    unviable: count("unviable"),
    sources,
    tests,
    survivors: withReasons(survivors, earlier),
    ...(rerun ? { rerun } : {}),
  };
}

// ---- Vitest ----

/** The part of the report of `vitest --reporter=json` that says what failed. */
interface VitestReport {
  testResults: { status: string; message: string; assertionResults: { status: string; failureMessages: string[] }[] }[];
}

const OUT_OF_TIME = /^(\w*Error: )?(Test|Hook) timed out in \d+ms/;

/**
 * What a run of the tests over a mutant shows. `code` is its exit code, or null
 * if it was stopped, and `report` what it wrote, or null if it wrote nothing.
 *
 * A test that ran out of time did not notice the change: it may only be slow. So
 * a mutant is caught when a test, or the loading of its file, failed for another
 * reason. A failed run without one, such as a process that died, is a timeout
 * too: nothing in it says that a test noticed.
 */
export function vitestOutcome(code: number | null, report: string | null): Outcome {
  if (code === 0) return "missed";
  if (code === null || report === null) return "timeout";
  const { testResults } = JSON.parse(report) as VitestReport;
  const noticed = (messages: string[]) => messages.length > 0 && !messages.some((message) => OUT_OF_TIME.test(message));
  const caught = testResults.some(
    ({ status, message, assertionResults }) =>
      (status === "failed" && message !== "" && noticed([message])) || assertionResults.some((test) => test.status === "failed" && noticed(test.failureMessages)),
  );
  return caught ? "caught" : "timeout";
}

/**
 * The outcome of a mutant, from `run`, which runs the tests and stops at the
 * first failed one if told to. Stopped that way, Vitest can end before it writes
 * down which test failed. Such a run says nothing of why it failed, so the tests
 * run again to the end. One that had to be stopped is a timeout at once.
 */
export async function settledOutcome(run: (bail: boolean) => Promise<{ code: number | null; report: string | null }>): Promise<Outcome> {
  const first = await run(true);
  const outcome = vitestOutcome(first.code, first.report);
  if (outcome !== "timeout" || first.code === null) return outcome;
  const whole = await run(false);
  return vitestOutcome(whole.code, whole.report) === "caught" ? "caught" : "timeout";
}

// ---- cargo-mutants ----

interface CargoOutcome {
  scenario: "Baseline" | { Mutant: { file: string; name: string; span: { start: { line: number; column: number } } } };
  summary: string;
}

const SUMMARIES: Record<string, Outcome> = { CaughtMutant: "caught", MissedMutant: "missed", Timeout: "timeout", Unviable: "unviable" };

/** The mutants of an `outcomes.json` and what became of each. `crate` is where its paths start. */
export function readOutcomes(text: string, crate: string): Found {
  const { outcomes } = JSON.parse(text) as { outcomes: CargoOutcome[] };
  const found: Found = new Map();
  for (const { scenario, summary } of outcomes) {
    if (scenario === "Baseline") continue;
    const outcome = SUMMARIES[summary];
    if (!outcome) throw new Error(`cargo-mutants reported an unknown outcome: ${summary}`);
    const { file, name, span } = scenario.Mutant;
    const { line, column } = span.start;
    const mutant = { file: `${crate}/${file}`, line, column, mutation: name.replace(/^[^ ]+:\d+:\d+: /, "") };
    found.set(nameOf(mutant), { ...mutant, outcome });
  }
  return found;
}
