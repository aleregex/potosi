/**
 * What the counter does for the visitor, as steps on a client: bonds in and
 * dollars out, dollars back, and the request that has to be refused.
 */
import type { Address, PotosiClient, Receipt } from "./client";
import { ErrorCode, PotosiError, isPotosiError } from "./errors";
import { tooMuch } from "./statement";

type Counter = Pick<PotosiClient, "balances" | "submit">;

/**
 * Keeps every bond of the wallet in Potosí and takes `amount` dollars. Two
 * operations: after a failure between them, a second call only does what is left.
 */
export async function getDollars(client: Counter, account: Address, amount: bigint): Promise<Receipt> {
  const { bond } = await client.balances(account);
  if (bond > 0n) await client.submit({ kind: "deposit", user: account, amount: bond });
  return client.submit({ kind: "mint", user: account, amount });
}

export const giveBack = (client: Pick<Counter, "submit">, account: Address, amount: bigint): Promise<Receipt> =>
  client.submit({ kind: "repay", user: account, amount });

/** A request over the limit, as the contract answered it. */
export interface Refusal {
  asked: bigint;
  limit: bigint;
  /** Dollars that reached the wallet: its balance after the request less the one before. */
  received: bigint;
  /** The contract's error number. */
  code: number;
}

/**
 * Asks the vault for more than the limit, the way Break It's first attack does:
 * the contract runs the call and refuses it, and a refused call is never sent.
 * Fails when the vault refuses for any other reason or does not refuse at all.
 */
export async function askTooMuch(client: Pick<PotosiClient, "balances" | "limit" | "simulate" | "price">, account: Address): Promise<Refusal> {
  const [{ maxDebt, available }, before] = await Promise.all([client.limit(account), client.balances(account)]);
  if (available === 0n) throw new PotosiError((await client.price()).mintPriceError ?? "StalePrice");
  const asked = tooMuch(available);
  const refused = await client.simulate({ kind: "mint", user: account, amount: asked }).then(
    () => null,
    (error: unknown) => error,
  );
  if (!isPotosiError(refused) || refused.errorName !== "AboveLimit") throw refused ?? new PotosiError("TransactionRejected");
  const after = await client.balances(account);
  return { asked, limit: maxDebt, received: after.ptsi - before.ptsi, code: ErrorCode.AboveLimit };
}

/**
 * After an operation whose end is not known: whether it did go through. What is
 * owed tells, because both operations change it by exactly their amount.
 */
export async function wentThrough(client: Pick<PotosiClient, "position">, account: Address, owedBefore: bigint, change: bigint): Promise<boolean> {
  return (await client.position(account)).debt === owedBefore + change;
}
