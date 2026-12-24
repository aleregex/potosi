/**
 * The math of the PTSI/USDC pool, a constant-product pool, with no network.
 * Amounts are `bigint` with 7 decimals. The app and the market scripts share
 * it, so the import keeps its extension: `node` runs this file as it is.
 *
 * The swap rules are those of Soroswap's pair: a fee of 0.3% of the amount
 * going in, rounded up, and an output rounded down. They were read from
 * docs.soroswap.finance/concepts/fees and checked against the router's
 * `router_get_amount_out` (see docs/markets.md).
 */
import type { MarketPrice } from "./client";
import { BPS, SCALE, formatAmount, mulDivCeil } from "./units.ts";

/** The pool's fee: 3 of every 1,000 units that go in. */
export const FEE_PER_THOUSAND = 3n;
/** Above this distance from 1, the peg check fails. */
export const PEG_LIMIT_BPS = 100n;

/** Largest `r` with `r * r <= value`. */
export function sqrt(value: bigint): bigint {
  if (value < 0n) throw new Error("no square root of a negative number");
  if (value < 2n) return value;
  let guess = value;
  let next = (guess + 1n) / 2n;
  while (next < guess) {
    guess = next;
    next = (guess + value / guess) / 2n;
  }
  return guess;
}

function assertReserves(reserveIn: bigint, reserveOut: bigint): void {
  if (reserveIn <= 0n || reserveOut <= 0n) throw new Error("the pool is empty");
}

/** What a swap of `amountIn` pays out. */
export function amountOut(amountIn: bigint, reserveIn: bigint, reserveOut: bigint): bigint {
  if (amountIn <= 0n) throw new Error("the amount going in must be positive");
  assertReserves(reserveIn, reserveOut);
  const net = amountIn - mulDivCeil(amountIn, FEE_PER_THOUSAND, 1_000n);
  return (net * reserveOut) / (reserveIn + net);
}

/** The reserves of a pool, named by what they hold. */
export interface Reserves {
  ptsi: bigint;
  usdc: bigint;
}

/** USDC for one PTSI at the middle of the pool, with no fee, rounded down. */
export function price({ ptsi, usdc }: Reserves): bigint {
  assertReserves(ptsi, usdc);
  return (usdc * SCALE) / ptsi;
}

/**
 * Distance of the price from 1 in basis points, negative when PTSI is cheap.
 * Rounded away from zero, so that a deviation is never understated.
 */
export function deviationBps({ ptsi, usdc }: Reserves): bigint {
  assertReserves(ptsi, usdc);
  const difference = usdc - ptsi;
  const size = mulDivCeil(difference < 0n ? -difference : difference, BPS, ptsi);
  return difference < 0n ? -size : size;
}

/** Whether the price is more than `limit` basis points from 1. Exact. */
export function offPeg({ ptsi, usdc }: Reserves, limit = PEG_LIMIT_BPS): boolean {
  assertReserves(ptsi, usdc);
  const difference = usdc > ptsi ? usdc - ptsi : ptsi - usdc;
  return difference * BPS > limit * ptsi;
}

/**
 * PTSI to sell into the pool so that its price ends near `target` (7 decimals),
 * 0 when it is already there or below. The fee stays in the pool, so the price
 * ends within a few basis points of the target.
 */
export function ptsiToSellFor(target: bigint, { ptsi, usdc }: Reserves): bigint {
  assertReserves(ptsi, usdc);
  const wanted = sqrt((ptsi * usdc * SCALE) / target);
  return wanted > ptsi ? mulDivCeil(wanted - ptsi, 1_000n, 1_000n - FEE_PER_THOUSAND) : 0n;
}

/** USDC to put into the pool so that the price of PTSI rises to about `target`. */
export function usdcToBuyFor(target: bigint, { ptsi, usdc }: Reserves): bigint {
  assertReserves(ptsi, usdc);
  const wanted = sqrt((ptsi * usdc * target) / SCALE);
  return wanted > usdc ? mulDivCeil(wanted - usdc, 1_000n, 1_000n - FEE_PER_THOUSAND) : 0n;
}

/**
 * The pool price at which buying PTSI to redeem it stops paying: the last PTSI
 * bought costs its price plus the pool's fee, and returns bonds worth 1 less
 * the vault's redemption fee.
 */
export function arbitrageFloor(redeemFeeBps: bigint): bigint {
  return (SCALE * (BPS - redeemFeeBps) * (1_000n - FEE_PER_THOUSAND)) / (BPS * 1_000n);
}

/** What `PotosiClient.marketPrice` answers for a pool with these reserves. An empty pool has no price. */
export function marketOf(pool: string, reserves: Reserves): MarketPrice {
  if (reserves.ptsi <= 0n || reserves.usdc <= 0n) return { available: false };
  return {
    available: true,
    ptsiReserve: reserves.ptsi,
    usdcReserve: reserves.usdc,
    price: price(reserves),
    deviationBps: Number(deviationBps(reserves)),
    ok: !offPeg(reserves),
    pool,
  };
}

/** One step of the 4th decimal of a rate, which is 0.01% of 1. */
const RATE_STEP = SCALE / 10_000n;

/**
 * A rate as a screen shows it: 4 decimals, to the nearest, and how far that
 * shown number is from 1, so that the two always agree.
 */
export function describeRate(rate: bigint): { rate: string; difference: string; side: "below" | "at" | "above" } {
  const shown = ((rate + RATE_STEP / 2n) / RATE_STEP) * RATE_STEP;
  const gap = shown > SCALE ? shown - SCALE : SCALE - shown;
  return {
    rate: formatAmount(shown, { minDecimals: 4, maxDecimals: 4 }),
    difference: `${(Number(gap / RATE_STEP) / 100).toFixed(2)}%`,
    side: shown === SCALE ? "at" : shown < SCALE ? "below" : "above",
  };
}
