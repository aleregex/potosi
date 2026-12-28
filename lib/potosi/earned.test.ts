import { describe, expect, it } from "vitest";
import type { Activity } from "./activity";
import { earnedSinceArrival } from "./earned";
import { MockClient } from "./mock/client";
import { MockWorld } from "./mock/world";
import { SCALE } from "./units";

const ME = "visitor";
const DAY = 86_400;

async function read(world: MockWorld) {
  const client = new MockClient(world, ME);
  const [{ items }, history, { accrual, navAccrued }] = await Promise.all([client.activityOf(ME), client.officialValues(), client.price()]);
  return { items, history, accrual, navAccrued };
}

describe("what the bonds earned since they arrived", () => {
  it("is what each lot gained, and counts bonds in the wallet and deposited alike", async () => {
    const world = new MockWorld();
    world.faucet(ME, 1_000n * SCALE);
    const first = (await read(world)).navAccrued;
    world.execute(ME, { kind: "deposit", user: ME, amount: 400n * SCALE });
    world.advance(DAY);
    const second = (await read(world)).navAccrued;
    world.faucet(ME, 500n * SCALE);
    world.advance(DAY);
    const { items, history, accrual, navAccrued } = await read(world);
    expect(earnedSinceArrival(items, 1_500n * SCALE, history, accrual)).toBe(1_000n * (navAccrued - first) + 500n * (navAccrued - second));
    expect(navAccrued).toBeGreaterThan(second);
  });

  it("is not known when the list does not explain the bonds, or begins after the history", async () => {
    const world = new MockWorld();
    world.faucet(ME, 1_000n * SCALE);
    const { items, history, accrual } = await read(world);
    expect(earnedSinceArrival(items, 999n * SCALE, history, accrual)).toBeNull();
    expect(earnedSinceArrival([], 0n, history, accrual)).toBeNull();
    const early: Activity[] = items.map((item) => ({ ...item, time: 1 }));
    expect(earnedSinceArrival(early, 1_000n * SCALE, history, accrual)).toBeNull();
    expect(earnedSinceArrival(items, 1_000n * SCALE, { ...history, now: 1 }, accrual)).toBeNull();
  });
});
