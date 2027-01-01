// @vitest-environment node
import { describe, expect, it } from "vitest";
import { LOCAL_RATES, localRateFigures, yearlyPercent, type LocalRates } from "../../scripts/lib/local-rates";
import { collect, read } from "../../scripts/lib/readme-pages";

const rates: LocalRates = { bolivia_fx: { value: 41.53, to: "2026-11-24" }, bolivia_street: { start: { value: 8 }, end: { value: 10 } }, argentina: { value: 31.9, date: "2026-11" }, brazil: { value: 120.01 }, pay_later: { overduePercentPerDay: 0.1 } };
const start = { value: "1.00", at: "2026-01-01T00:00:00Z" };
const halfYear = { value: "1.02", at: "2026-07-02T12:00:00Z" };

describe("what saving and borrowing cost outside Potosí", () => {
  it("comes from the record, and the street's loss is what one boliviano stopped buying", () => {
    expect(localRateFigures(rates, start, halfYear)).toEqual({
      "bolivia-fx": "41.5%", "bolivia-fx-date": "24 November 2026", "bolivia-street": "20%", "argentina-inflation": "31.9%", "argentina-inflation-month": "November 2026", "brazil-rate": "120%", "brazil-loan": "1,000", "brazil-interest": "1,200", "ustry-yield": "4%", "pay-later-interest": "0.1%",
    });
  });

  it("puts the growth of the bond in a year's terms over the real time between two values", () => {
    expect(yearlyPercent(start, halfYear)).toBeCloseTo(4, 10);
    expect(() => yearlyPercent(start, { value: "1.01", at: "2026-01-20T00:00:00Z" })).toThrow("30 days");
    expect(() => yearlyPercent(halfYear, start)).toThrow("30 days");
  });

  it("gives the yield of the bond from the recorded official values, and types it nowhere", () => {
    expect(collect()["ustry-yield"]).toBe("3%");
    expect((JSON.parse(read(LOCAL_RATES)) as { ustry_yield: object }).ustry_yield).not.toHaveProperty("value");
  });

  it("has a source, a link and the day it was read for each entry taken from outside", () => {
    const { bolivia_fx, bolivia_street, argentina, brazil, stablecoins, pay_later } = JSON.parse(read(LOCAL_RATES)) as Record<string, Record<string, object>>;
    for (const entry of [bolivia_fx, bolivia_street.start, bolivia_street.end, argentina, brazil, stablecoins, pay_later]) {
      expect(entry).toMatchObject({ source: expect.stringMatching(/./), url: expect.stringMatching(/^https:\/\//), readOn: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), says: expect.stringMatching(/./) });
    }
    // The page says "up to half its value" in words.
    expect(pay_later.initialLtvPercent).toBe(50);
  });
});
