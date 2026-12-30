/**
 * The emergency exit: PTSI back into bonds without asking any price source.
 * What an account can exit with, what it receives, and what stands in the way.
 */
import type { Address, PotosiClient } from "./client";
import { isPotosiError, type ErrorName } from "./errors";
import { LIVE_PARAMS } from "./params";
import { redeemQuote } from "./pricing";
import { SCALE, mulDivFloor } from "./units";

export interface ExitTerms {
  /** Dollars one bond costs in PTSI, before the fee. null only where the contracts have no `exit`. */
  price: bigint | null;
  /** The same for `redeem`, the normal way. null while the price sources fail or disagree. */
  normalPrice: bigint | null;
  /** How much more than the normal way it may cost: `max_deviation_bps` of the price contract. */
  maxExtraBps: number;
  /** Bonds the vault can pay with. */
  reserve: bigint;
}

/** What stands in the way. "dollars": none in the wallet. "empty": no bonds to pay with. "halted": bonds cannot leave the vault now. */
export type NoExit = "stopped" | "dollars" | "empty" | "halted";

export interface ExitReading {
  terms: ExitTerms;
  /** The most PTSI that can go now. */
  most: bigint;
  lacks: NoExit | null;
}

export interface ExitQuote {
  /** Bonds received, after the fee. */
  out: bigint;
  /** Bonds the normal way would give on top. null while it is closed. */
  extra: bigint | null;
}

const outOf = (amount: bigint, price: bigint) => redeemQuote(amount, price, LIVE_PARAMS).out;

/** What the live contract pays for `amount`. The price is the one of the moment it is applied. */
export function exitQuote(amount: bigint, { price, normalPrice }: ExitTerms): ExitQuote {
  const out = price === null ? 0n : outOf(amount, price);
  return { out, extra: normalPrice === null ? null : outOf(amount, normalPrice) - out };
}

/** The dollars in the wallet, or those the reserve can pay when they are fewer: the largest amount whose bonds, rounded down, it still holds. */
export function mostToExit(ptsi: bigint, { price, reserve }: ExitTerms): bigint {
  if (price === null) return 0n;
  const covered = mulDivFloor((reserve + 1n) * price - 1n, 1n, SCALE);
  return ptsi < covered ? ptsi : covered;
}

/** What a refusal of the contract means to whoever wants to leave. */
const REASONS: Partial<Record<ErrorName, NoExit>> = {
  PositionFrozen: "stopped",
  NotEnoughBacking: "empty",
  VaultFrozen: "halted",
  UnbookedLoss: "halted",
  VaultShort: "halted",
};

/**
 * What `account` can do now. The contract itself is asked, with a dry run of
 * the most there is. When the dry run gives no known reason nothing is held
 * back: this is the way out, and the contract has the last word on it.
 */
export async function readExit(client: Pick<PotosiClient, "balances" | "exitTerms" | "simulate">, account: Address): Promise<ExitReading> {
  const [terms, { ptsi }] = await Promise.all([client.exitTerms(), client.balances(account)]);
  const most = mostToExit(ptsi, terms);
  const reading = (lacks: NoExit | null): ExitReading => ({ terms, most, lacks });
  if (terms.price === null) return reading("halted");
  if (outOf(ptsi, terms.price) === 0n) return reading("dollars");
  if (outOf(most, terms.price) === 0n) return reading("empty");
  try {
    await client.simulate({ kind: "exit", caller: account, ptsiAmount: most, target: null });
    return reading(null);
  } catch (error) {
    return reading((isPotosiError(error) && REASONS[error.errorName]) || null);
  }
}
