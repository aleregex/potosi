import { describe, expect, it } from "vitest";
import { findingFigures, findings } from "../../scripts/lib/findings";

const row = (id: number, severity: string, status: string) => `| [S-${id}](#s-${id}) | ${severity} | What ${id} does | ${status} |`;
const page = [row(1, "Low", "open"), row(2, "Medium to high; needs a key", "open, tested"), row(3, "High", "fixed and deployed"), row(4, "High; needs a low key", "open"), row(5, "High", "**closed in the source**, `abc`"), row(6, "Low", "open on testnet, closed in the source"), row(7, "High", "closed before it was deployed, `abc`")].join("\n");

describe("the open findings", () => {
  it("are listed from the worst, without the fixed ones", () => {
    const figures = findingFigures(page);
    expect(figures).toMatchObject({ "findings-open": "5", "findings-next": "2", "findings-levels": "3 high and 2 low" });
    expect(figures["findings-table"].match(/\[S-\d\]/g)).toEqual(["[S-4]", "[S-5]", "[S-7]", "[S-2]", "[S-1]", "[S-6]"]);
    expect(figures["findings-table"]).toContain("| [S-2](docs/security.md#s-2) | Medium to high; needs a key | What 2 does | Open |");
    expect(figures["findings-table"]).toContain("| What 5 does | Closed in the source, open on testnet |");
    expect(figures["findings-table"]).toContain("| What 7 does | Closed before it was deployed |");
  });

  it("are refused when the table does not say what is needed", () => {
    expect(() => findings(row(1, "Low", "unknown"))).toThrow("neither open nor fixed");
    expect(() => findingFigures(row(1, "Bad", "open"))).toThrow("no severity");
    expect(() => findingFigures("")).toThrow("no table of findings");
  });
});
