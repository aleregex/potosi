/**
 * The rules of the Blend v2 lending pool of PTSI and a test USDC, with no
 * network. Amounts and prices are `bigint` with 7 decimals unless a name says
 * otherwise. The app and the Blend scripts share it, so the imports keep their
 * extension: `node` runs this file as it is.
 *
 * The rules mirrored here are Blend's: see docs/markets.md for the sources.
 */
import type { Address } from "./client";
import { PotosiError, type ErrorName } from "./errors.ts";
import { SCALE, formatAmount } from "./units.ts";

/** Request types of the pool's `submit`. */
export const REQUEST = {
  supply: 0,
  supplyCollateral: 2,
  withdrawCollateral: 3,
  borrow: 4,
  repay: 5,
} as const;

/** bToken and dToken rates have 12 decimals. */
const RATE = 1_000_000_000_000n;
/** The pool refuses a request that would leave the health factor under 1.00001. */
const MIN_HEALTH = 10_000_100n;
/** Room left under a maximum, so that rounding in the pool does not refuse it. */
const ROUNDING_ROOM = 100n;
/** A Blend pool refuses a price older than this. */
export const PRICE_MAX_AGE_SECS = 24 * 60 * 60;
/** Test XLM swapped for the little USDC that pays the interest, as blend:demo does. */
export const INTEREST_XLM = 5n * SCALE;

const divCeil = (a: bigint, b: bigint) => (a + b - 1n) / b;
const atLeastZero = (value: bigint) => (value > 0n ? value : 0n);
const smallest = (a: bigint, b: bigint) => (a < b ? a : b);

/** What bTokens are worth, rounded down as the pool does. */
export const fromBTokens = (tokens: bigint, rate: bigint) => (tokens * rate) / RATE;

/** What dTokens owe, rounded up as the pool does. */
export const fromDTokens = (tokens: bigint, rate: bigint) => divCeil(tokens * rate, RATE);

/**
 * The most that can be borrowed against `collateral`, both priced at the same
 * value: collateral times its factor, times the factor of what is borrowed.
 * Factors have 7 decimals.
 */
export function borrowLimit(collateral: bigint, cFactor: bigint, lFactor: bigint): bigint {
  return (((collateral * cFactor) / SCALE) * lFactor) / SCALE;
}

/**
 * The pool's health factor, 7 decimals, for one asset as collateral and one as
 * debt, both priced at the same value; `null` with no debt.
 */
export function healthFactor(collateral: bigint, cFactor: bigint, debt: bigint, lFactor: bigint): bigint | null {
  if (debt === 0n) return null;
  return (((collateral * cFactor) / SCALE) * SCALE) / divCeil(debt * SCALE, lFactor);
}

/** What the pool says about PTSI as collateral and USDC as debt. */
export interface PoolTerms {
  /** Collateral factor of PTSI and liability factor of USDC, 7 decimals. */
  cFactor: bigint;
  lFactor: bigint;
  /** Share of the supplied USDC that may be lent out, 7 decimals. */
  maxUtil: bigint;
  /** Least value of collateral, after its factor, that may back a loan. */
  minCollateral: bigint;
  /** The pool's prices, 7 decimals. */
  ptsiPrice: bigint;
  usdcPrice: bigint;
}

export interface PoolTotals {
  ptsiSupplied: bigint;
  usdcSupplied: bigint;
  usdcBorrowed: bigint;
}

/** What one account has in its wallet and in the pool. */
export interface LendingHoldings {
  ptsiWallet: bigint;
  /** null while the account is not set up to hold the pool's USDC. */
  usdcWallet: bigint | null;
  /** PTSI supplied to the pool. */
  supplied: bigint;
  /** USDC owed to the pool. */
  owed: bigint;
}

export interface LendingAccount extends LendingHoldings {
  /** How much more USDC the pool would lend. */
  canBorrow: bigint;
  /** How much PTSI can be taken back. */
  canWithdraw: bigint;
  /**
   * The most worth sending to a repayment: what is owed and a little more for
   * the interest of the next seconds, which the pool returns, or all the wallet
   * holds when that is less.
   */
  canRepay: bigint;
}

export type Lending =
  | { available: false }
  | {
      available: true;
      /** Address of the pool's contract. */
      pool: string;
      simulated: boolean;
      /** False when the pool is not lending, or its price is too old. */
      lends: boolean;
      totals: PoolTotals;
      /** Seconds since the pool's test price was written. null when it has none. */
      priceAgeSecs: number | null;
      account: LendingAccount | null;
    };

/** `interest` swaps test XLM for the little USDC that interest makes a repayment short of. */
export type LendingKind = "supply" | "borrow" | "repay" | "withdraw" | "interest";

export interface LendingAction {
  kind: LendingKind;
  user: Address;
  /** PTSI to supply or withdraw, USDC to borrow or repay, XLM to swap. */
  amount: bigint;
}

export interface LendingChange {
  label: string;
  /** Signed. */
  delta: bigint;
  unit: "PTSI" | "USDC" | "XLM";
}

export interface LendingReceipt {
  changes: LendingChange[];
  hash: string;
  simulated: boolean;
  explorerUrl: string | null;
}

export function lendingAccount(holdings: LendingHoldings, terms: PoolTerms, totals: PoolTotals): LendingAccount {
  const { supplied, owed } = holdings;
  const effective = (((supplied * terms.cFactor) / SCALE) * terms.ptsiPrice) / SCALE;
  const debtValue = (((effective * SCALE) / MIN_HEALTH) * terms.lFactor) / SCALE;
  const maxDebt = (debtValue * SCALE) / terms.usdcPrice;
  const lendable = (totals.usdcSupplied * terms.maxUtil) / SCALE - totals.usdcBorrowed;
  const canBorrow = effective < terms.minCollateral ? 0n : atLeastZero(smallest(maxDebt - owed - ROUNDING_ROOM, lendable));

  let canWithdraw = supplied;
  if (owed > 0n) {
    const value = divCeil(divCeil(owed * terms.usdcPrice, SCALE) * SCALE, terms.lFactor);
    const needed = divCeil(divCeil(divCeil(value * MIN_HEALTH, SCALE) * SCALE, terms.ptsiPrice) * SCALE, terms.cFactor);
    const least = divCeil(divCeil(terms.minCollateral * SCALE, terms.ptsiPrice) * SCALE, terms.cFactor);
    canWithdraw = atLeastZero(supplied - (needed > least ? needed : least) - ROUNDING_ROOM);
  }
  const canRepay = owed === 0n ? 0n : smallest(holdings.usdcWallet ?? 0n, owed + divCeil(owed, 100_000n) + ROUNDING_ROOM);
  return { ...holdings, canBorrow, canWithdraw, canRepay };
}

const exact = (value: bigint) => formatAmount(value, { maxDecimals: 7 });

/** A rejection whose sentence says it all, without the general one of its name. */
function said(name: ErrorName, text: string): PotosiError {
  const error = new PotosiError(name);
  error.message = text;
  return error;
}

/** What can be said before asking the pool, so that the reason is in plain words. Throws it. */
export function checkLending(action: LendingAction, held: LendingHoldings): void {
  const { kind, amount } = action;
  if (amount <= 0n) throw new PotosiError("InvalidAmount");
  const short = (text: string) => said("InsufficientBalance", text);
  if (kind === "supply" && amount > held.ptsiWallet) throw short(`Your wallet holds only ${exact(held.ptsiWallet)} PTSI.`);
  if (kind === "repay") {
    if (held.owed === 0n) throw said("InvalidAmount", "You owe the pool nothing.");
    const wallet = held.usdcWallet ?? 0n;
    if (amount > wallet) throw short(`Your wallet holds only ${exact(wallet)} of the pool's USDC.`);
  }
  if (kind === "withdraw" && held.supplied === 0n) throw short("You have no PTSI in the pool.");
}

/** What an action changes. A repayment takes no more than is owed, a withdrawal no more than is supplied. */
export function lendingChanges(action: LendingAction, held: LendingHoldings, received = 0n): LendingChange[] {
  const { kind, amount } = action;
  const wallet = (unit: "PTSI" | "USDC", delta: bigint): LendingChange => ({ label: `${unit} in your wallet`, delta, unit });
  const supplied = (delta: bigint): LendingChange => ({ label: "PTSI you supplied", delta, unit: "PTSI" });
  const owed = (delta: bigint): LendingChange => ({ label: "USDC you owe the pool", delta, unit: "USDC" });
  if (kind === "supply") return [wallet("PTSI", -amount), supplied(amount)];
  if (kind === "borrow") return [wallet("USDC", amount), owed(amount)];
  if (kind === "repay") {
    const paid = smallest(amount, held.owed);
    return [wallet("USDC", -paid), owed(-paid)];
  }
  if (kind === "withdraw") {
    const taken = smallest(amount, held.supplied);
    return [supplied(-taken), wallet("PTSI", taken)];
  }
  return [{ label: "Test XLM in your wallet", delta: -amount, unit: "XLM" }, wallet("USDC", received)];
}

/** The pool's errors that a visitor can meet, by number. */
const POOL_ERRORS: Record<number, [name: string, text: string]> = {
  1204: ["StatusNotAllowed", "The pool is not allowing this right now."],
  1205: ["InvalidHf", "The pool refused: you would owe more than your supplied PTSI allows."],
  1206: ["InvalidPoolStatus", "The pool is not lending right now."],
  1207: ["InvalidUtilRate", "The pool refused: it would lend out too much of the USDC it holds."],
  1210: ["InvalidPrice", "The pool refused: its test price is more than a day old."],
  1220: ["ExceededSupplyCap", "The pool already holds all the PTSI it accepts."],
  1224: ["MinCollateralNotMet", "The pool refused: what you leave supplied is too little to back a loan."],
};

/** The pool's refusal in plain words, with its own name and number. */
export function poolRefusal(code: number): PotosiError {
  const found = POOL_ERRORS[code];
  return said(
    "TransactionRejected",
    found ? `${found[1]} Nothing changed. Its error: ${found[0]}, ${code}.` : `The pool refused with its error ${code}. Nothing changed.`,
  );
}
