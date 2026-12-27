// @vitest-environment node
import { describe, expect, it } from "vitest";
import { propertyTable, rustProperties, typescriptProperties } from "../../scripts/lib/property-tests";
import { propertyTests, read, shown } from "../../scripts/lib/readme-pages";

it("docs/verification.md lists every property test as the sources have them", () => {
  const table = propertyTable(propertyTests());
  // After a change: pnpm readme:figures
  expect(shown(read("docs/verification.md"), "property-tests")).toBe(table);
  for (const name of ["balances_match_supply", "mint_price_fails_cleanly", "invariants_hold_in_random_sequences", "150 sequences"]) expect(table).toContain(name);
});

describe("Rust", () => {
  it("reads the comment, the name and the cases", () => {
    const source = `use proptest::prelude::*;
fn run(cases: u32) {}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(1_024))]

    /// Nothing is
    /// lost. More words.
    #[test]
    fn a(x in 0..3) {
        prop_assert!(true);
    }
}

/// Plain.
#[test]
fn plain() {}

/// Long one.
#[test]
#[ignore = "long run"]
fn b() {
    run(5_000);
}

/// By hand.
#[test]
fn c() {
    let config = ProptestConfig { cases: 20 };
    TestRunner::new(config);
}
`;
    expect(rustProperties("a.rs", source)).toEqual([
      { file: "a.rs", name: "a", states: "Nothing is lost.", cases: 1_024, long: false },
      { file: "a.rs", name: "b", states: "Long one.", cases: 5_000, long: true },
      { file: "a.rs", name: "c", states: "By hand.", cases: 20, long: false },
    ]);
  });

  it("does not pass over what it cannot read", () => {
    expect(() => rustProperties("a.rs", "use proptest::prelude::*;\n")).toThrow("no property test was found");
    expect(() => rustProperties("a.rs", "proptest! {\n    #[test]\n    fn a(x in 0..3) {\n    }\n}\n")).toThrow("how many cases");
    expect(rustProperties("a.rs", "#[test]\nfn a() {}\n")).toEqual([]);
  });
});

describe("TypeScript", () => {
  it("reads the comment, the name and the cases", () => {
    const source = `  /** Adds up. */
  it("a", () => {
    const random = prng(1);
    for (let i = 0; i < 2_000; i += 1) random();
  });

  it("b", () => {});
`;
    expect(typescriptProperties("a.test.ts", source)).toEqual([{ file: "a.test.ts", name: "a", states: "Adds up.", cases: 2_000, long: false }]);
  });

  it("does not pass over what it cannot read", () => {
    expect(() => typescriptProperties("a.test.ts", 'it("a", () => {\n  prng(1);\n});\n')).toThrow("how many cases");
    expect(() => typescriptProperties("a.test.ts", "const random = prng(1);")).toThrow("no property test was found");
  });
});

it("needs a sentence for each test", () => {
  expect(() => propertyTable([{ file: "a.rs", name: "a", states: "", cases: 1, long: false }])).toThrow("a.rs a");
});
