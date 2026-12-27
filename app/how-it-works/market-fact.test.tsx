import { describe, expect, it } from "vitest";
import figure from "@/docs/evidence/market-figure.json";
import { marketFact } from "./market-fact";

describe("the market sentence", () => {
  it("says what the figure says, with its day", () => {
    expect(marketFact({ readAt: "2026-12-27T16:08:35.701Z", dollars: { total: 12_117_753, lending: 1_932 } })).toEqual({
      headline: "$12 million of a tokenized Treasury bond sits on Stellar. Almost none of it backs a loan.",
      source: "Read from Stellar mainnet on 27 December 2026: $12,117,753 of the bond USTRY, of which $1,932 is in lending pools.",
    });
  });

  it("stops saying almost none when that is no longer so", () => {
    expect(marketFact({ readAt: figure.readAt, dollars: { total: 20_400_000, lending: 5_100_000 } }).headline).toBe(
      "$20 million of a tokenized Treasury bond sits on Stellar. 25% of it backs a loan.",
    );
  });

  it("uses the recorded figure", () => {
    expect(marketFact().source).toContain(`$${figure.dollars.total.toLocaleString("en-US")}`);
  });
});
