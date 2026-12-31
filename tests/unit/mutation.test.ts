// @vitest-environment node
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { coverageProblems, COVERAGE_FILE, percent, sum, type CoverageRecord } from "../../scripts/lib/coverage";
import { mutationProblems, MUTATION_FILE, readOutcomes, settledOutcome, sourcesOf, vitestOutcome, withReasons, type MutationRecord, type Survivor } from "../../scripts/lib/mutation";
import { mutantsOf } from "../../scripts/lib/mutation-ts";

const ROOT = resolve(import.meta.dirname, "../..");
const mutation = JSON.parse(readFileSync(join(ROOT, MUTATION_FILE), "utf8")) as MutationRecord;
/** What Vitest 5.1.2 wrote for one small test file of each kind, without the stacks. */
const reports = JSON.parse(readFileSync(join(import.meta.dirname, "vitest-runs.fixture.json"), "utf8")) as Record<string, unknown>;
const coverage = JSON.parse(readFileSync(join(ROOT, COVERAGE_FILE), "utf8")) as CoverageRecord;

describe("the recorded mutation runs", () => {
  const changed = (change: (record: MutationRecord) => void) => {
    const record = structuredClone(mutation);
    change(record);
    return mutationProblems(record, ROOT).join("; ");
  };

  it("are complete, about the sources as they are, and explain every mutant left", () => {
    expect(mutationProblems(mutation, ROOT)).toEqual([]);
  });

  it("never include the tests among the mutated files", () => {
    for (const suite of ["price", "vault"] as const) {
      const files = Object.keys(sourcesOf(ROOT, suite));
      expect(files).toContain(`contracts/${suite}/src/lib.rs`);
      expect(files.filter((file) => file.includes("test"))).toEqual([]);
    }
  });

  it("are refused when something is missing or changed", () => {
    expect(changed((record) => delete (record as Partial<MutationRecord>).vault)).toBe("vault: no recorded run");
    expect(changed(({ price }) => (price.caught += 1))).toContain("price: the outcomes do not add up");
    expect(changed(({ price }) => (price.caught = 1.5))).toContain("price: a count is not a number");
    expect(changed(({ price }) => (price.date = "")).toString()).toContain("price: the tool");
    expect(changed(({ pricing }) => (pricing.survivors[0].reason = " "))).toMatch(/^pricing: lib\/potosi\/pricing\.ts:.* has no written reason$/);
    expect(changed(({ pricing }) => pricing.survivors.pop())).toContain("are listed");
    expect(changed(({ pricing }) => (pricing.survivors[0].source = "x"))).toContain("does not quote its line");
    expect(changed(({ vault }) => (vault.sources["contracts/vault/src/lib.rs"] = "0"))).toBe("vault: the source changed after the run. Run pnpm mutants --only vault");
  });

  it("are refused when a mutant that timed out did not run again alone, or its outcome is another", () => {
    const alone = mutation.world.survivors.filter(({ outcome }) => outcome === "timeout");
    const [late] = alone;
    expect(changed(({ world }) => (world.rerun = alone))).toBe("");
    expect(changed(({ world }) => (world.rerun = []))).toContain("timed out and did not run again alone");
    expect(changed(({ world }) => (world.rerun = [...alone, { ...late, line: 1, outcome: "caught" }]))).toBe("");
    expect(changed(({ world }) => (world.rerun = [...alone, { ...late, line: 1, outcome: "missed" }]))).toContain("is not recorded with the outcome it had alone");
  });

  it("are refused when a test that ran changed, went away or was added", () => {
    const [file] = Object.keys(mutation.price.tests);
    expect(changed(({ price }) => (price.tests[file] = "0"))).toBe(`price: tests changed after the run (${file}). Run pnpm mutants --only price`);
    expect(changed(({ price }) => delete price.tests[file])).toContain("price: tests changed after the run");
    expect(changed(({ pricing }) => (pricing.tests["lib/potosi/__tests__/gone.test.ts"] = "0"))).toContain("pricing: tests changed after the run");
    expect(Object.keys(mutation.vault.tests)).toContain("contracts/vault/src/test/auth.rs");
    expect(Object.keys(mutation.pricing.tests)).toContain("lib/potosi/__tests__/pricing.test.ts");
  });
});

it("keeps a written reason for the same change on the same text, wherever it moved", () => {
  const survivor: Survivor = { file: "a.rs", line: 3, column: 5, mutation: "replace > with >=", outcome: "missed", source: "a > b", reason: "" };
  const earlier = [
    { ...survivor, line: 1, reason: "one" },
    { ...survivor, line: 1, column: 9, reason: "two" },
  ];
  expect(withReasons([{ ...survivor, line: 1, column: 9 }, survivor], earlier).map(({ reason }) => reason)).toEqual(["two", "one"]);
  expect(withReasons([{ ...survivor, source: "a > c" }], earlier)[0].reason).toBe("");
});

describe("the outcome of a run of Vitest", () => {
  const outcome = (name: string) => vitestOutcome(1, JSON.stringify(reports[name]));

  it.each(["assertion", "thrown", "fileDoesNotLoad"])("is caught when something failed for a reason of its own: %s", (name) => {
    expect(outcome(name)).toBe("caught");
  });

  it.each(["testTimeout", "hookTimeout", "timeoutThenHookFails"])("is a timeout when all that failed is out of time: %s", (name) => {
    expect(outcome(name)).toBe("timeout");
  });

  it.each(["workerDies", "unhandledRejection"])("is not caught when the run failed and no test did: %s", (name) => {
    expect(outcome(name)).toBe("timeout");
  });

  it("is caught when one test is out of time and another fails", () => {
    const [slow, wrong] = ["testTimeout", "assertion"].map((name) => reports[name] as { testResults: unknown[] });
    expect(vitestOutcome(1, JSON.stringify({ testResults: [...slow.testResults, ...wrong.testResults] }))).toBe("caught");
  });

  it("is missed when all passed, and a timeout when the run was stopped or wrote nothing", () => {
    expect(vitestOutcome(0, null)).toBe("missed");
    expect(vitestOutcome(null, JSON.stringify(reports.assertion))).toBe("timeout");
    expect(vitestOutcome(1, null)).toBe("timeout");
  });

  it("is not fooled by an error that only mentions a time", () => {
    const report = structuredClone(reports.thrown) as { testResults: { assertionResults: { failureMessages: string[] }[] }[] };
    report.testResults[0].assertionResults[0].failureMessages = ["AssertionError: expected 'Test timed out in 5ms' to be 'ok'"];
    expect(vitestOutcome(1, JSON.stringify(report))).toBe("caught");
  });
});

describe("a run that stops at the first failed test", () => {
  // Vitest 5.1.2 with --bail=1 can end before it writes down the test that failed: every file "failed", with no message and no failed test.
  const cutShort = JSON.stringify({ testResults: [{ status: "failed", message: "", assertionResults: [{ status: "pending", failureMessages: [] }] }] });
  const settle = async (...answers: { code: number | null; report: string | null }[]) => {
    const asked: boolean[] = [];
    const outcome = await settledOutcome(async (bail) => {
      asked.push(bail);
      return answers[asked.length - 1];
    });
    return { outcome, asked };
  };

  it("runs again to the end when the report does not say which test failed", async () => {
    expect(await settle({ code: 1, report: cutShort }, { code: 1, report: JSON.stringify(reports.assertion) })).toEqual({ outcome: "caught", asked: [true, false] });
  });

  it("is a timeout when the whole run names no failed test either", async () => {
    expect(await settle({ code: 1, report: cutShort }, { code: 1, report: JSON.stringify(reports.testTimeout) })).toEqual({ outcome: "timeout", asked: [true, false] });
    expect(await settle({ code: 1, report: cutShort }, { code: null, report: null })).toEqual({ outcome: "timeout", asked: [true, false] });
  });

  it("is not missed because the second run passed", async () => {
    expect(await settle({ code: 1, report: cutShort }, { code: 0, report: null })).toEqual({ outcome: "timeout", asked: [true, false] });
  });

  it("runs once when the first run settles it, or had to be stopped", async () => {
    expect(await settle({ code: 1, report: JSON.stringify(reports.assertion) })).toEqual({ outcome: "caught", asked: [true] });
    expect(await settle({ code: 0, report: null })).toEqual({ outcome: "missed", asked: [true] });
    expect(await settle({ code: null, report: null })).toEqual({ outcome: "timeout", asked: [true] });
  });
});

it("reads the report of cargo-mutants", () => {
  const mutant = (line: number) => ({ Mutant: { file: "src/a.rs", name: `src/a.rs:${line}:2: replace f with ()`, span: { start: { line, column: 2 } } } });
  const report = (summary: string) => JSON.stringify({ outcomes: [{ scenario: "Baseline", summary: "Success" }, { scenario: mutant(1), summary: "CaughtMutant" }, { scenario: mutant(2), summary }] });
  expect([...readOutcomes(report("Timeout"), "contracts/price").values()]).toEqual([
    { file: "contracts/price/src/a.rs", line: 1, column: 2, mutation: "replace f with ()", outcome: "caught" },
    { file: "contracts/price/src/a.rs", line: 2, column: 2, mutation: "replace f with ()", outcome: "timeout" },
  ]);
  expect(() => readOutcomes(report("Other"), "")).toThrow("unknown outcome");
});

describe("mutants of TypeScript", () => {
  it("changes one place at a time", () => {
    const source = "function f(a: bigint): bigint {\n  return a > 1n ? mulDivFloor(a, 2n, 3n) : a;\n}\n";
    const mutants = mutantsOf("a.ts", source);
    expect(mutants.map(({ line, column, mutation: name }) => `${line}:${column} ${name}`)).toEqual([
      "1:31 replace f with 0n",
      "1:31 replace f with 1n",
      "2:10 replace condition a > 1n with true in f",
      "2:10 replace condition a > 1n with false in f",
      "2:12 replace > with >= in f",
      "2:12 replace > with < in f",
      "2:19 replace mulDivFloor with mulDivCeil in f",
    ]);
    expect(mutants[4].text).toBe(source.replace(">", ">="));
    expect(new Set(mutants.map(({ text }) => text)).size).toBe(mutants.length);
  });
});

describe("the recorded coverage", () => {
  it("adds up and is about the contracts as they are", () => {
    expect(coverageProblems(coverage, ROOT)).toEqual([]);
  });

  it("is refused when something is missing or changed", () => {
    const changed = (change: (record: CoverageRecord) => void) => {
      const record = structuredClone(coverage);
      change(record);
      return coverageProblems(record, ROOT).join("; ");
    };
    expect(changed(({ contracts }) => delete (contracts as Partial<typeof contracts>).ptsi)).toBe("ptsi: no recorded run");
    expect(changed(({ app }) => (app.totals.lines!.covered -= 1))).toBe("lib/potosi: the files do not add up to the total");
    expect(changed(({ contracts }) => contracts.price.files["contracts/price/src/lib.rs"].missedLines.push(1))).toMatch(/lines are not run/);
    expect(changed(({ contracts }) => (contracts.vault.sources = {}))).toContain("vault: the source changed");
  });

  it("never rounds up", () => {
    expect(percent({ total: 1_000_000, covered: 999_999 })).toBe("99.9%");
    expect(percent({ total: 5, covered: 5 })).toBe("100.0%");
    expect(sum([{ lines: { total: 2, covered: 1 } }, { lines: { total: 3, covered: 3 } }])).toEqual({ lines: { total: 5, covered: 4 } });
  });
});
