import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { costPercent, sellingDrift, sellingFigures, SIZES, type SellingRecord } from "../../scripts/lib/market-selling";

const record: SellingRecord = {
  readAt: "2026-12-27T17:00:00Z",
  official: "1.10000000",
  sales: [
    { bonds: 1_000, usdc: 1_099 },
    { bonds: 100_000, usdc: 109_890.5 },
    { bonds: 250_000, usdc: 260_000 },
    { bonds: 500_000, usdc: 275_000 },
  ],
};

describe("selling the bond instead", () => {
  it("is measured against the official value", () => {
    expect(costPercent({ bonds: 100_000, usdc: 109_890 }, "1.1")).toBeCloseTo(0.1, 6);
    expect(costPercent({ bonds: 500_000, usdc: 275_000 }, "1.1")).toBeCloseTo(50, 6);
  });

  it("is written with its day, because the issuer is closed on some", () => {
    const figures = sellingFigures(record);
    expect(figures).toMatchObject({ "selling-day": "Sunday, 27 December 2026", "selling-bonds": "100,000", "selling-usdc": "109,890", "selling-cost": "0.10%", "selling-most-bonds": "500,000", "selling-most-usdc": "275,000" });
    // Each size with what it costs, from the smallest.
    expect([...figures["selling-table"].matchAll(/^\| ([\d,]+) \|.* ([\d.]+%) \|$/gm)].map(([, size, cost]) => [size, cost])).toEqual([["1,000", "0.09%"], ["100,000", "0.10%"], ["250,000", "5.45%"], ["500,000", "50.00%"]]);
    expect(figures["selling-table"]).toContain("| 500,000 | 550,000.00 | 275,000.00 | 50.00% |");
  });

  it("no longer holds when the smaller size loses more than one percent", () => {
    expect(sellingDrift(record)).toEqual([]);
    const worse = record.sales.map((sale) => (sale.bonds === SIZES[1] ? { ...sale, usdc: 108_000 } : sale));
    expect(sellingDrift({ ...record, sales: worse })).toEqual(["selling 100,000 bonds now costs 1.82%, more than 1%"]);
    expect(() => sellingFigures({ ...record, sales: [] })).toThrow("no quote for 100,000 bonds");
  });

  it("has a recorded quote for each size", () => {
    const saved = JSON.parse(readFileSync("docs/evidence/market-selling.json", "utf8")) as SellingRecord;
    expect(saved.sales.map(({ bonds }) => bonds)).toEqual(SIZES);
    expect(sellingDrift(saved)).toEqual([]);
  });
});
