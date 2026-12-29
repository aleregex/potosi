import { describe, expect, it } from "vitest";
import { percentOf, proposedAmount, shareOf } from "./share";
import { SCALE } from "./units";

const MOST = 9_765_000_000n;
const PERCENTS = Array.from({ length: 101 }, (_, percent) => percent);

describe("a share of the most there is", () => {
  it("is cut to hundredths, and all of it is exact", () => {
    expect([25, 50, 75, 100].map((percent) => shareOf(MOST, percent))).toEqual([2_441_200_000n, 4_882_500_000n, 7_323_700_000n, MOST]);
    expect(shareOf(12_345_678n, 100)).toBe(12_345_678n);
    expect([shareOf(MOST, 0), shareOf(MOST, -5), shareOf(0n, 50), shareOf(MOST, 140)]).toEqual([0n, 0n, 0n, MOST]);
  });

  it("is never more than that part, and comes back as the same percent when there is room for it", () => {
    for (const most of [1n, 99_999n, 100_001n, 12_345_678n, 10n * SCALE + 1n, 33n * SCALE + 7n, MOST, 10n ** 18n - 1n]) {
      for (const percent of PERCENTS) {
        const amount = shareOf(most, percent);
        expect(amount * 100n).toBeLessThanOrEqual(most * BigInt(percent));
        expect(percentOf(amount, most)).toBeLessThanOrEqual(percent);
        if (most > 10n * SCALE) expect(percentOf(amount, most)).toBe(percent);
      }
    }
  });

  it("is proposed as a round amount, and never as more than half", () => {
    const of = (most: bigint) => proposedAmount(most);
    expect([of(MOST), of(97_650_000_000n), of(14_264_900_000n), of(30_010_000_000n), of(19_000_000n), of(0n)]).toEqual([300n * SCALE, 3_000n * SCALE, 7_132_400_000n, 1_000n * SCALE, 9_500_000n, 0n]);
    for (let most = 1n; most < 10n ** 15n; most = most * 3n + 1n) expect(proposedAmount(most) * 2n).toBeLessThanOrEqual(most);
  });

  it("says 100 only for all of it and 0 only for nothing", () => {
    expect([percentOf(MOST - 1n, MOST), percentOf(MOST, MOST), percentOf(1n, MOST), percentOf(0n, MOST), percentOf(5n, 0n)]).toEqual([99, 100, 1, 0, 0]);
  });
});
