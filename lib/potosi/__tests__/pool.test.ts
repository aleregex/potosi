import { describe, expect, it } from "vitest";
import {
  amountOut,
  arbitrageFloor,
  describeRate,
  deviationBps,
  marketOf,
  offPeg,
  price,
  ptsiToSellFor,
  sqrt,
  usdcToBuyFor,
} from "../pool";
import { MockClient } from "../mock/client";
import { MockWorld, POOL_ADDRESS } from "../mock/world";
import { SCALE as ONE } from "../units";

const even = { ptsi: 500n * ONE, usdc: 500n * ONE };

describe("amountOut", () => {
  it("matches what Soroswap's router answered on testnet", () => {
    expect(amountOut(1_000_000_001n, 5_000_000_000n, 5_000_000_000n)).toBe(831_248_957n);
  });

  it("rounds the fee up and the output down", () => {
    // A fee of 0.003 units becomes 1 whole unit, so nothing is left to swap.
    expect(amountOut(1n, 1_000n, 1_000n)).toBe(0n);
    // 1000 - 3 = 997, and 997 * 10^6 / (10^6 + 997) = 996.006...
    expect(amountOut(1_000n, 1_000_000n, 1_000_000n)).toBe(996n);
  });

  it("refuses an empty pool or nothing going in", () => {
    expect(() => amountOut(0n, 1n, 1n)).toThrow();
    expect(() => amountOut(1n, 0n, 1n)).toThrow();
  });
});

describe("price and deviation", () => {
  it("is 1 for equal reserves", () => {
    expect(price(even)).toBe(ONE);
    expect(deviationBps(even)).toBe(0n);
  });

  it("is negative when PTSI is cheap and positive when it is dear", () => {
    expect(deviationBps({ ptsi: 1_000n, usdc: 990n })).toBe(-100n);
    expect(deviationBps({ ptsi: 1_000n, usdc: 1_010n })).toBe(100n);
  });

  it("rounds a deviation away from zero and the price down", () => {
    expect(deviationBps({ ptsi: 3n * ONE, usdc: 3n * ONE - 1n })).toBe(-1n);
    expect(deviationBps({ ptsi: 3n * ONE, usdc: 3n * ONE + 1n })).toBe(1n);
    expect(price({ ptsi: 3n, usdc: 2n })).toBe(6_666_666n);
  });

  it("fails only above 100 bps", () => {
    expect(offPeg({ ptsi: 10_000n, usdc: 9_900n })).toBe(false);
    expect(offPeg({ ptsi: 10_000n, usdc: 9_899n })).toBe(true);
    expect(offPeg({ ptsi: 10_000n, usdc: 10_101n })).toBe(true);
  });
});

describe("sizing a trade", () => {
  const within = (found: bigint, target: bigint) => {
    const difference = found > target ? found - target : target - found;
    expect(difference).toBeLessThan(ONE / 1_000n);
  };

  it("sells the price down to the target and buys it back", () => {
    const low = (ONE * 95n) / 100n;
    const sold = ptsiToSellFor(low, even);
    const after = { ptsi: even.ptsi + sold, usdc: even.usdc - amountOut(sold, even.ptsi, even.usdc) };
    within(price(after), low);

    const floor = arbitrageFloor(10n);
    const paid = usdcToBuyFor(floor, after);
    const bought = amountOut(paid, after.usdc, after.ptsi);
    const back = { ptsi: after.ptsi - bought, usdc: after.usdc + paid };
    within(price(back), floor);
    expect(offPeg(back)).toBe(false);
  });

  it("asks for nothing when the price is already past the target", () => {
    expect(ptsiToSellFor(ONE, even)).toBe(0n);
    expect(usdcToBuyFor(ONE, even)).toBe(0n);
  });

  it("takes integer square roots", () => {
    expect([0n, 1n, 15n, 16n, 10n ** 30n].map(sqrt)).toEqual([0n, 1n, 3n, 4n, 10n ** 15n]);
  });
});

describe("the arbitrage floor", () => {
  it("puts the arbitrage floor below 1 by both fees", () => {
    expect(arbitrageFloor(10n)).toBe(9_960_030n);
  });
});

describe("what the app reads from a pool", () => {
  it("names the reserves, the price and how far it is from 1", () => {
    // The pool of testnet on 24 December 2026.
    expect(marketOf("C", { ptsi: 5_011_141_815n, usdc: 4_991_492_729n })).toEqual({
      available: true,
      ptsiReserve: 5_011_141_815n,
      usdcReserve: 4_991_492_729n,
      price: 9_960_789n,
      deviationBps: -40,
      ok: true,
      pool: "C",
    });
  });

  it("has no price for an empty pool", () => {
    expect(marketOf("C", { ptsi: 0n, usdc: ONE })).toEqual({ available: false });
    expect(marketOf("C", { ptsi: ONE, usdc: 0n })).toEqual({ available: false });
  });

  it("shows a rate to the nearest 4th decimal, and a difference that agrees with it", () => {
    expect(describeRate(9_960_789n)).toEqual({ rate: "0.9961", difference: "0.39%", side: "below" });
    expect(describeRate(9_960_000n)).toEqual({ rate: "0.9960", difference: "0.40%", side: "below" });
    expect(describeRate(10_200_000n)).toEqual({ rate: "1.0200", difference: "2.00%", side: "above" });
    expect(describeRate(9_999_500n)).toEqual({ rate: "1.0000", difference: "0.00%", side: "at" });
    expect(describeRate(9_999_499n)).toEqual({ rate: "0.9999", difference: "0.01%", side: "below" });
  });
});

describe("the simulated pool", () => {
  const client = () => {
    const world = new MockWorld();
    return { world, reader: new MockClient(world, "visitor") };
  };

  it("starts at 1 with 500 of each", async () => {
    const { reader } = client();
    expect(await reader.marketPrice()).toEqual({
      available: true,
      ptsiReserve: 500n * ONE,
      usdcReserve: 500n * ONE,
      price: ONE,
      deviationBps: 0,
      ok: true,
      pool: POOL_ADDRESS,
    });
  });

  it("can be moved, and says so to whoever listens", async () => {
    const { world, reader } = client();
    let changes = 0;
    world.subscribe(() => (changes += 1));
    world.movePool({ ptsi: 100n * ONE, usdc: 98n * ONE });
    expect(changes).toBe(1);
    expect(await reader.marketPrice()).toMatchObject({ price: 9_800_000n, deviationBps: -200, ok: false });
    expect(() => world.movePool({ ptsi: -1n, usdc: ONE })).toThrow();
    expect(await reader.marketPrice()).toMatchObject({ price: 9_800_000n });
  });
});
