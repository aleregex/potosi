/**
 * The record of the last run of the app's tests, kept in the `app` part of
 * docs/evidence/coverage.json by `pnpm coverage --only app`: the files that ran
 * and how many tests of each passed. Here it is held against the files as they
 * are, and against docs/evidence/test-counts.json. Reads files, runs nothing.
 */
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import type { PartCoverage } from "./coverage.ts";
import { changedFiles, hashesOf } from "./mutation.ts";

/** What vitest.config.mts includes. */
const TEST_FILES = ["{lib,services}/**/*.test.ts", "app/**/*.test.tsx", "tests/unit/**/*.test.{ts,tsx}"];
/** What those share. */
const TEST_HELPERS = ["tests/*.{ts,tsx}", "tests/unit/*fixtures.ts", "lib/potosi/__tests__/**/*.ts", "vitest.config.mts"];
const AGAIN = "Run pnpm coverage --only app";

export const appTestFiles = (root: string): string[] => globSync(TEST_FILES, { cwd: root }).sort();
export const appTests = (root: string) => hashesOf(root, [...new Set([...appTestFiles(root), ...globSync(TEST_HELPERS, { cwd: root })])]);

const some = (files: string[]) => `${files.slice(0, 3).join(", ")}${files.length > 3 ? ` and ${files.length - 3} more` : ""}`;

/** Tests written in a file of Vitest, and whether each of them runs once: not in a table nor in a loop. */
export function writtenTests(file: string, text: string): { tests: number; once: boolean } {
  let tests = 0;
  let once = true;
  const visit = (node: ts.Node, repeated: boolean) => {
    let inside = repeated || ts.isForOfStatement(node) || ts.isForStatement(node);
    if (ts.isCallExpression(node)) {
      const called = node.expression.getText();
      const table = /^(it|test|describe)\b[\s\S]*\.(each|for)\b/.test(called);
      // `it.each(cases)` is itself the start of the call that declares the tests.
      const declares = /^(it|test)\b/.test(called) && !/\.(each|for)$/.test(called) && !/^(it|test)\.\w+$/.test(called.replace(/\.(skip|only|concurrent|sequential|fails|todo)\b/g, ""));
      if (table || /\.(forEach|map|flatMap)$/.test(called)) inside = true;
      if (declares) {
        tests += 1;
        if (inside) once = false;
      }
    }
    ts.forEachChild(node, (child) => visit(child, inside));
  };
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS), false);
  return { tests, once };
}

/** Everything that makes the recorded run another one than the files here would give. */
export function appRunProblems(app: PartCoverage, root: string): string[] {
  if (!app.sources || !app.tests || !app.passed) return [`lib/potosi: the record does not say which files ran. ${AGAIN}`];
  const problems: string[] = [];
  const sources = changedFiles(app.sources, hashesOf(root, measuredFiles(root)));
  if (sources.length > 0) problems.push(`lib/potosi: ${some(sources)} changed after the tests last ran. ${AGAIN}`);
  const tests = changedFiles(app.tests, appTests(root));
  if (tests.length > 0) problems.push(`app tests: ${some(tests)} changed after they last ran. ${AGAIN}`);
  return problems;
}

/** The files `pnpm coverage` measures: lib/potosi without its tests. */
export const measuredFiles = (root: string): string[] =>
  globSync("lib/potosi/**/*.ts", { cwd: root }).filter((file) => !file.endsWith(".test.ts") && !file.startsWith("lib/potosi/__tests__/") && file !== "lib/potosi/soroban/testing.ts").sort();

/** Whether the counts the pages show are those of the recorded run and of the tests that are written. */
export function countProblems(app: PartCoverage, counted: { app: number; contracts: number }, root: string): string[] {
  const problems: string[] = [];
  const passed = app.passed ?? {};
  for (const file of appTestFiles(root)) {
    const { tests, once } = writtenTests(file, readFileSync(join(root, file), "utf8"));
    const ran = passed[file] ?? 0;
    if (once ? ran !== tests : ran < tests) problems.push(`${file}: ${tests} tests are written${once ? "" : ", some of them for several cases,"} and the record has ${ran} that passed. ${AGAIN}`);
  }
  const total = Object.values(passed).reduce((sum, count) => sum + count, 0);
  if (total !== counted.app) problems.push(`the app's tests: ${total} passed in the recorded run, and docs/evidence/test-counts.json says ${counted.app}. Run pnpm readme:figures --update`);
  const contracts = globSync("contracts/{bond,desk,price,ptsi,test-oracle,vault}/{src,tests}/**/*.rs", { cwd: root }).reduce((sum, file) => sum + writtenRustTests(readFileSync(join(root, file), "utf8")), 0);
  if (contracts !== counted.contracts) problems.push(`the contracts' tests: ${contracts} are written, and docs/evidence/test-counts.json says ${counted.contracts} passed. Run pnpm readme:figures --update`);
  return problems;
}

/** The end of the block that opens at `from`. */
function closing(text: string, from: number): number {
  const pairs: Record<string, string> = { "{": "}", "(": ")" };
  const [open, close] = [text[from], pairs[text[from]]];
  let depth = 0;
  for (let at = from; at < text.length; at += 1) {
    if (text[at] === open) depth += 1;
    else if (text[at] === close && (depth -= 1) === 0) return at + 1;
  }
  throw new Error("a block that does not end");
}

const testsIn = (text: string) => text.match(/^\s*#\[test\]/gm)?.length ?? 0;
const ignoredIn = (text: string) => text.match(/^\s*#\[test\]\s*\n\s*#\[ignore\b/gm)?.length ?? 0;

/**
 * Tests that `cargo test` runs from a Rust file: those written out and those
 * its macros write. A macro writes its tests once for each use, or once for each
 * line of the use when it repeats them (`$(…)*`). Ignored tests are left out.
 */
export function writtenRustTests(source: string): number {
  // Without comments: one could hold a brace or the name of a macro.
  let rest = source.replace(/^\s*\/\/.*$/gm, "");
  let fromMacros = 0;
  for (let found = /macro_rules! (\w+) \{/.exec(rest); found; found = /macro_rules! (\w+) \{/.exec(rest)) {
    const end = closing(rest, found.index + found[0].length - 1);
    const body = rest.slice(found.index, end);
    rest = rest.slice(0, found.index) + rest.slice(end);
    const each = testsIn(body);
    if (each === 0) continue;
    const repeats = /\$\(\s*#\[test\]/.test(body);
    for (const use of rest.matchAll(new RegExp(`^${found[1]}! ?[({]`, "gm"))) {
      const from = use.index + use[0].length - 1;
      const lines = rest.slice(from, closing(rest, from)).match(/^\s*\w+: [\s\S]*?=>[\s\S]*?;$/gm)?.length ?? 0;
      fromMacros += each * (repeats ? lines : 1);
    }
  }
  return testsIn(rest) - ignoredIn(rest) + fromMacros;
}
