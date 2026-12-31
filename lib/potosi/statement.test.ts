// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { askTooMuch, freeBonds, getDollars, giveBack } from "./counter";
import { mockBackend } from "./backend";
import { ErrorCode, PotosiError } from "./errors";
import { MockClient } from "./mock/client";
import { FAUCET_AMOUNT, MockWorld } from "./mock/world";
import { DAY, HOUR } from "./params";
import { TEST_BONDS_CAP, TEST_WALLET_BONDS, accountAfter, chartPoints, earnedWhileKept, missingFor, pathOperations, quickChoices, situationOf, spanOf, statementOf, testBondsLeft, tooMuch, valueSeries } from "./statement";
import { FAUCET_CAP } from "./soroban/scenario/plan";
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

  it("tells before each operation what the account will be after it", async () => {
    const steps = [["deposit", 1_000], ["mint", 300], ["repay", 100], ["withdraw", 400], ["send", 50]] as const;
    for (const [kind, whole] of steps) {
      const amount = BigInt(whole) * SCALE;
      const account = { balances: await client.balances(ME), position: await client.position(ME) };
      const told = accountAfter(account, kind, amount);
      await client.submit(kind === "send" ? { kind, user: ME, to: "somebody else", amount } : { kind, user: ME, amount });
      expect(told).toEqual({ balances: await client.balances(ME), position: await client.position(ME) });
    }
  });

  it("asks for dollars back before a withdrawal only when no bond can leave", async () => {
    await getDollars(client, ME, 300n * SCALE);
    const { statement } = await read();
    expect(missingFor(statement, "active", 1n).withdraw).toBeNull();
    expect(missingFor(statement, "active", 0n).withdraw).toBe("giveBack");
    expect(missingFor({ ...statement, owed: 0n }, "active", 0n).withdraw).toBe("halted");
    expect(missingFor({ ...statement, kept: 0n }, "active", 0n).withdraw).toBe("deposit");
  });

  it("names the situation of the account", async () => {
    const base = (await read()).statement;
    const of = (changes: Partial<typeof base>) => situationOf({ ...base, ...changes });
    const cent = SCALE / 100n;
    expect(situationOf(base)).toBe("canTake");
    expect(of({ available: cent })).toBe("canTake");
    expect(of({ available: cent - 1n })).toBe("blocked");
    expect(of({ limit: 0n, available: 0n })).toBe("blocked");
    expect(of({ bonds: 0n, limit: 0n, available: 0n })).toBe("noBonds");
    expect(of({ owed: 1n, available: cent })).toBe("owing");
    expect(of({ owed: base.limit, available: 0n })).toBe("owingFull");
    expect(of({ owed: 1n, limit: 0n, available: 0n })).toBe("owingPaused");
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
    const { statement: owing } = await read();
    await giveBack(client, ME, 300n * SCALE);
    await freeBonds(client, ME);
    expect(await client.balances(ME)).toMatchObject({ bond: TEST_WALLET_BONDS, ptsi: 0n });
    const { statement } = await read();
    expect(statement).toMatchObject({ owed: 0n, usedShare: 0, kept: 0n, bonds: TEST_WALLET_BONDS });
    // Wherever the bonds are, they are worth the same and allow the same.
    expect([statement.value, statement.limit]).toEqual([owing.value, owing.limit]);
    // Nothing is left to free, so once more changes nothing.
    await freeBonds(client, ME);
    expect((await client.activityOf(ME)).items.map(({ kind }) => kind)).toEqual(["withdraw", "repay", "mint", "deposit", "faucet"]);
    await getDollars(client, ME, 100n * SCALE);
    expect((await read()).statement).toMatchObject({ owed: 100n * SCALE, kept: TEST_WALLET_BONDS });
  });

  it("deposits once when the second half is tried again", async () => {
    await client.submit({ kind: "deposit", user: ME, amount: TEST_WALLET_BONDS });
    await getDollars(client, ME, 100n * SCALE);
    expect((await client.activityOf(ME)).items.map(({ kind }) => kind)).toEqual(["mint", "deposit", "faucet"]);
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

  it("is refused for the amount, with the bonds in, and leaves them free", async () => {
    // The very limit is allowed at the moment of the request, so the refusal is about the rest.
    const simulate = client.simulate.bind(client);
    const allowed: bigint[] = [];
    vi.spyOn(client, "simulate").mockImplementation(async (operation) => {
      const { available } = await client.limit(ME);
      await simulate({ kind: "mint", user: ME, amount: available });
      allowed.push(available);
      return simulate(operation);
    });
    const refusal = await askTooMuch(client, ME);
    expect(allowed).toEqual([refusal.limit]);
    expect(refusal.limit).toBeGreaterThan(0n);
    expect(await client.balances(ME)).toMatchObject({ bond: TEST_WALLET_BONDS, ptsi: 0n });
    expect((await client.position(ME)).collateral).toBe(0n);
  });

  it("frees the bonds when the vault answers something else, and keeps the answer when they cannot be freed", async () => {
    vi.spyOn(client, "simulate").mockRejectedValueOnce(new PotosiError("NetworkUnavailable"));
    await expect(askTooMuch(client, ME)).rejects.toMatchObject({ errorName: "NetworkUnavailable" });
    expect((await client.balances(ME)).bond).toBe(TEST_WALLET_BONDS);

    const submit = client.submit.bind(client);
    vi.spyOn(client, "submit").mockImplementation(async (operation) => {
      if (operation.kind === "withdraw") throw new PotosiError("NetworkUnavailable");
      return submit(operation);
    });
    expect((await askTooMuch(client, ME)).code).toBe(ErrorCode.AboveLimit);
    expect((await client.position(ME)).collateral).toBe(TEST_WALLET_BONDS);
  });

  it("asks for about a tenth more, in whole dollars", () => {
    expect(tooMuch(900n * SCALE)).toBe(990n * SCALE);
    expect(tooMuch(976_500_0000n)).toBe(1_074n * SCALE);
    expect(tooMuch(SCALE)).toBe(2n * SCALE);
  });
});

describe("the operations of the path", () => {
  const kinds = async () => pathOperations((await client.activityOf(ME)).items).map(({ kind }) => kind);

  it("lists what happened since the bonds went in for the last dollars, oldest first", async () => {
    expect(await kinds()).toEqual([]);
    await getDollars(client, ME, 300n * SCALE);
    expect(await kinds()).toEqual(["deposit", "mint"]);
    await giveBack(client, ME, 300n * SCALE);
    await freeBonds(client, ME);
    expect(await kinds()).toEqual(["deposit", "mint", "repay", "withdraw"]);
    await askTooMuch(client, ME);
    expect(await kinds()).toEqual(["deposit", "mint", "repay", "withdraw", "deposit", "withdraw"]);
    await getDollars(client, ME, 100n * SCALE);
    expect(await kinds()).toEqual(["deposit", "mint"]);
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
    expect((await second.client(account).activityOf(account)).items.map(({ kind }) => kind)).toEqual(["mint", "deposit", "faucet"]);
    expect(second.reset().restore()).toBeNull();
  });

  it("finds an account that came in with nothing, and gives it test bonds once", async () => {
    const storage = memoryStore();
    const account = await mockBackend(undefined, storage).enter(0n);
    const second = mockBackend(undefined, storage);
    expect(second.restore()).toBe(account);
    const client = second.client(account);
    expect(await client.balances(account)).toEqual({ bond: 0n, ptsi: 0n });
    expect((await client.activityOf(account)).items).toEqual([]);
    await second.takeTestBonds(account, TEST_WALLET_BONDS);
    // Asked again after an answer that was lost, it has nothing to add.
    await second.takeTestBonds(account, TEST_WALLET_BONDS);
    expect((await client.balances(account)).bond).toBe(TEST_WALLET_BONDS);
    expect((await client.activityOf(account)).items).toMatchObject([{ kind: "faucet", amount: TEST_WALLET_BONDS, explorerUrl: null }]);
  });

  it("starts anew when what was kept cannot be read", () => {
    const storage = memoryStore();
    storage.setItem("potosi.mock.world", '{"state":{}}');
    storage.setItem("potosi.mock.account", "demo-old");
    expect(mockBackend(undefined, storage).restore()).toBeNull();
  });
});

describe("the four actions' figures", () => {
  it("knows how many bonds are where, and what the deposited ones allow alone", async () => {
    const world = new MockWorld();
    world.faucet("me", TEST_WALLET_BONDS);
    const client = new MockClient(world, "me");
    await client.deposit("me", 400n * SCALE);
    await client.mint("me", 100n * SCALE);
    const read = async () => statementOf({ balances: await client.balances("me"), position: await client.position("me") }, await client.price());
    const statement = await read();
    expect(statement).toMatchObject({ wallet: 600n * SCALE, kept: 400n * SCALE });
    expect(statement.ready).toBe((await client.limit("me")).available);
    expect(statement.available).toBeGreaterThan(statement.ready);
  });

  it("counts the faucet's cap as both networks do", async () => {
    expect(TEST_BONDS_CAP).toBe(FAUCET_AMOUNT);
    expect(TEST_BONDS_CAP).toBe(FAUCET_CAP);
    const world = new MockWorld();
    const client = new MockClient(world, "me");
    const left = async () => testBondsLeft((await client.activityOf("me")).items, TEST_WALLET_BONDS);
    world.faucet("me", TEST_BONDS_CAP - TEST_WALLET_BONDS);
    expect(await left()).toBe(true);
    world.faucet("me", TEST_WALLET_BONDS);
    expect(await left()).toBe(false);
  });
});
