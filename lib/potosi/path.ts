/** The way through with one wallet on mainnet, from bolivianos to bolivianos: which step comes now. */
import type { Balances, PriceInfo, Standing } from "./client";
import type { ErrorName } from "./errors";
import { worthOf, type Statement } from "./statement";
import { SCALE } from "./units";

/** `receive`: there is nothing to go on with. `bank`: what came out of it can leave. */
export type PathStep = "receive" | "buy" | "borrow" | "convert" | "bank";

const CENT = SCALE / 100n;

/**
 * The step furthest along that the account is ready for. Dollars of Potosí are
 * turned into USDC before anything else, and USDC that is left once the bonds
 * are at work, or that came out of a loan, goes to a bank. Bonds that are
 * not locked yet are no step of their own: borrowing locks them. Under a cent
 * nothing is a step.
 */
export function pathStep({ bonds, value, owed, available }: Pick<Statement, "bonds" | "value" | "owed" | "available">, ptsi: bigint, usdc: bigint): PathStep | null {
  if (ptsi >= CENT) return "convert";
  // What is left over after a sale is not "having bonds".
  if (bonds === 0n || value < CENT) return usdc >= CENT ? "buy" : "receive";
  if (owed >= CENT && usdc >= CENT) return "bank";
  if (available >= CENT) return "borrow";
  return usdc >= CENT ? "bank" : null;
}

/** Which of the vault's caps, if any, and not the bonds, is what stops this account from borrowing `amount` more: the refusal that the contract would give. */
export function capRefusal(standing: Standing | null | undefined, amount: bigint): Extract<ErrorName, "AccountCapExceeded" | "TotalCapExceeded"> | null {
  if (!standing) return null;
  const { account, total } = standing;
  // A cap of zero is no cap, as the contract has it.
  const over = ({ cap, used }: Standing["account"]) => cap > 0n && used + amount > cap;
  return over(account) ? "AccountCapExceeded" : over(total) ? "TotalCapExceeded" : null;
}

/** What the vault can still hand out, to everybody together. */
export const leftForAll = ({ total: { cap, used } }: Standing): bigint => (cap > used ? cap - used : 0n);

/** What the wallet holds of Potosí, in dollars: the bonds that are not locked, at their official value, and PTSI. Its USDC is told apart. */
export const walletWorth = ({ bond, ptsi }: Balances, price: PriceInfo): bigint => worthOf(bond, price) + ptsi;
