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
 * With `depositing` false the wallet's bonds stay there: the kept ones are enough.
 */
export async function getDollars(client: Counter, account: Address, amount: bigint, depositing = true): Promise<Receipt> {
  const bond = depositing ? (await client.balances(account)).bond : 0n;
  if (bond > 0n) await client.submit({ kind: "deposit", user: account, amount: bond });
  return client.submit({ kind: "mint", user: account, amount });
}

/**
 * Sends `amount` dollars to somebody else, lent against the account's bonds, with
 * the same first step as `getDollars` and the same way to try again. The dollars
 * that the account already has stay where they are.
 */
export async function payDollars(client: Counter, account: Address, to: Address, amount: bigint, depositing = true): Promise<Receipt> {
  const bond = depositing ? (await client.balances(account)).bond : 0n;
  if (bond > 0n) await client.submit({ kind: "deposit", user: account, amount: bond });
  return client.submit({ kind: "pay", user: account, to, amount });
}

export const giveBack = (client: Pick<Counter, "submit">, account: Address, amount: bigint): Promise<Receipt> =>
  client.submit({ kind: "repay", user: account, amount });

/**
 * Takes every kept bond back to the wallet, which the vault allows once nothing
 * is owed. Without kept bonds it does nothing, so it can always be tried again.
 */
export async function freeBonds(client: Pick<PotosiClient, "position" | "submit">, account: Address): Promise<void> {
  const { collateral } = await client.position(account);
  if (collateral > 0n) await client.submit({ kind: "withdraw", user: account, amount: collateral });
}

/** Moves bonds into Potosí, or back to the wallet. */
export const moveBonds = (client: Pick<Counter, "submit">, account: Address, kind: "deposit" | "withdraw", amount: bigint): Promise<Receipt> =>
  client.submit({ kind, user: account, amount });

/** After a move whose end is not known: whether the kept bonds did change by `change`. */
export async function bondsMoved(client: Pick<PotosiClient, "position">, account: Address, keptBefore: bigint, change: bigint): Promise<boolean> {
  return (await client.position(account)).collateral === keptBefore + change;
}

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
 *
 * Without bonds in the vault every amount is refused, which would prove nothing
 * about the limit. So the bonds of the wallet are put in for the request, and
 * taken out again whatever the answer. If that last step fails the answer
 * stands, and the account shows that the bonds are still kept.
 */
export async function askTooMuch(client: PotosiClient, account: Address): Promise<Refusal> {
  const { mintPrice, mintPriceError } = await client.price();
  if (mintPrice === null) throw new PotosiError(mintPriceError ?? "StalePrice");
  const { bond } = await client.balances(account);
  if (bond > 0n) await client.submit({ kind: "deposit", user: account, amount: bond });
  try {
    return await refusedRequest(client, account);
  } finally {
    await freeBonds(client, account).catch(() => {});
  }
}

async function refusedRequest(client: PotosiClient, account: Address): Promise<Refusal> {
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
