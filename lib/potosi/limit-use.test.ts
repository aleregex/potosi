import { describe, expect, it } from "vitest";
import { limitUse } from "./limit-use";
import { SCALE } from "./units";

const units = (whole: number) => BigInt(whole) * SCALE;
/** Bonds worth 1,000 dollars, of which 900 can be owed. */
const use = (owed: bigint, maxDebt = units(900)) => limitUse({ owed, keptValue: units(1_000) }, { maxDebt });

describe("how much of the limit is in use", () => {
  it("is none without a debt, also when there is no limit", () => {
    expect(use(0n)).toEqual({ state: "none", percent: 0, fall: 100 });
    expect(use(0n, 0n)).toEqual({ state: "none", percent: 0, fall: 100 });
  });

  it("rounds the use up and the room down", () => {
    expect(use(1n)).toEqual({ state: "calm", percent: 1, fall: 99 });
    // 300 of 900, and 300 / 920 of the value that would be on the line.
    expect(use(units(300))).toEqual({ state: "calm", percent: 34, fall: 67 });
    expect(use(units(450))).toMatchObject({ percent: 50, fall: 51 });
  });

  it("is near once the debt is over 80% of the bonds, and over past 92%", () => {
    expect(use(units(800)).state).toBe("calm");
    expect(use(units(800) + 1n)).toMatchObject({ state: "near", percent: 89, fall: 13 });
    expect(use(units(900))).toMatchObject({ state: "near", percent: 100, fall: 2 });
    expect(use(units(920)).state).toBe("near");
    expect(use(units(920) + 1n)).toEqual({ state: "over", percent: 100, fall: 0 });
  });

  it("is paused while there is no limit, unless the bonds are already not enough", () => {
    expect(use(units(300), 0n)).toMatchObject({ state: "paused", percent: 100 });
    expect(use(units(950), 0n).state).toBe("over");
    expect(limitUse({ owed: 1n, keptValue: 0n }, { maxDebt: 0n })).toEqual({ state: "over", percent: 100, fall: 0 });
  });
});
