/**
 * A week of the simulated world, hour by hour, for charts. It runs on its own
 * fresh MockWorld, so it never touches the world the visitor is using.
 */
import { MockWorld, type MockWorldOptions } from "./mock/world";
import { DAY, HOUR } from "./params";

export interface WeekPoint {
  time: number;
  nav: bigint;
  navAccrued: bigint;
  /** null when too few oracles are valid. */
  oracleMedian: bigint | null;
  /** null when minting cannot be priced. */
  mintPrice: bigint | null;
  stalenessSecs: number;
  maxLtvBps: number;
}

/** Seven days from the start of the demo, one point per hour, both ends included. */
export function simulateWeek(options?: MockWorldOptions): WeekPoint[] {
  const world = new MockWorld(options);
  const points: WeekPoint[] = [];
  for (let hour = 0; hour <= (7 * DAY) / HOUR; hour += 1) {
    if (hour > 0) world.advance(HOUR);
    const { now, nav, navAccrued, oracleMedian, mintPrice, stalenessSecs, maxLtvBps } = world.price();
    points.push({ time: now, nav, navAccrued, oracleMedian, mintPrice, stalenessSecs, maxLtvBps });
  }
  return points;
}
