import { describe, expect, it } from "vitest";
import { readAmount, type AmountFault } from "./amount";
import { formatExact } from "./present";
import { SCALE } from "./units";

const units = (whole: number) => BigInt(whole) * SCALE;

describe("an amount that somebody typed", () => {
  it.each<[string, bigint, bigint]>([
    // text, in Spanish, in English
    ["300", units(300), units(300)],
    [" $ 300 ", units(300), units(300)],
    ["007", units(7), units(7)],
    ["0", 0n, 0n],
  ])("%j is the same in both languages", (text, es, en) => {
    expect(readAmount(text, "es")).toEqual({ amount: es });
    expect(readAmount(text, "en")).toEqual({ amount: en });
  });

  it.each<["es" | "en", string, bigint]>([
    ["es", "300,5", 3_005_000_000n],
    ["es", "1.234", units(1_234)],
    ["es", "1.234,56", 12_345_600_000n],
    ["es", "1.234.567,8", 12_345_678_000_000n],
    ["es", "1,234", 12_340_000n],
    ["es", ",5", 5_000_000n],
    ["es", "5,", units(5)],
    ["es", "0,0000001", 1n],
    ["es", "1,2345678", 12_345_678n],
    ["en", "300.5", 3_005_000_000n],
    ["en", "1,234", units(1_234)],
    ["en", "1,234.56", 12_345_600_000n],
    ["en", "1,234,567.8", 12_345_678_000_000n],
    ["en", "1.234", 12_340_000n],
    ["en", ".5", 5_000_000n],
    ["en", "5.", units(5)],
    ["en", "0.0000001", 1n],
  ])("in %s, %j", (locale, text, amount) => expect(readAmount(text, locale)).toEqual({ amount }));

  it.each<["es" | "en", string, AmountFault]>([
    ["es", "", "empty"],
    ["es", "  ", "empty"],
    ["en", "$", "empty"],
    ["es", "abc", "notANumber"],
    ["es", "-5", "notANumber"],
    ["es", "1e3", "notANumber"],
    ["en", "1 000", "notANumber"],
    ["en", "0x10", "notANumber"],
    ["es", ",", "notANumber"],
    ["en", "٣", "notANumber"],
    // The three that moved another amount than the one typed.
    ["es", "0.00000001", "marks"],
    ["en", "0.00000001", "tooManyDecimals"],
    ["es", "1.23456789", "marks"],
    ["en", "1.23456789", "tooManyDecimals"],
    ["es", "0,00000001", "tooManyDecimals"],
    ["en", "0,00000001", "marks"],
    ["es", "1,23456789", "tooManyDecimals"],
    ["en", "1,23456789", "marks"],
    // Marks of the other language, or out of place.
    ["es", "300.5", "marks"],
    ["en", "300,5", "marks"],
    ["es", "1,234.5", "marks"],
    ["en", "1.234,5", "marks"],
    ["es", "1,2,3", "marks"],
    ["en", "1.2.3", "marks"],
    ["es", "1234.567", "marks"],
    ["en", "1,23,456", "marks"],
    ["es", ".500", "marks"],
    ["es", "0.500", "marks"],
    ["en", "1,,000", "marks"],
  ])("in %s, %j is refused", (locale, text, fault) => expect(readAmount(text, locale)).toEqual({ fault }));

  it("reads back what the screens write, to the last digit", () => {
    let seed = 7n;
    for (let round = 0; round < 500; round += 1) {
      seed = (seed * 6_364_136_223_846_793_005n + 1_442_695_040_888_963_407n) % 2n ** 64n;
      const amount = seed % 10n ** BigInt(1 + (round % 18));
      for (const locale of ["es", "en"] as const) expect(readAmount(formatExact(amount, locale), locale)).toEqual({ amount });
    }
  });
});
