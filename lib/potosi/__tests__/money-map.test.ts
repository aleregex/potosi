import { describe, expect, it } from "vitest";
import { MockClient } from "../mock/client";
import { MockWorld } from "../mock/world";
import { MOST_BARS, MOST_COINS, amountBetween, moneyMap } from "../money-map";
import { sampleStory } from "../sample-story";
import { STORY_BONDS, STORY_LENGTH, STORY_OPENING, movements, replayPictured } from "../story";
import { units } from "./helpers";

const price = { mintPrice: 10_850_000n, maxLtvBps: 9_000 }; // 1.0850000, 90%
/** 1,000 locked bonds are worth 1,085.00: the limit is 976.50 and the close line 998.20. */
const LIMIT = 9_765_000_000n;
const LINE = 9_982_000_000n;
const money = (bond: bigint, ptsi: bigint, collateral: bigint, debt: bigint) => ({ bond, ptsi, collateral, debt });
const owing = (debt: bigint) => moneyMap(money(0n, 0n, units(1_000), debt), price);

describe("money map", () => {
  it("has nothing to measure when nothing is locked", () => {
    expect(moneyMap(money(units(10_000), 0n, 0n, 0n), price)).toMatchObject({
      empty: true,
      value: 0n,
      owed: 0,
      limit: null,
      close: null,
      state: "fine",
    });
  });

  it("measures the debt, the limit and the close line against the value of the locked bonds", () => {
    const map = owing(units(500));
    expect(map).toMatchObject({ empty: false, value: units(1_085), limit: 0.9, close: 0.92, state: "fine" });
    expect(map.owed).toBeCloseTo(500 / 1_085, 5);
  });

  it("puts the debt exactly on the mark at the limit", () => {
    expect(owing(LIMIT)).toMatchObject({ owed: 0.9, limit: 0.9, state: "fine" });
  });

  it("tells above the limit from over the close line, one unit apart", () => {
    expect(owing(LIMIT + 1n).state).toBe("above-limit");
    expect(owing(LINE).state).toBe("above-limit");
    expect(owing(LINE + 1n).state).toBe("above-close");
  });

  it("moves the limit with the age of the price and leaves the close line alone", () => {
    const aged = moneyMap(money(0n, 0n, units(1_000), units(500)), { ...price, maxLtvBps: 8_500 });
    expect(aged).toMatchObject({ limit: 0.85, close: 0.92 });
    const paused = moneyMap(money(0n, 0n, units(1_000), units(500)), { ...price, maxLtvBps: 0 });
    expect(paused).toMatchObject({ limit: 0, close: 0.92, state: "above-limit" });
  });

  it("never goes past the end, however much is owed", () => {
    expect(owing(units(5_000)).owed).toBe(1);
  });

  it("claims nothing without a price", () => {
    const unknown = { empty: false, value: null, owed: 0, limit: null, close: null, state: "fine" };
    expect(moneyMap(money(0n, 0n, units(1_000), units(500)), { mintPrice: null, maxLtvBps: 9_000 })).toMatchObject(unknown);
    expect(moneyMap(money(0n, 0n, units(1_000), units(500)), null)).toMatchObject(unknown);
  });

  it("draws the bonds of the wallet and the vault in bars of the same size", () => {
    const map = moneyMap(money(units(9_000), units(500), units(1_000), units(500)), price);
    expect(map.walletBars).toEqual({ each: units(1_000), count: 9 });
    expect(map.lockedBars).toEqual({ each: units(1_000), count: 1 });
    expect(map.coins).toEqual({ each: units(100), count: 5 });
  });

  it("always has room for the pieces, and cuts the last one", () => {
    for (const amount of [0, 1, 15, 16, 1_082, 15_001, 9_999_999]) {
      const map = moneyMap(money(units(amount), units(amount), 0n, 0n), price);
      expect(map.walletBars.count).toBeLessThanOrEqual(MOST_BARS);
      expect(map.coins.count).toBeLessThanOrEqual(MOST_COINS);
    }
    expect(moneyMap(money(8_915_600_000n, 0n, 1_084_400_000n, 0n), price).walletBars).toEqual({ each: units(100), count: 8.91 });
  });
});

describe("amountBetween", () => {
  it("starts and ends exactly on the two numbers, in both directions", () => {
    expect(amountBetween(3n, 7_000_000_001n, 0)).toBe(3n);
    expect(amountBetween(3n, 7_000_000_001n, 1)).toBe(7_000_000_001n);
    expect(amountBetween(units(10), units(20), 0.5)).toBe(units(15));
    expect(amountBetween(units(20), units(10), 0.5)).toBe(units(15));
  });
});

describe("the sample story", () => {
  it("has the numbers the guided story really produces", async () => {
    const world = new MockWorld();
    world.faucet("visitor", STORY_BONDS);
    const { money: steps } = await replayPictured(STORY_LENGTH, {
      client: new MockClient(world, "visitor"),
      account: "visitor",
      jumpToSunday: () => world.advanceToWeekday(0),
    });
    const frames = sampleStory();
    expect(frames.map((frame) => frame.money)).toEqual([STORY_OPENING, ...steps.map((step) => step.after)]);
    const { mintPrice, maxLtvBps } = world.price();
    expect(frames[STORY_LENGTH].price).toEqual({ mintPrice, maxLtvBps });
  });

  it("moves something in every step but Sunday's", () => {
    const frames = sampleStory();
    const moved = frames.slice(1).map((frame, index) => movements(frames[index].money, frame.money).length);
    expect(moved).toEqual([1, 1, 0, 1, 2]);
  });
});
