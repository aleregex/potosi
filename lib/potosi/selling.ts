/** Bonds back into dollars: what an account can sell to the vault, for how much, and the steps it takes. */
import type { Address, PositionState, PotosiClient, PriceInfo, Receipt } from "./client";
import { LIVE_PARAMS } from "./params";
import { sellQuote } from "./pricing";
import type { Statement } from "./statement";
import { offeredToWithdraw } from "./withdrawable";

/** What stands in the way of a sale. "giveBack": a debt holds every bond. "halted": deposited bonds cannot leave now. */
export type NoSale = "stopped" | "bonds" | "price" | "giveBack" | "halted";

/** The bonds in the wallet and the deposited ones that no debt holds. */
export const mostToSell = ({ wallet, owed }: Pick<Statement, "wallet" | "owed">, withdrawable: bigint): bigint => wallet + offeredToWithdraw(withdrawable, owed);

export function missingToSell(statement: Statement, state: PositionState, { sellPrice }: Pick<PriceInfo, "sellPrice">, withdrawable: bigint): NoSale | null {
  if (state !== "active") return "stopped";
  if (statement.bonds === 0n) return "bonds";
  if (sellPrice === null) return "price";
  if (mostToSell(statement, withdrawable) > 0n) return null;
  return statement.owed > 0n ? "giveBack" : "halted";
}

/** What the live contract pays for `bonds` and the fee it keeps. The price is the one of the moment it is applied. */
export const saleOf = (bonds: bigint, sellPrice: bigint): { out: bigint; fee: bigint } => sellQuote(bonds, sellPrice, LIVE_PARAMS);

/**
 * Sells `bonds`. The vault buys from the wallet, so what is missing there is
 * withdrawn first: two operations, and after a failure between them a second
 * call only does what is left. `onStep` hears which one is being sent.
 */
export async function sellBonds(client: Pick<PotosiClient, "balances" | "submit">, account: Address, bonds: bigint, onStep?: (step: "withdraw" | "sell") => void): Promise<Receipt> {
  const { bond } = await client.balances(account);
  if (bond < bonds) {
    onStep?.("withdraw");
    await client.submit({ kind: "withdraw", user: account, amount: bonds - bond });
  }
  onStep?.("sell");
  return client.submit({ kind: "sell", user: account, bondAmount: bonds });
}
