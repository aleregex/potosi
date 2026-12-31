/**
 * Mutation testing: makes one small change at a time in the money rules and
 * checks that a test fails. Writes docs/evidence/mutation.json.
 *
 * Usage: pnpm mutants [--only price|vault|pricing|world] [--jobs <n>]
 *        pnpm mutants --only price|vault --shard <k>/<n> [--jobs <n>]
 *        pnpm mutants --merge <folder>
 *
 *   --only   run one suite and keep the record of the others
 *   --jobs   how many mutants to test at once; 4 if not given
 *   --shard  run part k of n of a contract, k from 0, and write only
 *            mutation-parts/mutation-part-<suite>-<k>-of-<n>.json
 *   --merge  join the parts found in a folder, and in those inside it, into the
 *            record. It runs nothing, and refuses parts that are not one whole run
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
 * A test that only ran out of time did not notice the change. Those mutants run
 * again at the end, one at a time, and the second outcome counts.
 * A run of Vitest that stopped at a failed test without naming it is made again in
 * full.
 *
 * Exit status: 0 when every mutant left has a written reason, 1 when one has
 * none, 2 when it could not run.
 */
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { exactly, mergeParts, parseShard, partFile, type MutationPart } from "./lib/mutation-parts.ts";
import { mutantsOf } from "./lib/mutation-ts.ts";
import {
  MUTATION_FILE,
  nameOf,
  readOutcomes,
  settledOutcome,
  sourcesOf,
  suiteRecord,
  SUITES,
  testsOf,
  TYPESCRIPT_FILES,
  type Found,
  type MutationRecord,
  type Outcome,
  type Suite,
  type SuiteRecord,
  type Survivor,
  type TypescriptSuite,
} from "./lib/mutation.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
/** A property test that fails looks for a smaller case before it says so, which can take minutes. */
const TEST_TIMEOUT_SECS = 240;

type Ran = Pick<SuiteRecord, "tool" | "version" | "passes" | "rerun"> & { found: Found };
type Contract = "price" | "vault";
type Shard = ReturnType<typeof parseShard>;

const isContract = (suite: Suite): suite is Contract => suite === "price" || suite === "vault";
const machine = () => `${process.platform} ${process.arch}, ${availableParallelism()} processors${process.env.GITHUB_ACTIONS ? ", GitHub Actions" : ""}`;
/** How the mutants are dealt out: one in turn to each part, so that the slow ones, which are neighbours, are spread. */
const shardArgs = ({ part, of }: Shard) => ["--shard", `${part}/${of}`, "--sharding", "round-robin"];

/** The names of all the mutants of a contract, or of a part. It compiles nothing. */
function listed(crate: Contract, shard?: Shard): string[] {
  const { status, stdout, stderr } = spawnSync("cargo", ["mutants", "--dir", join(ROOT, "contracts", crate), "--list", "--colors", "never", ...(shard ? shardArgs(shard) : [])], {
    cwd: join(ROOT, "contracts"),
    encoding: "utf8",
    maxBuffer: 1 << 26,
  });
  if (status !== 0) throw new Error(`cargo mutants --list ended with ${status}: ${stderr.trim()}`);
  return stdout.split("\n").filter(Boolean).map((name) => `contracts/${crate}/${name}`);
}

function quickTests(crate: Contract): string[] {
  // The two long property tests of the vault take 35 of its 40 seconds.
  return crate === "vault" ? ["--skip", "property"] : [];
}

/** cargo-mutants on a copy that holds the crate, what it compiles for its tests and what those read. */
function contract(crate: Contract, jobs: number, shard?: Shard): Ran {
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
    const pass = (extra: string[], tests: string[], atOnce = jobs): Found => {
      const args = ["mutants", "--dir", join(contracts, crate), "--output", out, "--jobs", String(atOnce), "--colors", "never", "--minimum-test-timeout", String(TEST_TIMEOUT_SECS), ...extra];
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
    const found = pass(shard ? shardArgs(shard) : [], quick);
    /** Runs some mutants again, by name: `--iterate` would leave out others before it deals out the parts. */
    const again = (outcomes: Outcome[], atOnce: number): Found => {
      const names = [...found].filter(([, { outcome }]) => outcomes.includes(outcome)).map(([name]) => name);
      const second: Found = names.length === 0 ? new Map() : pass(names.flatMap((name) => ["--re", exactly(name, crate)]), [], atOnce);
      if (second.size !== names.length || names.some((name) => !second.has(name))) throw new Error("the second pass ran other mutants");
      for (const [name, mutant] of second) found.set(name, mutant);
      return second;
    };
    const passes = [`cargo test${quick.length > 0 ? ` -- ${quick.join(" ")}` : ""}`];
    if (quick.length > 0) {
      // Tests again only what was neither caught nor impossible to compile.
      again(["missed", "timeout"], jobs);
      passes.push("cargo test");
    }
    const rerun = [...again(["timeout"], 1).values()];
    return { tool: "cargo-mutants", version: version.stdout.trim().split(" ").at(-1)!, passes, rerun, found };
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

/** Runs a suite, or a part of a contract, and fails if a file it is about changed meanwhile. */
async function run(suite: Suite, jobs: number, shard?: Shard) {
  const started = Date.now();
  const files = () => ({ sources: sourcesOf(ROOT, suite), tests: testsOf(ROOT, suite) });
  const before = files();
  const { found, rerun, tool, version, passes } = isContract(suite) ? contract(suite, jobs, shard) : await typescript(suite, jobs);
  if (JSON.stringify(before) !== JSON.stringify(files())) throw new Error("the source or a test changed during the run");
  const seconds = Math.round((Date.now() - started) / 1000);
  return { found, how: { tool, version, command: `pnpm mutants --only ${suite}`, date: new Date(started).toISOString(), seconds, jobs, machine: machine(), passes, ...before, rerun: rerun ?? [] } };
}

async function runPart(suite: Contract, jobs: number, shard: Shard): Promise<void> {
  const [all, mine] = [listed(suite), listed(suite, shard)];
  const { found, how } = await run(suite, jobs, shard);
  if (found.size !== mine.length || mine.some((name) => !found.has(name))) throw new Error("the part ran other mutants than its list");
  const part: MutationPart = { suite, ...shard, ...how, all, found: [...found.values()] };
  mkdirSync(join(ROOT, "mutation-parts"), { recursive: true });
  writeFileSync(join(ROOT, "mutation-parts", partFile(part)), `${JSON.stringify(part, null, 2)}\n`);
  const count = (outcome: Outcome) => part.found.filter((mutant) => mutant.outcome === outcome).length;
  console.log(`${suite}, part ${shard.part} of ${shard.of}: ${found.size} of ${all.length} mutants, ${count("caught")} caught, ${count("missed")} missed, ${count("timeout")} timed out, ${count("unviable")} do not compile; ${how.seconds} s`);
  console.log(`written mutation-parts/${partFile(part)}`);
}

async function main(): Promise<number> {
  const { values } = parseArgs({ options: { only: { type: "string" }, jobs: { type: "string", default: "4" }, shard: { type: "string" }, merge: { type: "string" } } });
  const jobs = Number(values.jobs);
  if (!Number.isInteger(jobs) || jobs < 1) throw new Error("--jobs needs a whole number above 0");
  const suites = SUITES.filter((suite) => values.only === undefined || suite === values.only);
  if (suites.length === 0) throw new Error(`--only can be ${SUITES.join(", ")}`);
  if (values.shard !== undefined) {
    const [suite] = suites;
    if (values.merge !== undefined || suites.length !== 1 || !isContract(suite)) throw new Error("--shard needs --only price or --only vault");
    await runPart(suite, jobs, parseShard(values.shard));
    return 0;
  }
  const path = join(ROOT, MUTATION_FILE);
  const recorded = () => (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {}) as Partial<MutationRecord>;
  let unexplained = 0;
  const save = (suite: Suite, make: (earlier: Survivor[]) => SuiteRecord) => {
    // Read after the run: it is long, and a reason may have been written meanwhile.
    const record = recorded();
    const result = make(record[suite]?.survivors ?? []);
    record[suite] = result;
    const ordered = Object.fromEntries(SUITES.flatMap((name) => (record[name] ? [[name, record[name]]] : [])));
    writeFileSync(path, `${JSON.stringify(ordered, null, 2)}\n`);
    const { mutants, caught, missed, timeout, unviable, seconds } = result;
    console.log(`${suite}: ${mutants} mutants, ${caught} caught, ${missed} missed, ${timeout} timed out, ${unviable} do not compile; ${seconds} s`);
    for (const survivor of result.survivors.filter(({ reason }) => !reason)) {
      unexplained += 1;
      console.log(`  no reason written: ${nameOf(survivor)}`);
    }
  };
  if (values.merge !== undefined) {
    if (values.only !== undefined) throw new Error("--merge takes the suite from the parts, without --only");
    const folder = resolve(values.merge);
    const parts = globSync("**/mutation-part-*.json", { cwd: folder }).map((file) => JSON.parse(readFileSync(join(folder, file), "utf8")) as MutationPart);
    if (parts.length === 0) throw new Error(`no mutation-part-*.json in ${folder}`);
    for (const suite of new Set(parts.map((part) => part.suite))) {
      const own = parts.filter((part) => part.suite === suite);
      save(suite, (earlier) => mergeParts(own, ROOT, earlier));
    }
  } else {
    for (const suite of suites) {
      const { found, how } = await run(suite, jobs);
      save(suite, (earlier) => suiteRecord(ROOT, how, found, earlier));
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
