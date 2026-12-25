// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { askTooMuch, getDollars, giveBack } from "./counter";
import { mockBackend } from "./backend";
import { ErrorCode } from "./errors";
import { MockClient } from "./mock/client";
import { MockWorld } from "./mock/world";
import { DAY, HOUR } from "./params";
import { TEST_WALLET_BONDS, chartPoints, earnedWhileKept, quickChoices, spanOf, statementOf, tooMuch, valueSeries } from "./statement";
import { memoryStore } from "./storage";
import { SCALE } from "./units";

const ME = "visitor";
let world: MockWorld;
let client: MockClient;

beforeEach(() => {
  world = new MockWorld();
  world.faucet(ME, TEST_WALLET_BONDS);
  client = new MockClient(world, ME);
});

const read = async () => {
  const [balances, position, price] = await Promise.all([client.balances(ME), client.position(ME), client.price()]);
  return { price, statement: statementOf({ balances, position }, price) };
};

describe("the visitor's statement", () => {
  it("offers before any deposit what the vault then allows", async () => {
    const before = (await read()).statement;
    await getDollars(client, ME, 300n * SCALE);
    const { statement } = await read();
    const limit = await client.limit(ME);
    expect(before.limit).toBe(limit.maxDebt);
    expect(statement).toMatchObject({ owed: 300n * SCALE, available: limit.available, returnable: 300n * SCALE, bonds: TEST_WALLET_BONDS });
  });

  it("counts what the bonds earned since 00:00 UTC, and starts again the next day", async () => {
    world.advance(DAY);
    const { price, statement } = await read();
    const midnight = Math.floor(price.now / DAY) * DAY;
    expect(statement.earnedToday).toBeGreaterThan(0n);
    world.advance(midnight + DAY - price.now);
    expect((await read()).statement.earnedToday).toBe(0n);
  });

  it("gives everything back and frees the bonds", async () => {
    await getDollars(client, ME, 300n * SCALE);
    await giveBack(client, ME, 300n * SCALE);
    expect((await read()).statement).toMatchObject({ owed: 0n, usedShare: 0 });
  });

  it("deposits once when the second half is tried again", async () => {
    await client.submit({ kind: "deposit", user: ME, amount: TEST_WALLET_BONDS });
    await getDollars(client, ME, 100n * SCALE);
    expect((await client.activityOf(ME)).items.map(({ kind }) => kind)).toEqual(["mint", "deposit"]);
  });
});

describe("a request over the limit", () => {
  it("is refused by the vault and moves nothing", async () => {
    await getDollars(client, ME, 300n * SCALE);
    await giveBack(client, ME, 300n * SCALE);
    const { maxDebt } = await client.limit(ME);
    const refusal = await askTooMuch(client, ME);
    expect(refusal).toMatchObject({ limit: maxDebt, received: 0n, code: ErrorCode.AboveLimit });
    expect(refusal.asked).toBeGreaterThan(maxDebt);
  });

  it("asks for about a tenth more, in whole dollars", () => {
    expect(tooMuch(900n * SCALE)).toBe(990n * SCALE);
    expect(tooMuch(976_500_0000n)).toBe(1_074n * SCALE);
    expect(tooMuch(SCALE)).toBe(2n * SCALE);
  });
});

describe("the value over time", () => {
  it("covers thirty days in the simulation, ends at today's value and never falls", async () => {
    const { price, statement } = await read();
    const series = valueSeries(await client.officialValues(), price.accrual, TEST_WALLET_BONDS, 30);
    expect(spanOf(series)).toEqual({ unit: "days", count: 30 });
    expect(series.at(-1)?.value).toBe(statement.value);
    series.slice(1).forEach(({ value, time }, i) => {
      expect(time).toBeGreaterThanOrEqual(series[i].time);
      expect(value).toBeGreaterThanOrEqual(series[i].value - SCALE);
    });
  });

  it("shows only the time there is", () => {
    const now = 100 * DAY;
    const history = { now, values: [{ nav: SCALE, timestamp: now - 5 * HOUR, since: now - 5 * HOUR }] };
    const series = valueSeries(history, { ratePerDay: 800n, capSecs: 7 * DAY }, SCALE, 30);
    expect(spanOf(series)).toEqual({ unit: "hours", count: 5 });
    expect(chartPoints(series, 320, 36, 6)).toEqual([[0, 30], [320, 6]]);
    // Against a month's growth, five hours are almost flat.
    const [, [, end]] = chartPoints(series, 320, 36, 6, 30n * 800n);
    expect(end).toBeGreaterThan(29);
  });

  it("knows what the bonds earned while they were kept", async () => {
    await getDollars(client, ME, 300n * SCALE);
    const { accrual } = await client.price();
    const earned = async (kept: bigint) =>
      earnedWhileKept((await client.activityOf(ME)).items, kept, await client.officialValues(), accrual);
    expect(await earned(TEST_WALLET_BONDS)).toBe(0n);
    world.advance(DAY);
    expect(await earned(TEST_WALLET_BONDS)).toBeGreaterThan(0n);
    expect(await earned(TEST_WALLET_BONDS + 1n)).toBeNull();
  });
});

describe("quick choices", () => {
  it.each([
    [900n, [100n, 300n, 500n, 900n]],
    [976n, [100n, 300n, 500n, 976n]],
    [250n, [100n, 250n]],
    [7n, [1n, 3n, 5n, 7n]],
    [0n, []],
  ])("under a limit of %s", (limit, choices) => {
    expect(quickChoices(limit * SCALE + 5n)).toEqual(choices.map((choice) => choice * SCALE));
  });
});

describe("the simulation after a reload", () => {
  it("finds the visitor, their account and their operations again", async () => {
    const storage = memoryStore();
    const first = mockBackend(undefined, storage);
    const account = await first.enter(TEST_WALLET_BONDS);
    await getDollars(first.client(account), account, 300n * SCALE);

    const second = mockBackend(undefined, storage);
    expect(second.restore()).toBe(account);
    expect(await second.client(account).balances(account)).toEqual(await first.client(account).balances(account));
    expect((await second.client(account).activityOf(account)).items).toHaveLength(2);
    expect(second.reset().restore()).toBeNull();
  });

  it("starts anew when what was kept cannot be read", () => {
    const storage = memoryStore();
    storage.setItem("potosi.mock.world", '{"state":{}}');
    storage.setItem("potosi.mock.account", "demo-old");
    expect(mockBackend(undefined, storage).restore()).toBeNull();
  });
});
