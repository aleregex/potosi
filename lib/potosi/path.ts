/** The way through with one wallet on mainnet, from bolivianos to bolivianos: which step comes now. */
import type { Standing } from "./client";
import type { ErrorName } from "./errors";
import type { Statement } from "./statement";
import { SCALE } from "./units";

/** `receive`: there is nothing to go on with. `bank`: what came out of it can leave. */
export type PathStep = "receive" | "buy" | "deposit" | "borrow" | "convert" | "bank";

const CENT = SCALE / 100n;

/**
 * The step furthest along that the account is ready for. Dollars of Potosí are
 * turned into USDC before anything else, and USDC that is left once the bonds
 * are at work goes to a bank. Under a cent nothing is a step.
 */
export function pathStep({ bonds, value, keptValue, wallet, available }: Pick<Statement, "bonds" | "value" | "keptValue" | "wallet" | "available">, ptsi: bigint, usdc: bigint): PathStep | null {
  if (ptsi >= CENT) return "convert";
  // What is left over after a sale is not "having bonds".
  if (bonds === 0n || value < CENT) return usdc >= CENT ? "buy" : "receive";
  if (wallet > 0n && value - keptValue >= CENT && available >= CENT) return "deposit";
  if (available >= CENT) return "borrow";
  return usdc >= CENT ? "bank" : null;
}

/** Which of the vault's caps, if any, and not the bonds, is what stops this account from borrowing `amount` more: the refusal that the contract would give. */
export function capRefusal(standing: Standing | null | undefined, amount: bigint): Extract<ErrorName, "AccountCapExceeded" | "TotalCapExceeded"> | null {
  if (!standing) return null;
  const { account, total } = standing;
  if (account.used + amount > account.cap) return "AccountCapExceeded";
  return total.used + amount > total.cap ? "TotalCapExceeded" : null;
}
