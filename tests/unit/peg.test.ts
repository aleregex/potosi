import { describe, expect, it } from "vitest";
import { ONE, pegReport, redeemedBonds, show } from "@/scripts/lib/peg";

describe("the report of peg:check", () => {
  it("reports decimal strings", () => {
    expect(pegReport("C", { ptsi: 100n * ONE, usdc: 98n * ONE })).toEqual({
      pair: "C",
      reservePtsi: "100.0000000",
      reserveUsdc: "98.0000000",
      price: "0.9800000",
      deviationBps: -200,
      limitBps: 100,
      ok: false,
    });
  });
});

describe("redeeming", () => {
  it("gives the example of docs/vault.md", () => {
    const { gross, out } = redeemedBonds(100n * ONE, 10_850_000n, 10n);
    expect(show(out)).toBe("92.0737327");
    expect(show(gross - out)).toBe("0.0921659");
  });
});
