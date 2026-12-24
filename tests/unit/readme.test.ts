import { describe, expect, it } from "vitest";
import { anchor, anchors, contractTests, declaredTests, fill, millions, relativeLinks } from "../../scripts/lib/readme";

describe("fill", () => {
  it("replaces what stands between the markers and keeps them", () => {
    const page = "a <!-- figure:claims -->old<!-- /figure --> b";
    const filled = fill(page, { claims: "7" });
    expect(filled).toBe("a <!-- figure:claims -->7<!-- /figure --> b");
    expect(fill(filled, { claims: "7" })).toBe(filled);
  });

  it("refuses an unknown figure and a marker left open", () => {
    expect(() => fill("<!-- figure:other -->1<!-- /figure -->", {})).toThrow('"other"');
    expect(() => fill("<!-- figure:claims -->1", { claims: "7" })).toThrow("not closed");
  });
});

describe("links", () => {
  it("finds relative targets, and not web addresses or code", () => {
    const page = "[a](docs/a.md#b) ![c](c.svg) [d](https://example.org)\n```\n[e](e.md)\n```\n";
    expect(relativeLinks(page)).toEqual(["docs/a.md#b", "c.svg"]);
  });

  it("names headings as GitHub does", () => {
    expect(anchor("What this shows, and what it does not")).toBe("what-this-shows-and-what-it-does-not");
    expect([...anchors("# Sources\n## Sources\n```\n# not a heading\n```\n")]).toEqual(["sources", "sources-1"]);
  });
});

describe("tests", () => {
  it("counts declarations", () => {
    expect(declaredTests('it("a", f);\n  it.each([1])("b", f);\n// it("c")\nitem("d");', "ts")).toBe(2);
    expect(declaredTests("#[test]\nfn a() {}\n    #[test]\nfn b() {}\n", "rust")).toBe(2);
  });

  it("adds up the crates once each", () => {
    const summary = "bond: ok, 27 tests passed, 0 ignored\ntest-oracle: ok, 3 tests passed, 0 ignored\n";
    expect(contractTests(summary + summary)).toBe(30);
    expect(() => contractTests("")).toThrow("no summary");
  });
});

it("writes dollars in millions", () => {
  expect(millions(12_114_102)).toBe("$12.1 million");
});
