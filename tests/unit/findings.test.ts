import { describe, expect, it } from "vitest";
import { findingFigures, findings } from "../../scripts/lib/findings";

const row = (id: number, severity: string, status: string) => `| [S-${id}](#s-${id}) | ${severity} | What ${id} does | ${status} |`;
const page = [row(1, "Low", "open"), row(2, "Medium to high; needs a key", "open, tested"), row(3, "High", "fixed and deployed"), row(4, "High; needs a low key", "open"), row(5, "High", "**closed in the source**, `abc`"), row(6, "Low", "open on testnet, closed in the source"), row(7, "High", "closed before it was deployed, `abc`")].join("\n");

describe("the open findings", () => {
  it("are listed from the worst, without the fixed ones", () => {
    const figures = findingFigures(page);
    expect(figures).toMatchObject({ "findings-open": "5", "findings-next": "2", "findings-levels": "3 high and 2 low" });
    expect([...figures["findings-links"].match(/\[S-\d\]/g)!].sort()).toEqual(["[S-1]", "[S-2]", "[S-4]", "[S-5]", "[S-6]", "[S-7]"]);
    expect(figures["findings-links"]).toMatch(/^\[S-4\]\(docs\/security\.md#s-4\), \[S-2\]\(docs\/security\.md#s-2\), \[S-1\]\(docs\/security\.md#s-1\);/);
    expect(figures["findings-links"]).toContain("; closed in the source and open on testnet, [S-5](docs/security.md#s-5), [S-6](docs/security.md#s-6);");
    expect(figures["findings-links"]).toMatch(/; closed before it was deployed, \[S-7\]\(docs\/security\.md#s-7\)$/);
  });

  it("are refused when the table does not say what is needed", () => {
    expect(() => findings(row(1, "Low", "unknown"))).toThrow("neither open nor fixed");
    expect(() => findingFigures(row(1, "Bad", "open"))).toThrow("no severity");
    expect(() => findingFigures("")).toThrow("no table of findings");
  });
});
