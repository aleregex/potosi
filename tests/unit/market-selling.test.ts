import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { costPercent, COST_TOLERANCE, sellingDrift, sellingFigures, SIZES, type Sale, type SellingRecord } from "../../scripts/lib/market-selling";

const record: SellingRecord = {
  readAt: "2026-12-27T17:00:00Z",
  official: "1.10000000",
  sales: [
    { bonds: 1_000, usdc: 1_099, pool: 1_094.5 },
    { bonds: 100_000, usdc: 109_890.5, pool: 99_000 },
    { bonds: 250_000, usdc: 260_000, pool: 220_000 },
    { bonds: 500_000, usdc: 275_000, pool: 385_000.75 },
  ],
};

const saved = JSON.parse(readFileSync("docs/evidence/market-selling.json", "utf8")) as SellingRecord;

describe("selling the bond instead", () => {
  it("is measured against the official value", () => {
    expect(costPercent({ bonds: 100_000, usdc: 109_890 }, "1.1")).toBeCloseTo(0.1, 6);
    expect(costPercent({ bonds: 500_000, usdc: 275_000 }, "1.1")).toBeCloseTo(50, 6);
  });

  it("is written with its day, because the issuer is closed on some", () => {
    const figures = sellingFigures(record);
    expect(figures).toMatchObject({ "selling-day": "Sunday, 27 December 2026", "selling-bonds": "100,000", "selling-usdc": "109,890", "selling-cost": "0.10%", "selling-most-bonds": "500,000", "selling-most-usdc": "275,000" });
    expect(figures).toMatchObject({ "selling-small-bonds": "1,000", "selling-small-cost": "0.09%", "selling-small-pool-cost": "0.50%", "selling-pool-usdc": "99,000", "selling-pool-cost": "10.00%", "selling-most-pool-usdc": "385,000" });
    // Each size with what it costs, from the smallest.
    expect([...figures["selling-table"].matchAll(/^\| ([\d,]+) \|.* ([\d.]+%) \|.* ([\d.]+%) \|$/gm)].map(([, ...cells]) => cells)).toEqual([["1,000", "0.09%", "0.50%"], ["100,000", "0.10%", "10.00%"], ["250,000", "5.45%", "20.00%"], ["500,000", "50.00%", "30.00%"]]);
    expect(figures["selling-table"]).toContain("| 500,000 | 550,000.00 | 275,000.00 | 50.00% | 385,000.75 | 30.00% |");
  });

  it("no longer holds when a size costs over a point more or less than when it was recorded", () => {
    expect(COST_TOLERANCE).toBe(1);
    expect(sellingDrift(record, record)).toEqual([]);
    const now = (change: Partial<Sale>): SellingRecord => ({ ...record, sales: record.sales.map((sale) => (sale.bonds === SIZES[1] ? { ...sale, ...change } : sale)) });
    expect(sellingDrift(record, now({ usdc: 109_000 }))).toEqual([]);
    const advice = "more than 1 point apart. Run pnpm market:figure --selling again, and read what docs/market.md says about selling";
    expect(sellingDrift(record, now({ usdc: 108_000 }))).toEqual([`selling 100,000 bonds on Stellar's exchange now costs 1.82%, and 0.10% when it was recorded: ${advice}`]);
    // Buyers that came back make the pages wrong too.
    expect(sellingDrift(now({ usdc: 200 }), record)).toEqual([`selling 100,000 bonds on Stellar's exchange now costs 0.10%, and 99.82% when it was recorded: ${advice}`]);
    expect(sellingDrift(record, now({ pool: 90_000 }))).toEqual([`selling 100,000 bonds in Aquarius' pool now costs 18.18%, and 10.00% when it was recorded: ${advice}`]);
    expect(() => sellingFigures({ ...record, sales: [] })).toThrow("no quote for 1,000 bonds");
  });

  it("has a recorded quote for each size, on the exchange and in the pool", () => {
    expect(saved.sales.map(({ bonds }) => bonds)).toEqual(SIZES);
    for (const { usdc, pool } of saved.sales) for (const paid of [usdc, pool]) expect(paid).toBeGreaterThan(0);
  });
});

describe("the pages that speak of what selling the bond costs", () => {
  const figures = sellingFigures(saved);
  /** Sentences of the prose and cells of the tables, without what a source is quoted as saying. */
  const sentences = (text: string) =>
    text
      .replace(/<!-- figure:quote-[\w-]+ -->.*?<!-- \/figure -->/gs, "")
      .replace(/<!-- .*?-->/g, "")
      .split(/\n|(?<=[.:;?!]\**)\s+(?=\W*[A-Z0-9])/);
  const pages = ["README.md", "docs/templates/README.template.md", "JUDGE.md", ...readdirSync("docs").filter((name) => name.endsWith(".md")).map((name) => `docs/${name}`)];

  it.each([
    ["docs/market.md", ["selling-day", "selling-small-bonds", "selling-small-cost", "selling-small-pool-cost", "selling-bonds", "selling-cost", "selling-usdc", "selling-pool-cost", "selling-pool-usdc", "selling-most-usdc", "selling-most-pool-usdc", "selling-table"]],
    ["README.md", ["selling-day", "selling-small-bonds", "selling-small-cost", "selling-small-pool-cost", "selling-bonds", "selling-cost", "selling-pool-cost"]],
  ])("%s states the figures of the last record", (path, names) => {
    const text = readFileSync(path, "utf8");
    for (const name of names) {
      if (path === "README.md") expect(readFileSync("docs/templates/README.template.md", "utf8")).toContain(`{{${name}}}`);
      expect(text).toContain(path === "README.md" ? figures[name] : `<!-- figure:${name} -->${figures[name]}<!-- /figure -->`);
    }
  });

  const SELLING = /\b(sell|sells|selling|sale|sold|exit|liquidat\w+)\b/i;
  const CHEAP = /\bcheap(ly)?\b|costs? (very )?little|loses? (very )?little|close to (it|par|the official)|near par|\b0\.0\d%|108,398/i;
  const saysCheap = (text: string) => sentences(text).filter((sentence) => SELLING.test(sentence) && CHEAP.test(sentence) && !/27 December|2026-12-27|four days before/i.test(sentence));

  it("notices a sentence that calls a sale cheap, and lets the quote of 27 December stand as history", () => {
    expect(saysCheap("Fine. With buyers there, selling is cheap and works on a weekend. Fine.")).toEqual(["With buyers there, selling is cheap and works on a weekend."]);
    expect(saysCheap("Selling 100,000 bonds costs 0.09%.")).toHaveLength(1);
    expect(saysCheap("On 27 December 2026 selling 100,000 bonds cost 0.09%.")).toEqual([]);
  });

  it.each(pages)("%s calls no sale of the bond cheap today", (path) => {
    // The two pages that tell what this check used to be.
    const past = /because (this page said that such a sale was|the pages called that sale) cheap/;
    expect(saysCheap(readFileSync(path, "utf8")).filter((sentence) => !past.test(sentence))).toEqual([]);
  });

  it("keep the quote of 27 December as it was recorded", () => {
    const before = JSON.parse(readFileSync("docs/evidence/market-selling-2026-12-27.json", "utf8")) as SellingRecord;
    const [, usual, , most] = before.sales;
    const text = readFileSync("docs/market.md", "utf8");
    expect(text).toContain(`On Sunday, 27 December 2026, the exchange quoted ${Math.floor(usual.usdc).toLocaleString("en-US")} USDC for 100,000 USTRY, ${costPercent(usual, before.official).toFixed(2)}% under the official value, and ${Math.floor(most.usdc).toLocaleString("en-US")} for 500,000, ${costPercent(most, before.official).toFixed(2)}% under`);
  });
});
