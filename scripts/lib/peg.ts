/**
 * What the market scripts add to the pool math of lib/potosi/pool.ts: the
 * report of `peg:check`, decimal text and the quote of `redeem`.
 */
import { deviationBps, offPeg, PEG_LIMIT_BPS, price, type Reserves } from "../../lib/potosi/pool.ts";
import { BPS, SCALE } from "../../lib/potosi/units.ts";

export const ONE = SCALE;

/** Bonds that `redeem` pays for `ptsi`, as docs/vault.md writes it. */
export function redeemedBonds(ptsi: bigint, nav: bigint, feeBps: bigint) {
  const gross = (ptsi * ONE) / nav;
  return { gross, out: (gross * (BPS - feeBps)) / BPS };
}

/** An amount or a price with its 7 decimals. */
export function show(amount: bigint): string {
  const sign = amount < 0n ? "-" : "";
  const abs = amount < 0n ? -amount : amount;
  return `${sign}${abs / ONE}.${String(abs % ONE).padStart(7, "0")}`;
}

/** What `pnpm peg:check` reports, with amounts as decimal strings. */
export function pegReport(pair: string, reserves: Reserves) {
  return {
    pair,
    reservePtsi: show(reserves.ptsi),
    reserveUsdc: show(reserves.usdc),
    price: show(price(reserves)),
    deviationBps: Number(deviationBps(reserves)),
    limitBps: Number(PEG_LIMIT_BPS),
    ok: !offPeg(reserves),
  };
}
