// @vitest-environment node
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { nameOf, sourcesOf, testsOf, type Mutant, type Outcome, type Survivor } from "../../scripts/lib/mutation";
import { exactly, mergeParts, parseShard, partFile, type MutationPart } from "../../scripts/lib/mutation-parts";

const ROOT = resolve(import.meta.dirname, "../..");
const FILE = "contracts/vault/src/lib.rs";
const mutant = (line: number): Mutant => ({ file: FILE, line, column: 1, mutation: `replace f${line} with ()` });
const OUTCOMES: Outcome[] = ["caught", "missed", "unviable", "caught", "timeout", "caught", "caught"];
const all = OUTCOMES.map((_, i) => nameOf(mutant(i + 1)));

/** Seven mutants in three parts, dealt as cargo-mutants does it. */
const parts = (): MutationPart[] =>
  [0, 1, 2].map((k) => {
    const found = OUTCOMES.map((outcome, i) => ({ ...mutant(i + 1), outcome })).filter((_, i) => i % 3 === k);
    return {
      suite: "vault",
      part: k,
      of: 3,
      all,
      tool: "cargo-mutants",
      version: "27.1.0",
      command: "pnpm mutants --only vault",
      passes: ["cargo test -- --skip property", "cargo test"],
      date: `2026-12-31T0${3 - k}:00:00.000Z`,
      seconds: 100 + k,
      jobs: 4,
      machine: "linux x64, 4 processors, GitHub Actions",
      sources: sourcesOf(ROOT, "vault"),
      tests: testsOf(ROOT, "vault"),
      found,
      rerun: found.filter(({ outcome }) => outcome === "timeout"),
    };
  });
const merged = (change: (all: MutationPart[]) => unknown, earlier: Survivor[] = []) => {
  const list = parts();
  change(list);
  return () => mergeParts(list, ROOT, earlier);
};

describe("a run made in parts", () => {
  it("is joined into the record of a whole run, in any order, and says that it was in parts", () => {
    const record = merged((list) => list.reverse())();
    expect(record).toMatchObject({ mutants: 7, caught: 4, missed: 1, timeout: 1, unviable: 1, jobs: 4, seconds: 102, date: "2026-12-31T01:00:00.000Z" });
    expect(record).toMatchObject({ parts: 3, machine: "linux x64, 4 processors, GitHub Actions", command: "pnpm mutants --only vault" });
    expect(record.survivors.map(({ line, outcome, reason }) => [line, outcome, reason])).toEqual([[2, "missed", ""], [5, "timeout", ""]]);
    expect(record.rerun).toEqual([{ ...mutant(5), outcome: "timeout" }]);
    expect(record.sources).toEqual(sourcesOf(ROOT, "vault"));
    expect(record).not.toHaveProperty("found");
    expect(record).not.toHaveProperty("all");
  });

  it("keeps the reasons that were written", () => {
    const [survivor] = merged(() => {})().survivors;
    expect(merged(() => {}, [{ ...survivor, reason: "No difference." }])().survivors[0].reason).toBe("No difference.");
  });

  it("names each machine once", () => {
    expect(merged((list) => (list[1].machine = "darwin arm64, 12 processors"))().machine).toBe("linux x64, 4 processors, GitHub Actions; darwin arm64, 12 processors");
  });

  it.each<[string, (list: MutationPart[]) => unknown, RegExp]>([
    ["nothing", (list) => list.splice(0), /no part/],
    ["a missing part", (list) => list.splice(1, 1), /part 1 of 3 is missing/],
    ["a part twice", (list) => list.push(list[0]), /part 0 of 3 is there twice/],
    ["another number of parts", (list) => (list[2].of = 4), /do not agree on the number of parts/],
    ["another suite", (list) => (list[2].suite = "price"), /do not agree on the suite/],
    ["another version of the tool", (list) => (list[2].version = "27.0.0"), /do not agree on the version of the tool/],
    ["other tests run", (list) => list[2].passes.pop(), /do not agree on the tests that ran/],
    ["another source", (list) => (list[2].sources = { ...list[2].sources, [FILE]: "0" }), /do not agree on the sources/],
    ["another test", (list) => (list[2].tests = {}), /do not agree on the tests/],
    ["another list of mutants", (list) => (list[2].all = list[2].all.slice(1)), /do not agree on the list of mutants/],
    ["sources that are not these", (list) => list.forEach((part) => (part.sources = { [FILE]: "0" })), /the source changed after the run/],
    ["tests that are not these", (list) => list.forEach((part) => (part.tests = {})), /the tests changed after the run/],
    ["a mutant without a result", (list) => list[0].found.pop(), /1 of the 7 mutants has no result/],
    ["a mutant with two results", (list) => list[0].found.push(list[1].found[0]), /has two results/],
    ["a mutant that is not on the list", (list) => list[0].found.push({ ...mutant(99), outcome: "caught" }), /is not on the list/],
    ["a timeout that did not run again alone", (list) => (list[1].rerun = []), /timed out and did not run again alone/],
  ])("is refused with %s", (_, change, message) => {
    expect(merged(change)).toThrow(message);
  });
});

it("reads the part to run", () => {
  expect(parseShard("0/8")).toEqual({ part: 0, of: 8 });
  expect(parseShard("7/8")).toEqual({ part: 7, of: 8 });
  for (const wrong of ["8/8", "1", "-1/8", "a/8", "1/0", "1/8/2", ""]) expect(() => parseShard(wrong)).toThrow("--shard");
});

it("names the file of a part", () => expect(partFile({ suite: "vault", part: 3, of: 8 })).toBe("mutation-part-vault-3-of-8.json"));

it("asks for one mutant and no other", () => {
  const name = "contracts/vault/src/lib.rs:12:5: replace <impl T for U>::f -> Option<i128> with Some(1 + (2 * 3))";
  const pattern = new RegExp(exactly(name, "vault"));
  expect(pattern.test(name.replace("contracts/vault/", ""))).toBe(true);
  expect(pattern.test(`${name.replace("contracts/vault/", "")} `)).toBe(false);
  expect(pattern.test(name.replace("contracts/vault/", "").replace("12:5", "112:5"))).toBe(false);
});
