/**
 * The helper's fixed rule. A pure function of what it reads: no model, no
 * memory, no network. It only proposes what the vault lets a helper do, which
 * is to add the user's bonds or to pay back the user's own PTSI.
 */
import type { AgentStatus, Balances, Health, Position, PriceInfo } from "./client";
import { DAY } from "./params";
import { maxDebt, minCollateral } from "./pricing";
import { BPS, formatAmount, formatBps, mulDivCeil, mulDivFloor } from "./units";

/** The helper acts when the debt is above this share of the limit. */
export const TRIGGER_BPS = 9_500n;
/** When it acts, it brings the debt back to this share of the limit. */
export const TARGET_BPS = 8_500n;

export interface KeeperInput {
  /** Locked bonds. */
  collateral: bigint;
  /** PTSI owed. */
  debt: bigint;
  /** Price for getting dollars. null when there is none. */
  price: bigint | null;
  /** Borrowing limit. 0 while the official price is too old. */
  ltvBps: number;
  /** Bonds in the user's wallet. */
  freeBonds: bigint;
  /** Bonds the vault may still take from that wallet. */
  allowance: bigint;
  /** PTSI in the user's wallet. */
  ptsi: bigint;
  /** False while the position or the vault is frozen. Paying back still works then. */
  canAddBonds: boolean;
  maxPerOp: bigint;
  /** What is left of today's limit for adding bonds. */
  leftToAdd: bigint;
  /** What is left of today's limit for paying back. */
  leftToRepay: bigint;
  now: number;
  /** Last second the helper can act. */
  expiresAt: number;
}

export interface KeeperAction {
  kind: "topup" | "repay";
  amount: bigint;
}

export interface Decision {
  /** null when the helper does nothing. */
  action: KeeperAction | null;
  /** One plain sentence saying why. */
  reason: string;
}

/** What is left of a daily limit. */
export function leftToday(maxPerDay: bigint, used: bigint): bigint {
  return maxPerDay > used ? maxPerDay - used : 0n;
}

/**
 * Most bonds the helper could ever add under these limits: one daily limit for
 * every UTC day it can still act in. The vault is allowed this much.
 */
export function allowanceFor(limits: { maxPerDay: bigint; expiresAt: number }, now: number): bigint {
  const days = Math.floor(limits.expiresAt / DAY) - Math.floor(now / DAY) + 1;
  return days > 0 ? limits.maxPerDay * BigInt(days) : 0n;
}

/** The rule's input from what `PotosiClient` reads. */
export function keeperInput({
  status,
  position,
  balances,
  price,
  health,
}: {
  status: AgentStatus;
  position: Position;
  balances: Balances;
  price: PriceInfo;
  health: Health;
}): KeeperInput {
  const { limits } = status;
  return {
    collateral: position.collateral,
    debt: position.debt,
    price: price.mintPrice,
    ltvBps: price.maxLtvBps,
    freeBonds: balances.bond,
    allowance: status.allowance,
    ptsi: balances.ptsi,
    canAddBonds: position.state === "active" && !health.frozen,
    maxPerOp: limits.maxPerOp,
    leftToAdd: leftToday(limits.maxPerDay, status.addedToday),
    leftToRepay: leftToday(limits.maxPerDay, status.repaidToday),
    now: price.now,
    expiresAt: limits.expiresAt,
  };
}

const smallest = (first: bigint, ...rest: bigint[]) => rest.reduce((low, value) => (value < low ? value : low), first);

/** Debt as a share of the limit, rounded up so it never reads safer than it is. */
function share(debt: bigint, limit: bigint): string {
  return formatBps(Number(mulDivCeil(debt, BPS, limit)));
}

const nothing = (reason: string): Decision => ({ action: null, reason });

export function decide(input: KeeperInput): Decision {
  const { collateral, debt, price, ltvBps, maxPerOp } = input;
  if (input.now > input.expiresAt) return nothing("The helper's time has ended, so it does nothing.");
  if (debt === 0n) return nothing("Nothing is owed, so there is nothing to protect.");

  const priced = price !== null && ltvBps > 0;
  const limit = priced ? maxDebt(collateral, price, ltvBps) : 0n;
  if (limit > 0n && debt * BPS <= limit * TRIGGER_BPS) {
    return nothing(
      `Debt is ${share(debt, limit)} of the limit. The helper only acts above ${formatBps(Number(TRIGGER_BPS))}.`,
    );
  }
  const head = limit > 0n ? `Debt is ${share(debt, limit)} of the limit` : "The limit is 0 right now";

  // Bonds first. Without a price there is no limit for them to raise.
  let noBonds: string;
  if (!priced) noBonds = "adding bonds does not help while there is no limit";
  else if (!input.canAddBonds) noBonds = "bonds cannot be locked while frozen";
  else {
    // The smallest collateral whose limit leaves the debt at the target, rounded up twice.
    const needed = minCollateral(mulDivCeil(debt, BPS, TARGET_BPS), price, ltvBps) - collateral;
    const amount = smallest(needed, input.freeBonds, input.allowance, maxPerOp, input.leftToAdd);
    if (amount > 0n) {
      const after = maxDebt(collateral + amount, price, ltvBps);
      let why = "";
      if (amount < needed) {
        if (amount === maxPerOp) why = ", the most per action";
        else if (amount === input.leftToAdd) why = ", all that is left for today";
        else if (amount === input.freeBonds) why = ", all the free bonds";
        else why = ", all the vault is still allowed to take";
      }
      const result = after > 0n ? ` brings it to ${share(debt, after)}` : " is not enough for a limit yet";
      return { action: { kind: "topup", amount }, reason: `${head}; adding ${formatAmount(amount)} bonds${why ? `${why},` : ""}${result}.` };
    }
    if (input.freeBonds === 0n) noBonds = "there are no free bonds";
    else if (input.allowance === 0n) noBonds = "the vault is not allowed to take any more bonds";
    else if (input.leftToAdd === 0n) noBonds = "today's limit for adding bonds is used up";
    else noBonds = "the most per action is 0";
  }

  // Otherwise pay back. The target is rounded down, so what is paid is rounded up.
  const needed = debt - mulDivFloor(limit, TARGET_BPS, BPS);
  const amount = smallest(needed, input.ptsi, maxPerOp, input.leftToRepay);
  if (amount > 0n) {
    let why = "";
    if (amount < needed) {
      if (amount === maxPerOp) why = ", the most per action";
      else if (amount === input.leftToRepay) why = ", all that is left for today";
      else why = ", all the PTSI in the wallet";
    }
    const result =
      limit > 0n ? `brings it to ${share(debt - amount, limit)}` : `lowers what is owed to ${formatAmount(debt - amount)} PTSI`;
    return {
      action: { kind: "repay", amount },
      reason: `${head}; ${noBonds}, so paying back ${formatAmount(amount)} PTSI${why ? `${why},` : ""} ${result}.`,
    };
  }

  let noRepay: string;
  if (input.ptsi === 0n) noRepay = "there is no PTSI to pay back with";
  else if (input.leftToRepay === 0n) noRepay = "today's limit for paying back is used up";
  else noRepay = "the most per action is 0";
  return nothing(`${head}, but the helper cannot act: ${noBonds}, and ${noRepay}.`);
}
