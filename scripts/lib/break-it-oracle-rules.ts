/**
 * The pure rules of the lying-oracle attack, from docs/price.md: which reading
 * the price contract drops, how big the lie has to be, and how far the mint
 * price may move by accrual alone.
 */
import { BPS, ONE, show } from "./break-it.ts";

const DAY = 86_400n;

export interface PriceParams {
  accrual_rate_per_day: string | number;
  accrual_cap_secs: number;
  oracle_range_bps: number;
  oracle_max_age_secs: number;
}

export interface Reading {
  name: string;
  decimals: number;
  price: bigint;
  timestamp: number;
}

/** A reading with 7 decimals, rounded down, as the price contract rescales it. */
export function normalize(price: bigint, decimals: number): bigint {
  return decimals <= 7
    ? price * 10n ** BigInt(7 - decimals)
    : price / 10n ** BigInt(decimals - 7);
}

/** Whether the contract's median takes this reading. `anchor` is the accrual price. */
export function counted(
  reading: Reading,
  anchor: bigint,
  now: number,
  params: PriceParams,
): boolean {
  const price = normalize(reading.price, reading.decimals);
  const age = now - reading.timestamp;
  const gap = price > anchor ? price - anchor : anchor - price;
  return (
    price > 0n &&
    age >= 0 &&
    age <= params.oracle_max_age_secs &&
    gap * BPS <= anchor * BigInt(params.oracle_range_bps)
  );
}

/**
 * A price 5% above the highest honest one, in the oracle's own decimals. It is
 * measured from the accrual price too, when that is higher, so that it is
 * always outside the 5% the contract accepts.
 */
export function lyingPrice(others: Reading[], accrued: bigint, decimals: number): bigint {
  const top = others
    .map((reading) => normalize(reading.price, reading.decimals))
    .reduce((a, b) => (a > b ? a : b), accrued);
  const lie = (top * 10_500n) / BPS + 100n;
  return lie * 10n ** BigInt(decimals - 7);
}

/**
 * The most `mint_price` can have risen by accrual in `elapsed` seconds, with
 * one unit for the rounding of the two reads.
 */
export function accrualTolerance(nav: bigint, elapsed: number, params: PriceParams): bigint {
  const rate = BigInt(params.accrual_rate_per_day);
  return (nav * rate * BigInt(elapsed)) / (ONE * DAY) + 1n;
}

export function oracleTable(
  readings: Reading[],
  anchor: bigint,
  now: number,
  params: PriceParams,
  liar?: string,
): string {
  const rows = readings.map((reading) => {
    const verdict = counted(reading, anchor, now, params) ? "counted" : "DROPPED";
    const note = reading.name === liar ? "  <- lying" : "";
    const price = show(normalize(reading.price, reading.decimals));
    return `    ${reading.name.padEnd(10)} ${price.padStart(12)}  ${verdict}${note}`;
  });
  return rows.join("\n");
}
