/**
 * The math of a constant-product pool and of the peg, with no network. Amounts
 * are `bigint` with 7 decimals.
 *
 * The swap rules are those of Soroswap's pair: a fee of 0.3% of the amount
 * going in, rounded up, and an output rounded down. They were read from
 * docs.soroswap.finance/concepts/fees and checked against the router's
 * `router_get_amount_out` (see docs/markets.md).
 */

export const ONE = 10_000_000n;
export const BPS = 10_000n;
/** The pool's fee: 3 of every 1,000 units that go in. */
export const FEE_PER_THOUSAND = 3n;
/** Above this distance from 1, the peg check fails. */
export const PEG_LIMIT_BPS = 100n;

const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;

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
  const net = amountIn - ceilDiv(amountIn * FEE_PER_THOUSAND, 1_000n);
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
  return (usdc * ONE) / ptsi;
}

/**
 * Distance of the price from 1 in basis points, negative when PTSI is cheap.
 * Rounded away from zero, so that a deviation is never understated.
 */
export function deviationBps({ ptsi, usdc }: Reserves): bigint {
  assertReserves(ptsi, usdc);
  const difference = usdc - ptsi;
  const size = ceilDiv((difference < 0n ? -difference : difference) * BPS, ptsi);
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
  const wanted = sqrt((ptsi * usdc * ONE) / target);
  return wanted > ptsi ? ceilDiv((wanted - ptsi) * 1_000n, 1_000n - FEE_PER_THOUSAND) : 0n;
}

/** USDC to put into the pool so that the price of PTSI rises to about `target`. */
export function usdcToBuyFor(target: bigint, { ptsi, usdc }: Reserves): bigint {
  assertReserves(ptsi, usdc);
  const wanted = sqrt((ptsi * usdc * target) / ONE);
  return wanted > usdc ? ceilDiv((wanted - usdc) * 1_000n, 1_000n - FEE_PER_THOUSAND) : 0n;
}

/**
 * The pool price at which buying PTSI to redeem it stops paying: the last PTSI
 * bought costs its price plus the pool's fee, and returns bonds worth 1 less
 * the vault's redemption fee.
 */
export function arbitrageFloor(redeemFeeBps: bigint): bigint {
  return (ONE * (BPS - redeemFeeBps) * (1_000n - FEE_PER_THOUSAND)) / (BPS * 1_000n);
}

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
