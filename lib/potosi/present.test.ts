// @vitest-environment node
import { describe, expect, it } from "vitest";
import { DEFAULT_PARAMS, DAY } from "./params";
import { certificateNumber, formatCount, formatExact, formatMoney, formatShare, formatWhen, formatWhole, formatYearlyRate } from "./present";
import { SCALE } from "./units";

describe("figures in two languages", () => {
  it("writes money with a sign and two decimals, and cuts the rest", () => {
    expect(formatMoney(10_846_899_999n, "es")).toBe("$1.084,68");
    expect(formatMoney(10_846_899_999n, "en")).toBe("$1,084.68");
    expect(formatMoney(0n, "es")).toBe("$0,00");
  });

  it("writes amounts inside a sentence without needless decimals", () => {
    expect(formatCount(300n * SCALE, "es")).toBe("300");
    expect(formatCount(300n * SCALE + SCALE / 2n, "es")).toBe("300,50");
    expect(formatCount(1_000n * SCALE, "en")).toBe("1,000");
    expect(formatWhole(976n * SCALE + 9_000_000n, "es")).toBe("976");
  });

  it("writes an amount that moves with every decimal it has", () => {
    expect(formatExact(1_000n * SCALE, "es")).toBe("1.000");
    expect(formatExact(300n * SCALE + SCALE / 2n, "es")).toBe("300,50");
    expect(formatExact(4_873_271_889n, "es")).toBe("487,3271889");
    expect(formatExact(1n, "en")).toBe("0.0000001");
  });

  it("writes shares and the yearly rate of the accrual rule", () => {
    expect(formatShare(9_000, "es")).toBe("90%");
    expect(formatYearlyRate(DEFAULT_PARAMS.accrualRatePerDay, "es")).toBe("2,92%");
    expect(formatYearlyRate(DEFAULT_PARAMS.accrualRatePerDay, "en")).toBe("2.92%");
    // 5.0005% a year: the zeros stay.
    expect(formatYearlyRate(1_370n, "en")).toBe("5.00%");
    expect(formatYearlyRate(14n, "en")).toBe("0.05%");
  });

  it("names the weekday, and the date once it is not this week's", () => {
    const now = Date.UTC(2026, 11, 19, 12) / 1000;
    expect(formatWhen(now, now, "es")).toMatch(/^sábado, \d\d:\d\d$/);
    expect(formatWhen(now - 8 * DAY, now, "es")).toMatch(/diciembre/);
  });

  it("numbers a certificate from the address, always the same", () => {
    expect(certificateNumber("GABC")).toMatch(/^\d{6}$/);
    expect(certificateNumber("GABC")).toBe(certificateNumber("GABC"));
    expect(certificateNumber("GABC")).not.toBe(certificateNumber("GABD"));
  });
});
