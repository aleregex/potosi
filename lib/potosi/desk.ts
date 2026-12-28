/**
 * The rules of the desk that sells test bonds for test USDC, with no network:
 * what an amount buys, the least that is accepted, and why the desk refuses.
 * They mirror contracts/desk, which has the last word on testnet. Amounts and
 * prices are `bigint` with 7 decimals.
 *
 * In real life the seller is whoever issues the bond. See docs/simulated.md.
 */
import type { Address } from "./client";
import { PotosiError } from "./errors";
import { BPS, SCALE, mulDivFloor } from "./units";

/** What one press asks the test USDC's faucet for, and the most it gives to one account in all. */
export const TEST_USDC = 1_000n * SCALE;
export const TEST_USDC_CAP = 10_000n * SCALE;

/** The value may move between the reading and the purchase: this much less than what was shown is accepted. */
const SLIPPAGE_BPS = 10n;

export interface DeskTerms {
  /** Official value of one bond now, in dollars. null when it is so old that the desk sells nothing. */
  price: bigint | null;
  /** Bonds the desk still has. */
  stock: bigint;
  /** USDC in the wallet of the account that asks. */
  usdc: bigint;
}

export type Desk = { available: false } | ({ available: true; /** The desk's contract. */ contract: string; simulated: boolean } & DeskTerms);

export interface Purchase {
  buyer: Address;
  /** What was paid. */
  usdc: bigint;
  /** What was received. */
  bonds: bigint;
  time: number;
  hash: string;
  simulated: boolean;
  /** Explorer link when the transaction is real. */
  explorerUrl: string | null;
}

/** The bonds that `usdc` pays for at `price`, rounded down: the desk keeps the rest. */
export const bondsFor = (usdc: bigint, price: bigint): bigint => mulDivFloor(usdc, SCALE, price);

/** The fewest bonds a buyer accepts after being shown `bonds`. */
export const leastBonds = (bonds: bigint): bigint => mulDivFloor(bonds, BPS - SLIPPAGE_BPS, BPS);

/** The most USDC the account can spend now: what it has, or what all the desk's bonds cost when that is less. */
export function mostToSpend({ price, stock, usdc }: DeskTerms): bigint {
  if (price === null) return 0n;
  const all = mulDivFloor(stock, price, SCALE);
  return usdc < all ? usdc : all;
}

/** What `usdc` buys now, or the refusal of the contract, in the order it checks. */
export function deskQuote({ price, stock, usdc: held }: DeskTerms, usdc: bigint, minBonds = 0n): bigint {
  if (usdc <= 0n) throw new PotosiError("InvalidAmount");
  if (price === null) throw new PotosiError("StalePrice");
  const bonds = bondsFor(usdc, price);
  if (bonds === 0n) throw new PotosiError("AmountTooSmall");
  if (bonds > stock) throw new PotosiError("DeskShort");
  if (bonds < minBonds) throw new PotosiError("BelowMinimum");
  if (usdc > held) throw new PotosiError("InsufficientBalance");
  return bonds;
}
