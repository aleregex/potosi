import { describe, expect, it } from "vitest";
import { anchor, anchors, contractTests, declaredTests, fill, firstDifference, millions, relativeLinks, render, shownFigures } from "../../scripts/lib/readme";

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

describe("render", () => {
  const template = "It has {{claims}} claims, and {{tests-app}} tests.\nNo more.\n";
  const figures = { claims: "7", "tests-app": "2,135" };
  const page = "It has 7 claims, and 2,135 tests.\nNo more.\n";

  it("puts each figure in its place and leaves no mark of it", () => expect(render(template, figures)).toBe(page));

  it("refuses an unknown figure and one without a name", () => {
    expect(() => render("{{other}}", figures)).toThrow('"other"');
    expect(() => render("{{claims}", figures)).toThrow("without a name");
    expect(() => render("{{7}}", figures)).toThrow("without a name");
  });

  it("tells a page that somebody typed in from the one it gives, and where", () => {
    expect(firstDifference(page, render(template, figures))).toBeNull();
    expect(firstDifference(page.replace("7", "8"), page)).toBe('line 1 has "It has 8 claims, and 2,135 tests.", and the template gives "It has 7 claims, and 2,135 tests."');
    expect(firstDifference(page.replace("No more", "9 more"), page)).toContain("line 2 has");
    expect(firstDifference(`${page}<!-- hidden -->`, page)).toContain("hidden");
    expect(firstDifference(page.trimEnd(), page)).toContain("line 2 has");
  });

  it("names the figure that is not the one of its source", () => {
    expect(shownFigures(template, page.replace("2,135", "9,999"), figures)).toEqual([
      { name: "claims", shown: "7", right: "7" },
      { name: "tests-app", shown: "9,999", right: "2,135" },
    ]);
    // From where the text is not the template's, nothing says which figure is which.
    expect(shownFigures(template, page.replace("tests", "checks"), figures)).toHaveLength(1);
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
