import { describe, expect, it } from "vitest";
import { mergeMarket, readMarket, type SoroswapMarket } from "@/scripts/lib/markets";

describe("the record in deployments/testnet.json", () => {
  const market: SoroswapMarket = {
    router: "R",
    factory: "F",
    usdc: "U",
    ptsi: "P",
    transactions: { mint: "a" },
  };
  const file = JSON.stringify({ network: "testnet", vault: { contractId: "V" }, markets: { other: 1 } });

  it("merges without touching other entries", () => {
    const once = mergeMarket(file, market);
    const twice = mergeMarket(once, { ...market, pair: "X", transactions: { addLiquidity: "b" } });
    const found = JSON.parse(twice);
    expect(found.vault).toEqual({ contractId: "V" });
    expect(found.markets.other).toBe(1);
    expect(readMarket(twice)).toMatchObject({ pair: "X", transactions: { mint: "a", addLiquidity: "b" } });
  });

  it("drops what was recorded for another PTSI", () => {
    const old = mergeMarket(file, { ...market, pair: "X" });
    const next = mergeMarket(old, { ...market, ptsi: "Q", transactions: {} });
    expect(readMarket(next)).toEqual({ ...market, ptsi: "Q", transactions: {} });
  });

  it("lists a replaced pair once", () => {
    const old = mergeMarket(file, { ...market, pair: "X" });
    const next = mergeMarket(old, { ...market, ptsi: "Q", transactions: {} });
    const again = mergeMarket(next, { ...market, ptsi: "Q", pair: "Y", transactions: {} });
    expect(JSON.parse(again).superseded.markets).toEqual([{ ...market, pair: "X" }]);
  });

  it("refuses a file of another network", () => {
    expect(() => mergeMarket(JSON.stringify({ network: "public" }), market)).toThrow();
  });
});
