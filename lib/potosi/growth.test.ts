import { describe, expect, it } from "vitest";
import { MockClient } from "./mock/client";
import { MockWorld } from "./mock/world";
import { earnedSinceArrival } from "./earned";
import { gainedInAll, growthIn, stretchesOf } from "./growth";
import { DAY } from "./params";
import { growthOver, valueAt, worthOf } from "./statement";
import { SCALE } from "./units";

const ME = "visitor-1";
const units = (count: number) => BigInt(count) * SCALE;

async function account(prepare: (world: MockWorld) => void) {
  const world = new MockWorld();
  prepare(world);
  const client = new MockClient(world, ME);
  const [{ items }, history, price, { bond }, { collateral }] = await Promise.all([client.activityOf(ME), client.officialValues(), client.price(), client.balances(ME), client.position(ME)]);
  const bonds = bond + collateral;
  return { of: { operations: items, bonds, value: worthOf(bonds, price) }, history, accrual: price.accrual };
}

describe("how the bonds of an account grew", () => {
  it("starts at nothing and ends at what the official value went up", async () => {
    const { of, history, accrual } = await account((world) => {
      world.faucet(ME, units(1_000));
      world.advance(10 * DAY);
    });
    const { of: whose, series, gained } = growthIn("all", of, history, accrual);
    expect(whose).toBe("yours");
    expect(series[0].value).toBe(0n);
    expect(series[series.length - 1]).toEqual({ time: history.now, value: gained });
    expect(gained).toBe(earnedSinceArrival(of.operations, of.bonds, history, accrual));
    expect(gained).toBeGreaterThan(0n);
    const week = growthIn("week", of, history, accrual);
    expect(week.series[0].time).toBe(history.now - 7 * DAY);
    expect(week.gained).toBe((of.bonds * (valueAt(history, accrual, history.now)! - valueAt(history, accrual, history.now - 7 * DAY)!)) / SCALE);
    expect(week.gained).toBeLessThan(gained);
  });

  it("does not count bonds that came or went as gained", async () => {
    const { of, history, accrual } = await account((world) => {
      world.faucet(ME, units(1_000));
      world.advance(5 * DAY);
      world.faucet(ME, units(1_000));
      world.advance(5 * DAY);
      world.execute(ME, { kind: "sell", user: ME, bondAmount: units(500) });
    });
    const { series, gained } = growthIn("all", of, history, accrual);
    // The line never jumps with the bonds: it only shows what they gained.
    expect(series.every(({ value }) => value >= 0n && value <= gained)).toBe(true);
    expect(gained).toBeLessThan(units(5));
    expect(gained).toBeGreaterThan(0n);
    expect(gainedInAll(of.operations, of.bonds, history, accrual)).toBe(gained);
  });

  it("draws nothing for bonds that have just come, and one bond when the operations do not explain the account's", async () => {
    const fresh = await account((world) => world.faucet(ME, units(1_000)));
    expect(growthIn("all", fresh.of, fresh.history, fresh.accrual)).toEqual({ of: "new", series: [], gained: 0n, readings: [] });
    expect(stretchesOf(fresh.of, fresh.history, fresh.accrual)).toEqual(["ahead"]);
    const { of, history, accrual } = await account((world) => {
      world.faucet(ME, units(1_000));
      world.advance(10 * DAY);
    });
    const unknown = { ...of, bonds: of.bonds + 1n };
    const growth = growthIn("all", unknown, history, accrual);
    expect(growth.of).toBe("one");
    expect(growth.series[growth.series.length - 1].value).toBe(valueAt(history, accrual, history.now));
    expect(growth.readings[growth.readings.length - 1]).toEqual({ time: history.now, value: valueAt(history, accrual, history.now), gained: growth.gained });
    expect(gainedInAll(unknown.operations, unknown.bonds, history, accrual)).toBeNull();
  });

  it("can be read day by day, with what the bonds were worth and what they had gained", async () => {
    const { of, history, accrual } = await account((world) => {
      world.faucet(ME, units(1_000));
      world.advance(5 * DAY);
      world.execute(ME, { kind: "sell", user: ME, bondAmount: units(400) });
      world.advance(5 * DAY);
    });
    const { series, gained, readings } = growthIn("all", of, history, accrual);
    expect(readings).toHaveLength(12);
    expect(readings[0]).toMatchObject({ time: series[0].time, gained: 0n });
    expect(readings.slice(1, -1).every(({ time }) => time % DAY === 0)).toBe(true);
    expect(readings[11]).toEqual({ time: history.now, value: of.value, gained });
    // The sale is in what they were worth, and never in what they gained.
    expect(readings[4].value).toBe((units(1_000) * valueAt(history, accrual, readings[4].time)!) / SCALE);
    expect(readings[7].value).toBe((units(600) * valueAt(history, accrual, readings[7].time)!) / SCALE);
    readings.slice(1).forEach((reading, index) => expect(reading.gained).toBeGreaterThanOrEqual(readings[index].gained));
  });

  it("offers a week or a month only when the history is longer", async () => {
    const after = async (days: number) => {
      const { of, history, accrual } = await account((world) => {
        world.faucet(ME, units(1_000));
        for (let day = 0; day < days; day += 1) world.advance(DAY);
      });
      return stretchesOf(of, history, accrual);
    };
    expect(await after(4)).toEqual(["all", "ahead"]);
    expect(await after(10)).toEqual(["week", "all", "ahead"]);
    expect(await after(40)).toEqual(["week", "month", "all", "ahead"]);
  });

  it("marks the year ahead as a projection of today's rate", async () => {
    const { of, history, accrual } = await account((world) => world.faucet(ME, units(1_000)));
    const ahead = growthIn("ahead", of, history, accrual);
    expect(ahead).toMatchObject({ of: "projection", gained: growthOver(of.value, accrual, 365) });
    expect(ahead.series.map(({ value }) => value)).toEqual([of.value, of.value + ahead.gained]);
    expect(ahead.readings).toHaveLength(13);
    expect(ahead.readings[12]).toMatchObject({ value: of.value + ahead.gained, gained: ahead.gained });
  });
});
