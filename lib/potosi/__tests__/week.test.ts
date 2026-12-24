import { describe, expect, it } from "vitest";
import { MockWorld, DEMO_EPOCH } from "../mock/world";
import { DAY, HOUR } from "../params";
import { simulateWeek } from "../week";

const points = simulateWeek();
const utc = (day: number, hour: number) => Date.UTC(2026, 11, day, hour) / 1000;
const at = (time: number) => {
  const point = points.find((candidate) => candidate.time === time);
  if (!point) throw new Error(`no point at ${time}`);
  return point;
};

describe("simulateWeek", () => {
  it("has one point per hour for seven days, starting at the demo start", () => {
    expect(points).toHaveLength(169);
    expect(points[0].time).toBe(DEMO_EPOCH);
    expect(points[0].maxLtvBps).toBe(9000);
    expect(points[168].time).toBe(DEMO_EPOCH + 7 * DAY);
    for (let i = 1; i < points.length; i += 1) expect(points[i].time - points[i - 1].time).toBe(HOUR);
  });

  it("never raises the limit between two official reports", () => {
    for (let i = 1; i < points.length; i += 1) {
      if (points[i].nav === points[i - 1].nav) {
        expect(points[i].maxLtvBps).toBeLessThanOrEqual(points[i - 1].maxLtvBps);
      }
    }
  });

  it("lowers the limit over the weekend and restores it with Monday's report", () => {
    expect(at(utc(20, 15)).maxLtvBps).toBe(8500); // Sunday
    expect(at(utc(21, 15)).maxLtvBps).toBe(8100); // Monday
    const afterReport = at(utc(21, 21));
    expect(afterReport.maxLtvBps).toBe(9000);
    expect(afterReport.nav > points[0].nav).toBe(true);
  });

  it("keeps the accrual price at or below the next official value", () => {
    // The last points of the week are followed by a report that falls outside it.
    const world = new MockWorld();
    world.advance(14 * DAY);
    const afterTheWeek = world.price().nav;
    points.forEach((point, index) => {
      const next = points.slice(index + 1).find((later) => later.nav !== point.nav);
      expect(point.navAccrued <= (next?.nav ?? afterTheWeek)).toBe(true);
    });
  });

  it("never prices minting above the accrual price", () => {
    for (const point of points) {
      expect(point.mintPrice).not.toBeNull();
      expect((point.mintPrice as bigint) <= point.navAccrued).toBe(true);
    }
  });

  it("is deterministic", () => {
    expect(simulateWeek()).toEqual(points);
  });
});
