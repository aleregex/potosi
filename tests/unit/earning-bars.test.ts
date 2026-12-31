import { describe, expect, it } from "vitest";
import { DAY, MockClient, MockWorld, SCALE, earningBars, growthIn, growthOver, worthOf, type BarUnit } from "@/lib/potosi";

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

describe("the bars of what the bonds earned", () => {
  const sum = (amounts: bigint[]) => amounts.reduce((total, amount) => total + amount, 0n);
  const old = () =>
    account((world) => {
      world.faucet(ME, units(1_000));
      world.advance(3 * DAY);
    });

  it.each<BarUnit>(["day", "month", "year"])("adds up, by %s, to all that was gained, and never counts what is expected as earned", async (unit) => {
    const { of, history, accrual } = await old();
    const { of: whose, known, bars } = earningBars(unit, of, history, accrual, history.now, SCALE);
    expect([whose, known]).toEqual(["yours", "all"]);
    expect(sum(bars.map(({ earned }) => earned))).toBe(growthIn("all", of, history, accrual).gained);
    const came = of.operations[of.operations.length - 1].time;
    // The running one is alone, and in the middle.
    expect(bars.flatMap(({ when }, index) => (when === "now" ? [index] : []))).toEqual([(bars.length - 1) / 2]);
    for (const [index, { from, to, when, earned, expected, earnedShare, expectedShare }] of bars.entries()) {
      if (index > 0) expect(from).toBe(bars[index - 1].to);
      expect(when).toBe(to <= came ? "before" : to <= history.now ? "past" : from <= history.now ? "now" : "ahead");
      if (when === "before") expect([earned, expected, earnedShare, expectedShare]).toEqual([0n, 0n, 0, 0]);
      if (when === "past") expect(expected).toBe(earned);
      if (when === "now") expect(expected).toBeGreaterThan(earned);
      if (when === "ahead") expect([earned, expected]).toEqual([0n, growthOver(of.value, accrual, (to - from) / DAY)]);
      expect(earnedShare).toBeLessThanOrEqual(expectedShare);
      expect(expectedShare).toBeLessThanOrEqual(1);
    }
    expect(Math.max(...bars.map(({ expectedShare }) => expectedShare))).toBe(1);
  });

  it("starts with the day the bonds came, and has empty places before it", async () => {
    const { of, history, accrual } = await old();
    const { bars } = earningBars("day", of, history, accrual, history.now, SCALE);
    const came = of.operations[of.operations.length - 1].time;
    const first = bars.findIndex(({ when }) => when !== "before");
    expect(first).toBeGreaterThan(0);
    expect(bars[first].from).toBeLessThanOrEqual(came);
    expect(bars[first].to).toBeGreaterThan(came);
  });

  it("knows nothing of the past without a history, nor of bonds that have just come", async () => {
    const { of, history, accrual } = await old();
    const blind = earningBars("day", of, null, accrual, history.now, SCALE);
    expect(blind.known).toBe("nothing");
    expect(blind.bars.every(({ when, earned }) => when !== "past" && earned === 0n)).toBe(true);
    const fresh = await account((world) => world.faucet(ME, units(1_000)));
    const young = earningBars("month", fresh.of, fresh.history, fresh.accrual, fresh.history.now, SCALE);
    expect(young.known).toBe("new");
    expect(young.bars.map(({ when }) => when)).toEqual([...Array(4).fill("before"), "now", ...Array(4).fill("ahead")]);
  });

  it("is of one bond when the operations do not explain the account's", async () => {
    const { of, history, accrual } = await old();
    const { of: whose, bars } = earningBars("day", { ...of, bonds: of.bonds + 1n }, history, accrual, history.now, units(2));
    expect(whose).toBe("one");
    expect(bars[bars.length - 1].expected).toBe(growthOver(units(2), accrual, 1));
  });
});
