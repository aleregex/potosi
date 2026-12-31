/**
 * Mutation testing: makes one small change at a time in the money rules and
 * checks that a test fails. Writes docs/evidence/mutation.json.
 *
 * Usage: pnpm mutants [--only price|vault|pricing|world] [--jobs <n>]
 *
 *   --only   run one suite and keep the record of the others
 *   --jobs   how many mutants to test at once; 4 if not given
 *
 * `price` and `vault` are the contracts and need cargo-mutants
 * (`cargo install --locked cargo-mutants`); `pricing` is lib/potosi/pricing.ts,
 * `world` is lib/potosi/mock/world.ts, and those need nothing. The sources are not touched: contracts are changed in a
 * temporary copy, which is deleted, and TypeScript in the memory of the test
 * runner. How long it takes: docs/verification.md.
 *
 * Each suite runs in two passes. The first runs the quick tests, and the second
 * runs all of them on what the first did not catch: what a part of the tests
 * catches, all of them catch.
 *
 * A test of TypeScript that only ran out of time did not notice the change. Those
 * mutants run again at the end, one at a time, and the second outcome counts.
 * A run that stopped at a failed test without naming it is made again in full.
 *
 * Exit status: 0 when every mutant left has a written reason, 1 when one has
 * none, 2 when it could not run.
 */
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { mutantsOf } from "./lib/mutation-ts.ts";
import {
  lineOf,
  MUTATION_FILE,
  nameOf,
  readOutcomes,
  settledOutcome,
  sourcesOf,
  SUITES,
  testsOf,
  TYPESCRIPT_FILES,
  withReasons,
  type Mutant,
  type MutationRecord,
  type Outcome,
  type Suite,
  type SuiteRecord,
  type TypescriptSuite,
} from "./lib/mutation.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
/** A property test that fails looks for a smaller case before it says so, which can take minutes. */
const TEST_TIMEOUT_SECS = 240;

type Found = Map<string, Mutant & { outcome: Outcome }>;
type Ran = Pick<SuiteRecord, "tool" | "version" | "passes" | "rerun"> & { found: Found };

function quickTests(crate: "price" | "vault"): string[] {
  // The two long property tests of the vault take 35 of its 40 seconds.
  return crate === "vault" ? ["--skip", "property"] : [];
}

/** cargo-mutants on a copy that holds the crate, what it compiles for its tests and what those read. */
function contract(crate: "price" | "vault", jobs: number): Ran {
  const version = spawnSync("cargo", ["mutants", "--version"], { cwd: join(ROOT, "contracts"), encoding: "utf8" });
  if (version.status !== 0) throw new Error("cargo-mutants is not installed: cargo install --locked cargo-mutants");
  const copy = realpathSync(mkdtempSync(join(tmpdir(), "potosi-mutants-")));
  try {
    const contracts = join(copy, "contracts");
    for (const part of ["contracts", "docs"]) {
      cpSync(join(ROOT, part), join(copy, part), { recursive: true, filter: (from) => basename(from) !== "target" });
    }
    const out = join(copy, "out");
    mkdirSync(out);
    const pass = (extra: string[], tests: string[]): Found => {
      const args = ["mutants", "--dir", join(contracts, crate), "--output", out, "--jobs", String(jobs), "--colors", "never", "--minimum-test-timeout", String(TEST_TIMEOUT_SECS), ...extra];
      const { status, error } = spawnSync("cargo", tests.length > 0 ? [...args, "--", "--", ...tests] : args, {
        cwd: contracts,
        stdio: "inherit",
        // Its copies go beside the other crates, where the relative paths of the tests still lead somewhere.
        env: { ...process.env, TMPDIR: contracts, CARGO_PROFILE_DEV_DEBUG: "0", CARGO_TARGET_DIR: undefined, POTOSI_TEST_WASM: undefined },
      });
      if (error) throw error;
      // 0: all caught. 2: some missed. 3: some timed out. Anything else is no result.
      if (status !== 0 && status !== 2 && status !== 3) throw new Error(`cargo mutants ended with ${status}`);
      return readOutcomes(readFileSync(join(out, "mutants.out", "outcomes.json"), "utf8"), `contracts/${crate}`);
    };
    const quick = quickTests(crate);
    const found = pass([], quick);
    const passes = [`cargo test${quick.length > 0 ? ` -- ${quick.join(" ")}` : ""}`];
    if (quick.length > 0) {
      // Tests again only what was neither caught nor impossible to compile.
      for (const [name, mutant] of pass(["--iterate"], [])) {
        if (!found.has(name)) throw new Error(`the second pass made another mutant: ${name}`);
        found.set(name, mutant);
      }
      passes.push("cargo test");
    }
    return { tool: "cargo-mutants", version: version.stdout.trim().split(" ").at(-1)!, passes, found };
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}

/** The tests that catch most of a file's mutants, run first. */
const QUICK_TESTS: Record<TypescriptSuite, string[]> = {
  pricing: ["lib/potosi/__tests__/pricing.test.ts"],
  world: ["lib/potosi/__tests__/vault.test.ts", "lib/potosi/__tests__/world.test.ts", "lib/potosi/__tests__/world-edges.test.ts"],
};

async function typescript(suite: TypescriptSuite, jobs: number): Promise<Ran> {
  const target = TYPESCRIPT_FILES[suite];
  const dir = mkdtempSync(join(tmpdir(), "potosi-mutants-"));
  try {
    const source = readFileSync(join(ROOT, target), "utf8");
    let runs = 0;
    /** Whether the tests notice, or run out of time. */
    const test = (file: string, tests: string[]): Promise<Outcome> => settledOutcome((bail) => vitest(file, tests, bail));
    const vitest = (file: string, tests: string[], bail: boolean): Promise<{ code: number | null; report: string | null }> =>
      new Promise((done, fail) => {
        const report = join(dir, `run-${(runs += 1)}.json`);
        const args = ["exec", "vitest", "run", "--config", "scripts/mutated.config.mts", ...(bail ? ["--bail=1"] : []), "--reporter=json", `--outputFile=${report}`, ...tests];
        const child = spawn("pnpm", args, { cwd: ROOT, stdio: "ignore", env: { ...process.env, POTOSI_MUTATED: target, POTOSI_MUTANT: file }, detached: true });
        let late = false;
        const timer = setTimeout(() => {
          late = true;
          process.kill(-child.pid!, "SIGKILL");
        }, 120_000);
        child.on("error", fail);
        child.on("close", (code) => {
          clearTimeout(timer);
          try {
            done({ code: late ? null : code, report: existsSync(report) ? readFileSync(report, "utf8") : null });
          } catch (error) {
            fail(error);
          }
        });
      });

    const same = join(dir, "same.ts");
    writeFileSync(same, source);
    const passes = [QUICK_TESTS[suite], ["lib/potosi/"]];
    for (const tests of passes) if ((await test(same, tests)) !== "missed") throw new Error(`${tests.join(" ")} fails without any change`);
    // If the tests did not see the changed file, every mutant would look missed.
    const broken = join(dir, "broken.ts");
    writeFileSync(broken, 'throw new Error("changed");\n');
    for (const tests of passes) if ((await test(broken, tests)) !== "caught") throw new Error("the tests do not see the changed file");

    const found: Found = new Map();
    const late: { name: string; changed: string }[] = [];
    const waiting = mutantsOf(target, source);
    const work = async () => {
      for (let next = waiting.shift(); next; next = waiting.shift()) {
        const { text, ...place } = next;
        const mutant = { file: target, ...place };
        const changed = join(dir, `${found.size}-${place.line}-${place.column}-${waiting.length}.ts`);
        writeFileSync(changed, text);
        let outcome = await test(changed, passes[0]);
        if (outcome !== "caught") outcome = await test(changed, passes[1]);
        if (found.has(nameOf(mutant))) throw new Error(`two mutants are called ${nameOf(mutant)}`);
        found.set(nameOf(mutant), { ...mutant, outcome });
        if (outcome === "timeout") late.push({ name: nameOf(mutant), changed });
        if (outcome !== "caught") console.log(`${outcome.toUpperCase()}  ${nameOf(mutant)}`);
      }
    };
    await Promise.all(Array.from({ length: jobs }, work));
    const rerun: NonNullable<SuiteRecord["rerun"]> = [];
    for (const { name, changed } of late) {
      const mutant = { ...found.get(name)!, outcome: await test(changed, passes[1]) };
      found.set(name, mutant);
      rerun.push(mutant);
      console.log(`ALONE: ${mutant.outcome.toUpperCase()}  ${name}`);
    }
    return { tool: "scripts/lib/mutation-ts.ts", version: process.version, passes: passes.map((tests) => `vitest run ${tests.join(" ")}`), rerun, found };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function run(suite: Suite, jobs: number): Promise<SuiteRecord> {
  const started = Date.now();
  const files = () => ({ sources: sourcesOf(ROOT, suite), tests: testsOf(ROOT, suite) });
  const before = files();
  const { found, ...how } = suite === "price" || suite === "vault" ? contract(suite, jobs) : await typescript(suite, jobs);
  if (JSON.stringify(before) !== JSON.stringify(files())) throw new Error("the source or a test changed during the run");
  const all = [...found.values()].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column || a.mutation.localeCompare(b.mutation));
  const count = (outcome: Outcome) => all.filter((mutant) => mutant.outcome === outcome).length;
  const survivors = all.flatMap(({ outcome, ...mutant }) =>
    outcome === "missed" || outcome === "timeout" ? [{ ...mutant, outcome, source: lineOf(ROOT, mutant), reason: "" }] : [],
  );
  return {
    ...how,
    command: `pnpm mutants --only ${suite}`,
    date: new Date(started).toISOString(),
    seconds: Math.round((Date.now() - started) / 1000),
    jobs,
    mutants: all.length,
    caught: count("caught"),
    missed: count("missed"),
    timeout: count("timeout"),
    unviable: count("unviable"),
    ...before,
    survivors,
  };
}

async function main(): Promise<number> {
  const { values } = parseArgs({ options: { only: { type: "string" }, jobs: { type: "string", default: "4" } } });
  const jobs = Number(values.jobs);
  if (!Number.isInteger(jobs) || jobs < 1) throw new Error("--jobs needs a whole number above 0");
  const suites = SUITES.filter((suite) => values.only === undefined || suite === values.only);
  if (suites.length === 0) throw new Error(`--only can be ${SUITES.join(", ")}`);
  const path = join(ROOT, MUTATION_FILE);
  const recorded = () => (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {}) as Partial<MutationRecord>;
  let unexplained = 0;
  for (const suite of suites) {
    const result = await run(suite, jobs);
    // Read after the run: it is long, and a reason may have been written meanwhile.
    const record = recorded();
    result.survivors = withReasons(result.survivors, record[suite]?.survivors ?? []);
    record[suite] = result;
    const ordered = Object.fromEntries(SUITES.flatMap((name) => (record[name] ? [[name, record[name]]] : [])));
    writeFileSync(path, `${JSON.stringify(ordered, null, 2)}\n`);
    const { mutants, caught, missed, timeout, unviable, seconds } = result;
    console.log(`${suite}: ${mutants} mutants, ${caught} caught, ${missed} missed, ${timeout} timed out, ${unviable} do not compile; ${seconds} s`);
    for (const survivor of result.survivors.filter(({ reason }) => !reason)) {
      unexplained += 1;
      console.log(`  no reason written: ${nameOf(survivor)}`);
    }
  }
  if (unexplained > 0) console.log(`Kill each with a test, or write its reason in ${MUTATION_FILE}.`);
  return unexplained === 0 ? 0 : 1;
}

main().then(
  (code) => (process.exitCode = code),
  (error: Error) => {
    console.error(`mutants: ${error.message}`);
    process.exitCode = 2;
  },
);
