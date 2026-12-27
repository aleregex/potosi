import { describe, expect, it } from "vitest";
import { drift, marketFigures, supply, units, VENUES, type AssetRecord } from "../../scripts/lib/market";

const asset: AssetRecord = {
  balances: { authorized: "1000.0000000", authorized_to_maintain_liabilities: "0.0000000", unauthorized: "1.5000000" },
  claimable_balances_amount: "0.5000000",
  liquidity_pools_amount: "8.0000000",
  contracts_amount: "90.0000000",
};

describe("market figures", () => {
  it("reads amounts exactly", () => {
    expect(units("1.0000001")).toBe(10_000_001n);
    expect(units("12")).toBe(120_000_000n);
    expect(() => units("-1")).toThrow("not an amount");
  });

  it("adds up everywhere the bond can be", () => {
    expect(supply(asset)).toBe(units("1100"));
  });

  it("values each use at the official value, and counts the network's own pools as swap pools", () => {
    const figures = marketFigures({
      official: 200_000_000n,
      asset,
      held: [
        { use: "lending", amount: units("3") },
        { use: "swap", amount: units("50") },
        { use: "swap", amount: units("2") },
      ],
      accounts: [units("100"), units("0"), units("700"), units("30"), units("25")],
    });
    expect(figures).toEqual({ total: 2200, lending: 6, swap: 120, largestAccount: 1400, secondAccount: 200, otherAccounts: 110, otherHolders: 2, elsewhere: 364 });
  });

  it("reports what moved too far", () => {
    const recorded = { total: 1000, lending: 5, swap: 100, largestAccount: 800, secondAccount: 50, otherAccounts: 40, otherHolders: 9, elsewhere: 5 };
    expect(drift(recorded, { ...recorded, total: 1150, lending: 9999 })).toEqual([]);
    expect(drift(recorded, { ...recorded, total: 1151 })).toHaveLength(1);
    expect(drift(recorded, { ...recorded, swap: 84 })).toHaveLength(1);
    expect(drift(recorded, { ...recorded, lending: 10_000 })).toHaveLength(1);
    expect(drift(recorded, { ...recorded, secondAccount: 75, otherAccounts: 20, otherHolders: 1, elsewhere: 0 })).toEqual([]);
    expect(drift(recorded, { ...recorded, secondAccount: 76 })).toHaveLength(1);
    expect(drift(recorded, { ...recorded, otherAccounts: 19 })).toHaveLength(1);
  });

  it("counts no contract twice", () => {
    expect(new Set(VENUES.map((venue) => venue.contract)).size).toBe(VENUES.length);
  });
});
