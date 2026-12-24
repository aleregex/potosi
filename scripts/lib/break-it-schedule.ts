/**
 * The mint limit by age of the official value. It repeats `maxLtvBps` of
 * lib/potosi/pricing.ts, which `node` cannot import directly;
 * tests/unit/break-it.test.ts compares the two.
 */
const HOUR = 3600;

export interface Schedule {
  fresh_secs: number;
  aged_secs: number;
  pause_secs: number;
  ltv_fresh_bps: number;
  ltv_aged_bps: number;
}

/** As in docs/price.md. */
export const DOCUMENTED_SCHEDULE: Schedule = {
  fresh_secs: 12 * HOUR,
  aged_secs: 72 * HOUR,
  pause_secs: 96 * HOUR,
  ltv_fresh_bps: 9_000,
  ltv_aged_bps: 8_000,
};

export function maxLtvBps(age: number, params: Schedule): number {
  if (age <= params.fresh_secs) return params.ltv_fresh_bps;
  if (age > params.pause_secs) return 0;
  if (age >= params.aged_secs) return params.ltv_aged_bps;
  const range = params.ltv_fresh_bps - params.ltv_aged_bps;
  const span = params.aged_secs - params.fresh_secs;
  // Rounded up, so the limit rounds down.
  return params.ltv_fresh_bps - Math.ceil((range * (age - params.fresh_secs)) / span);
}

export function scheduleTable(params: Schedule): string {
  const ages: [string, number][] = [
    ["0 h", 0],
    ["12 h", 12 * HOUR],
    ["42 h", 42 * HOUR],
    ["72 h", 72 * HOUR],
    ["96 h", 96 * HOUR],
    ["96 h + 1 s", 96 * HOUR + 1],
  ];
  return ages
    .map(([label, age]) => `    ${label.padEnd(11)} ${maxLtvBps(age, params)} bps`)
    .join("\n");
}
