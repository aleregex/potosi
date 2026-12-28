import { describe, expect, it } from "vitest";
import { MockClient } from "./mock/client";
import { MockWorld } from "./mock/world";
import { earningsAt, paceOf } from "./pace";
import { DAY, DEFAULT_PARAMS } from "./params";
import { formatYearlyRate } from "./present";
import { growthOver, valueSeries } from "./statement";
import { SCALE } from "./units";

const accrual = { ratePerDay: DEFAULT_PARAMS.accrualRatePerDay, capSecs: DEFAULT_PARAMS.accrualCapSecs };

describe("what bonds earn at today's rate", () => {
  it("is the rate on their value for a day and a year, and a twelfth of the year for a month", () => {
    // 1,000 dollars at 2.92% a year.
    expect(earningsAt(1_000n * SCALE, accrual)).toEqual({ day: 800_000n, month: 24_333_333n, year: 292_000_000n });
    expect(earningsAt(0n, accrual)).toEqual({ day: 0n, month: 0n, year: 0n });
  });
});

describe("the pace of a stretch", () => {
  const over = (days: number, from: bigint, to: bigint) => [{ time: 0, value: from }, { time: days * DAY, value: to }];

  it("gives the rule its own rate back", () => {
    const value = 1_000n * SCALE;
    expect(paceOf(over(30, value, value + growthOver(value, accrual, 30)))).toBe(accrual.ratePerDay);
  });

  it("is told by the ends alone, and falls when the value does", () => {
    const [first, last] = over(10, 1_000n * SCALE, 1_010n * SCALE);
    expect(paceOf([first, { time: DAY, value: 5n * SCALE }, last])).toBe(10_000n);
    expect(paceOf(over(10, 1_000n * SCALE, 990n * SCALE))).toBe(-10_000n);
    expect(paceOf(over(10, SCALE, SCALE))).toBe(0n);
  });

  it("is not told for less than a day, nor from nothing", () => {
    expect(paceOf([])).toBeNull();
    expect(paceOf(over(0.99, SCALE, 2n * SCALE))).toBeNull();
    expect(paceOf(over(1, SCALE, SCALE + 800n))).toBe(800n);
    expect(paceOf(over(30, 0n, SCALE))).toBeNull();
  });

  it("explains why the history of the simulation grew faster than today's rate", async () => {
    const client = new MockClient(new MockWorld(), "visitor");
    const [history, price] = await Promise.all([client.officialValues(), client.price()]);
    const pace = paceOf(valueSeries(history, price.accrual, SCALE, 30))!;
    expect(pace).toBeGreaterThan(price.accrual.ratePerDay);
    expect(formatYearlyRate(pace, "es")).toMatch(/^4,\d\d%$/);
  });
});
