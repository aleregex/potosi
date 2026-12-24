import { describe, expect, it } from "vitest";
import { SCALE, formatAmount, formatBps, mulDivCeil, mulDivFloor, parseAmount, toInputValue } from "../units";

describe("fixed-point units (7 decimals)", () => {
  it("parses whole numbers, decimals and thousands separators", () => {
    expect(parseAmount("1")).toBe(SCALE);
    expect(parseAmount("0.0000001")).toBe(1n);
    expect(parseAmount("1,250.5")).toBe(12_505_000_000n);
    expect(parseAmount(" 42 ")).toBe(420_000_000n);
  });

  it("refuses anything that is not a plain non-negative number", () => {
    for (const text of ["", "abc", "-1", "1e5", "1.", ".5", "1.2.3", "0.00000001"]) {
      expect(parseAmount(text), text).toBeNull();
    }
  });

  it("formats without ever rounding up", () => {
    expect(formatAmount(12_505_000_000n)).toBe("1,250.50");
    expect(formatAmount(19_999_999n, { maxDecimals: 2 })).toBe("1.99");
    // Two decimals by default; the full precision is there when asked for.
    expect(formatAmount(1n)).toBe("0.00");
    expect(formatAmount(1n, { maxDecimals: 7 })).toBe("0.0000001");
    expect(formatAmount(19_999_999n)).toBe("1.99");
    expect(formatAmount(1_084_357_000n)).toBe("108.43");
    expect(formatAmount(9_765_000_000n)).toBe("976.50");
    expect(formatAmount(0n)).toBe("0.00");
    expect(formatAmount(-15_000_000n)).toBe("-1.50");
    expect(formatAmount(10_850_045n, { minDecimals: 7 })).toBe("1.0850045");
  });

  it("round-trips through the input format", () => {
    for (const value of [0n, 1n, 9_765_000_000n, 123_456_789_012_345n]) {
      expect(parseAmount(toInputValue(value))).toBe(value);
    }
  });

  it("rounds down with mulDivFloor and up with mulDivCeil", () => {
    expect(mulDivFloor(10n, 1n, 3n)).toBe(3n);
    expect(mulDivCeil(10n, 1n, 3n)).toBe(4n);
    expect(mulDivCeil(9n, 1n, 3n)).toBe(3n);
    expect(mulDivCeil(0n, 5n, 3n)).toBe(0n);
    expect(() => mulDivFloor(1n, 1n, 0n)).toThrow(RangeError);
    expect(() => mulDivCeil(-1n, 1n, 2n)).toThrow(RangeError);
  });

  it("formats basis points as a percentage", () => {
    expect(formatBps(9000)).toBe("90%");
    expect(formatBps(8850)).toBe("88.5%");
    expect(formatBps(20)).toBe("0.2%");
    expect(formatBps(0)).toBe("0%");
  });
});
