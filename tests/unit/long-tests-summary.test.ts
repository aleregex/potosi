import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { longTests, summarize } from "../../scripts/long-tests-summary.mjs";

const tests = longTests(readFileSync("contracts/vault/src/test/property.rs", "utf8"));
const line = (name: string, verdict: string) => `test test::property::${name} ... ${verdict}`;

describe("the summary of the long tests", () => {
  it("finds every ignored test and its number of sequences", () => {
    const source = readFileSync("contracts/vault/src/test/property.rs", "utf8");
    expect(tests).toHaveLength(source.match(/#\[ignore/g)?.length ?? 0);
    expect(tests.length).toBeGreaterThan(0);
    for (const { sequences } of tests) expect(sequences).toBeGreaterThan(0);
  });

  it("adds up the sequences that passed", () => {
    const total = tests.reduce((sum, { sequences }) => sum + sequences, 0);
    const log = [
      ...tests.map(({ name }) => line(name, "ok")),
      "test result: ok. 2 passed; 0 failed; 0 ignored; 0 measured",
    ].join("\n");
    expect(summarize(log, tests)).toContain(
      `**${total.toLocaleString("en-US")} long random sequences passed; 0 failed tests**`,
    );
  });

  it("does not count a failed or missing test", () => {
    const [failed, missing] = [
      { name: "a_long_one", sequences: 10 },
      { name: "another", sequences: 20 },
    ];
    const log = `${line("a_long_one", "FAILED")}\ntest result: FAILED. 0 passed; 1 failed; 0 ignored;`;
    const text = summarize(log, [failed, missing]);
    expect(text).toContain("**0 long random sequences passed; 1 failed tests**");
    expect(text).toContain("| `a_long_one` | 10 | failed |");
    expect(text).toContain("| `another` | 20 | did not run |");
  });

  it("does not take an ignored test for one that passed", () => {
    const log = line("a_long_one", "ignored, long run");
    expect(summarize(log, [{ name: "a_long_one", sequences: 10 }])).toContain("did not run");
  });
});
