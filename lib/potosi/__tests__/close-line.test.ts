import { describe, expect, it } from "vitest";
import { closeLine } from "../close-line";
import { DEFAULT_PARAMS } from "../params";
import { SCALE } from "../units";

const collateral = 1_000n * SCALE;
const price = 10_850_000n; // 1.0850000
/** 1,000 bonds worth 1,085.00, at 92%. */
const LINE = 998_2000000n;

describe("close line", () => {
  it("is deployed at 92% of the locked bonds' value", () => {
    expect(DEFAULT_PARAMS.closeLtvBps).toBe(9_200);
  });

  it("is not crossed by a debt exactly at the line", () => {
    expect(closeLine({ collateral, debt: LINE }, price)).toEqual({ amount: LINE, over: false });
  });

  it("is crossed by one unit more", () => {
    expect(closeLine({ collateral, debt: LINE + 1n }, price)).toEqual({ amount: LINE, over: true });
  });

  it("rounds the line down, in the vault's favor", () => {
    // 3 units of bonds at 1.0850000 are worth 3 units (rounded down), of which 92% is 2.
    expect(closeLine({ collateral: 3n, debt: 3n }, price)).toEqual({ amount: 2n, over: true });
  });

  it("is never crossed by a position that owes nothing", () => {
    expect(closeLine({ collateral, debt: 0n }, price).over).toBe(false);
    expect(closeLine({ collateral: 0n, debt: 0n }, price)).toEqual({ amount: 0n, over: false });
  });

  it("has no amount and is not crossed without a price", () => {
    expect(closeLine({ collateral, debt: 10_000n * SCALE }, null)).toEqual({ amount: null, over: false });
  });
});
