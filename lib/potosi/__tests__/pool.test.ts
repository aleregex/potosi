import { describe, expect, it } from "vitest";
import {
  amountOut,
  arbitrageFloor,
  deviationBps,
  offPeg,
  price,
  ptsiToSellFor,
  sqrt,
  usdcToBuyFor,
} from "../pool";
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
