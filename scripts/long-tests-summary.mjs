/**
 * Summarizes a run of `scripts/check-contracts.sh --long` in Markdown.
 *
 * Usage: node scripts/long-tests-summary.mjs <log file>
 *
 * How many sequences each long test runs is read from the test's own source, so
 * the numbers cannot drift from the code. A test the log does not mention is
 * reported as not run. Always exits 0: the check itself decides the job.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SOURCE = new URL("../contracts/vault/src/test/property.rs", import.meta.url);

/** Name and number of sequences of every ignored test in a Rust source. */
export function longTests(source) {
  const pattern = /#\[ignore[^\]]*\]\s*fn (\w+)\(\) \{\s*\w+\(([\d_]+)\);/g;
  return [...source.matchAll(pattern)].map(([, name, cases]) => ({
    name,
    sequences: Number(cases.replaceAll("_", "")),
  }));
}

export function summarize(log, tests) {
  const results = tests.map((test) => {
    const verdict = new RegExp(`^test \\S*\\b${test.name} \\.\\.\\. (ok|FAILED)$`, "m").exec(log)?.[1];
    return { ...test, result: verdict === "ok" ? "passed" : verdict === "FAILED" ? "failed" : "did not run" };
  });
  const passed = results.filter(({ result }) => result === "passed");
  const count = (key) =>
    [...log.matchAll(new RegExp(`^test result:.* (\\d+) ${key};`, "gm"))].reduce((sum, [, n]) => sum + Number(n), 0);
  const number = (value) => value.toLocaleString("en-US");
  return [
    "## Long contract tests",
    "",
    `**${number(passed.reduce((sum, { sequences }) => sum + sequences, 0))} long random sequences passed; ` +
      `${number(count("failed"))} failed tests** (${number(count("passed"))} tests passed in all crates).`,
    "",
    "| Long test | Sequences | Result |",
    "|---|---:|---|",
    ...results.map(({ name, sequences, result }) => `| \`${name}\` | ${number(sequences)} | ${result} |`),
    "",
    "A failed test stops at its first failing sequence, and the log prints the shortest one found.",
  ].join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const path = process.argv[2];
  if (!path) {
    console.error("usage: node scripts/long-tests-summary.mjs <log file>");
    process.exit(2);
  }
  console.log(summarize(readFileSync(path, "utf8"), longTests(readFileSync(SOURCE, "utf8"))));
}
