/**
 * What the vault did, as a list anyone can read, and the figures counted from
 * it. Pure: both modes hand it the same shape.
 */
import type { Address, Receipt } from "./client";
import type { Purchase } from "./desk";
import { formatAmount } from "./units";

export type ActivityKind =
  | "faucet"
  | "buy"
  | "deposit"
  | "mint"
  | "pay"
  | "repay"
  | "withdraw"
  | "sell"
  | "redeem"
  | "redeem_from"
  | "close"
  | "over_limit_started"
  | "over_limit_cleared"
  | "agent_set"
  | "agent_revoked"
  | "agent_topup"
  | "agent_repay"
  | "position_frozen"
  | "position_unfrozen"
  | "loss_booked"
  | "position_released"
  | "vault_frozen"
  | "vault_unfrozen"
  | "issuance_paused"
  | "issuance_resumed"
  | "exit_only"
  | "loss_written_off"
  | "excess_booked"
  | "shortfall_covered";

/** One event of the vault, or test bonds that came to an account: from the bond's faucet, or bought at the desk. */
export interface Activity {
  /** Unique, and larger for a later event. */
  id: string;
  kind: ActivityKind;
  /** The account it is about. null for what concerns the whole vault. */
  account: Address | null;
  /** The main amount: bonds or dollars, whichever `kind` moves. */
  amount: bigint | null;
  /** The other side of an exchange: dollars for a sale, bonds for a swap or a close, USDC for bonds bought at the desk. */
  other: bigint | null;
  /** Only for `exit_only`. */
  on: boolean | null;
  /** Unix seconds of the ledger that applied it. */
  time: number;
  hash: string;
  /** Explorer link when the transaction is real. */
  explorerUrl: string | null;
}

export interface ActivityFeed {
  /** Newest first. */
  items: Activity[];
  /** Time of the reading, to say how long ago something happened. */
  now: number;
  /** Where the history that was searched begins. null: at the start of the simulation. */
  windowStart: number | null;
  simulated: boolean;
}

/** Figures counted from events: they cover the window and nothing before it. */
export interface ActivitySummary {
  /** Different accounts that locked bonds. */
  accounts: number;
  /** Dollars created: taken by accounts, paid straight out, or paid for bonds sold to the vault. */
  issued: bigint;
  paidBack: bigint;
  sales: number;
  bondsSold: bigint;
  swaps: number;
  dollarsSwapped: bigint;
  closes: number;
}

/** What the vault and the token say at this moment. */
export interface UsageNow {
  bondsLocked: bigint;
  /** Every PTSI in existence. */
  dollarsOutstanding: bigint;
  /** What vault accounts owe. */
  owed: bigint;
  /** Bonds that swaps are paid from. */
  reserve: bigint;
}

export interface Usage extends ActivityFeed {
  current: UsageNow;
  counted: ActivitySummary;
}

export function summarize(items: readonly Activity[]): ActivitySummary {
  const accounts = new Set<Address>();
  const total: ActivitySummary = {
    accounts: 0,
    issued: 0n,
    paidBack: 0n,
    sales: 0,
    bondsSold: 0n,
    swaps: 0,
    dollarsSwapped: 0n,
    closes: 0,
  };
  for (const { kind, account, amount, other } of items) {
    if ((kind === "deposit" || kind === "agent_topup") && account !== null) accounts.add(account);
    else if (kind === "mint" || kind === "pay") total.issued += amount ?? 0n;
    else if (kind === "repay" || kind === "agent_repay") total.paidBack += amount ?? 0n;
    else if (kind === "sell") {
      total.sales += 1;
      total.bondsSold += amount ?? 0n;
      total.issued += other ?? 0n;
    } else if (kind === "redeem" || kind === "redeem_from") {
      total.swaps += 1;
      total.dollarsSwapped += amount ?? 0n;
    } else if (kind === "close") total.closes += 1;
  }
  total.accounts = accounts.size;
  return total;
}

/** One event in plain words. */
export function activityText({ kind, amount, other, on }: Activity): string {
  const a = formatAmount(amount ?? 0n);
  const b = formatAmount(other ?? 0n);
  switch (kind) {
    case "faucet":
      return `Received ${a} test bonds`;
    case "buy":
      return `Bought ${a} test bonds with ${b} test USDC`;
    case "deposit":
      return `Locked ${a} bonds`;
    case "mint":
      return `Got ${a} dollars`;
    case "pay":
      return `Paid ${a} dollars from the vault`;
    case "repay":
      return `Paid back ${a} dollars`;
    case "withdraw":
      return `Took out ${a} bonds`;
    case "sell":
      return `Sold ${a} bonds for ${b} dollars`;
    case "redeem":
      return `Swapped ${a} dollars for ${b} bonds`;
    case "redeem_from":
      return `Swapped ${a} dollars for ${b} bonds, partly from another account`;
    case "close":
      return `Account closed: ${a} dollars paid off for ${b} bonds`;
    case "over_limit_started":
      return "Account reported over the close line";
    case "over_limit_cleared":
      return "Report over the close line cleared";
    case "agent_set":
      return "Named a helper";
    case "agent_revoked":
      return "Removed the helper";
    case "agent_topup":
      return `Helper locked ${a} bonds`;
    case "agent_repay":
      return `Helper paid back ${a} dollars`;
    case "position_frozen":
      return "Account frozen by the bond issuer";
    case "position_unfrozen":
      return "Account unfrozen by the bond issuer";
    case "loss_booked":
      return `${a} missing bonds taken from a frozen account`;
    case "position_released":
      return "Account reopened by the admin";
    case "vault_frozen":
      return "Vault frozen by the bond issuer";
    case "vault_unfrozen":
      return "Vault unfrozen by the bond issuer";
    case "issuance_paused":
      return "New dollars paused";
    case "issuance_resumed":
      return "New dollars resumed";
    case "exit_only":
      return on ? "Exit-only mode switched on" : "Exit-only mode switched off";
    case "loss_written_off":
      return `${a} missing bonds written off`;
    case "excess_booked":
      return `${a} unexpected bonds booked`;
    case "shortfall_covered":
      return `Reserve covered ${a} bonds of an earlier loss`;
  }
}

export function timeAgo(time: number, now: number): string {
  const secs = Math.max(0, now - time);
  if (secs < 60) return "just now";
  if (secs < 3_600) return `${Math.floor(secs / 60)} min ago`;
  if (secs < 86_400) return `${Math.floor(secs / 3_600)} h ago`;
  const days = Math.floor(secs / 86_400);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

/** Ids sort by when things happened. A grant comes right after the operation applied before it. */
const orderId = (sequence: number) => String(sequence).padStart(10, "0");

/** Test bonds of the simulation's faucet or desk, as the event the bond or the desk would have emitted. */
export function activityOfGrant({ account, amount, paid, time, hash, after }: { account: Address; amount: bigint; paid: bigint | null; time: number; hash: string; after: number }, index: number): Activity {
  return { id: `${orderId(after)}-${orderId(index)}`, kind: paid === null ? "faucet" : "buy", account, amount, other: paid, on: null, time, hash, explorerUrl: null };
}

/** The simulation's receipt as the event the vault would have emitted, or null when it would emit none. */
export function activityOfReceipt({ operation, effects, hash, time, explorerUrl }: Receipt, sequence: number): Activity | null {
  const entry = (kind: ActivityKind, account: Address, amount: bigint | null = null, other: bigint | null = null): Activity => ({
    id: orderId(sequence),
    kind,
    account,
    amount,
    other,
    on: null,
    time,
    hash,
    explorerUrl,
  });
  switch (operation.kind) {
    case "deposit":
    case "mint":
    case "repay":
    case "withdraw":
      return entry(operation.kind, operation.user, operation.amount);
    case "pay":
      return entry("pay", operation.user, operation.amount);
    case "sell":
      return entry("sell", operation.user, operation.bondAmount, effects.ptsiDelta);
    case "redeem":
    case "redeem_from":
      return entry(operation.kind, operation.caller, operation.ptsiAmount, effects.bondDelta);
    case "exit":
      // The vault emits the event of the redemption it is.
      return entry(operation.target === null ? "redeem" : "redeem_from", operation.caller, operation.ptsiAmount, effects.bondDelta);
    case "agent_topup":
    case "agent_repay":
      return entry(operation.kind, operation.user, operation.amount);
    case "set_agent":
      return entry("agent_set", operation.user);
    case "revoke_agent":
      return entry("agent_revoked", operation.user);
    case "sync_freeze":
      return effects.collateralDelta < 0n ? entry("loss_booked", operation.user, -effects.collateralDelta) : null;
    case "approve_topups":
      // An allowance is a call on the bond: the vault says nothing.
      return null;
  }
}

/** A purchase at the desk, before the network lists its event. */
export const activityOfPurchase = ({ buyer, bonds, usdc, time, hash, explorerUrl }: Purchase): Activity => ({
  id: hash,
  kind: "buy",
  account: buyer,
  amount: bonds,
  other: usdc,
  on: null,
  time,
  hash,
  explorerUrl,
});
