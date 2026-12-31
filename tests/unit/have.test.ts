// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MockWorld, SCALE, statementOf, worthOf } from "@/lib/potosi";

/** The one figure of Home: `have` of the statement. */
describe("what an account has in all", () => {
  const price = new MockWorld().price();
  const have = (bond: bigint, ptsi: bigint, collateral: bigint, debt: bigint) => statementOf({ balances: { bond, ptsi }, position: { collateral, debt, state: "active" } }, price).have;
  const all = worthOf(1_000n * SCALE, price);

  it("is zero with nothing, and the dollars alone when there is nothing else", () => {
    expect(have(0n, 0n, 0n, 0n)).toBe(0n);
    expect(have(0n, 25n * SCALE, 0n, 0n)).toBe(25n * SCALE);
  });

  it("is the same with the bonds set aside or not, and after borrowing: the dollars come with the debt", () => {
    expect(all).toBeGreaterThan(0n);
    expect(have(1_000n * SCALE, 0n, 0n, 0n)).toBe(all);
    expect(have(400n * SCALE, 300n * SCALE, 600n * SCALE, 300n * SCALE)).toBe(all);
  });

  it("goes under zero, to the last digit, when more is owed than there is", () => {
    expect(have(1_000n * SCALE, 0n, 0n, 1n)).toBe(all - 1n);
    expect(have(0n, 0n, 1_000n * SCALE, all + 7n)).toBe(-7n);
    expect(have(0n, 0n, 0n, 5n * SCALE)).toBe(-5n * SCALE);
  });
});
