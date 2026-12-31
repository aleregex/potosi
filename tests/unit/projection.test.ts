// @vitest-environment node
import { describe, expect, it } from "vitest";
import { PROJECTION_YEARS, SCALE, earningsAt, growthOver, projectedWorth } from "@/lib/potosi";

/** 0.008% a day, which is 2.92% a year. */
const accrual = { ratePerDay: 800n, capSecs: 7 * 86_400 };

describe("what the bonds would be worth in some years", () => {
  it("is drawn for one, five and ten years", () => {
    expect(PROJECTION_YEARS).toEqual([1, 5, 10]);
    expect(projectedWorth(1_000n * SCALE, accrual).map(({ years }) => years)).toEqual([1, 5, 10]);
  });

  it("adds a year of today's rate for each year, without compounding", () => {
    const value = 1_000n * SCALE;
    const [one, five, ten] = projectedWorth(value, accrual);
    expect(one).toEqual({ years: 1, gained: 292_000_000n, worth: 10_292_000_000n });
    expect(five).toEqual({ years: 5, gained: 1_460_000_000n, worth: 11_460_000_000n });
    expect(ten).toEqual({ years: 10, gained: 2_920_000_000n, worth: 12_920_000_000n });
  });

  it("agrees with what a year earns, and with the growth over the same days", () => {
    const value = 39_631_234_567n;
    const [one, , ten] = projectedWorth(value, accrual);
    expect(one.gained).toBe(earningsAt(value, accrual).year);
    expect(ten.gained).toBe(growthOver(value, accrual, 3_650));
    expect(ten.worth).toBe(value + ten.gained);
  });

  it("rounds down, to the last digit", () => {
    // 1234567 * 800 * 365 / 10^7 = 36049.3564
    expect(projectedWorth(1_234_567n, accrual, [1])).toEqual([{ years: 1, gained: 36_049n, worth: 1_270_616n }]);
    expect(projectedWorth(1n, accrual, [1, 10])).toEqual([{ years: 1, gained: 0n, worth: 1n }, { years: 10, gained: 0n, worth: 1n }]);
  });

  it("is nothing for no bonds, and the value itself at a rate of zero", () => {
    expect(projectedWorth(0n, accrual)).toEqual([1, 5, 10].map((years) => ({ years, gained: 0n, worth: 0n })));
    expect(projectedWorth(5n * SCALE, { ...accrual, ratePerDay: 0n }, [10])).toEqual([{ years: 10, gained: 0n, worth: 5n * SCALE }]);
  });
});
