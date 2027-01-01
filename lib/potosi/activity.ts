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
  | "send"
  | "receive"
  | "repay"
  | "settle"
  | "withdraw"
  | "sell"
  | "sell_usdc"
  | "to_usdc"
  | "to_ptsi"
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

/** One event of the vault, or what moved an account without it: test bonds from the bond's faucet or the desk, and dollars sent from one account to another. */
export interface Activity {
  /** Unique, and larger for a later event. */
  id: string;
  kind: ActivityKind;
  /** The account it is about. null for what concerns the whole vault. */
  account: Address | null;
  /** The main amount: bonds or dollars, whichever `kind` moves. */
  amount: bigint | null;
  /** The other side of an exchange: dollars for a sale, bonds for a swap or a close, USDC for bonds bought or sold for it. */
  other: bigint | null;
  /** The other account whose bonds it moved, and by how many: the loan a swap took them from, or whoever closed a loan. */
  counterpart?: { account: Address; bonds: bigint };
  /** Only for dollars sent and received: who they went to, or came from. */
  party?: Address;
  /** In the list of one account: how many bonds it brought to them, or took from them. */
  moved?: bigint;
  /** Only for `exit_only`. */
  on: boolean | null;
  /** Unix seconds of the ledger that applied it. */
  time: number;
  hash: string;
  /** Explorer link when the transaction is real. */
  explorerUrl: string | null;
}

/** How many bonds the operation brought to `user`, or took from them, in the wallet and the vault together. */
export function bondsMovedFor({ kind, account, amount, other, counterpart }: Activity, user: Address | null): bigint {
  const aside = counterpart !== undefined && counterpart.account === user ? counterpart.bonds : 0n;
  if (account !== user) return aside;
  switch (kind) {
    case "faucet":
    case "buy":
      return aside + (amount ?? 0n);
    case "sell":
    case "sell_usdc":
    case "loss_booked":
      return aside - (amount ?? 0n);
    case "redeem":
    case "redeem_from":
      return aside + (other ?? 0n);
    case "close":
    case "settle":
      return aside - (other ?? 0n);
    default:
      return aside;
  }
}

/** Dollars that somebody sent, as `user` saw them when they are the one who received them. */
const seenBy = (item: Activity, user: Address): Activity =>
  item.kind === "send" && item.party === user && item.account !== null && item.account !== user ? { ...item, kind: "receive", account: user, party: item.account } : item;

/** The list of `user`: their own operations, the dollars that others sent them and what others did that moved their bonds, each with how many. */
export const listOf = (items: readonly Activity[], user: Address): Activity[] =>
  items
    .map((item) => seenBy(item, user))
    .filter(({ account, counterpart }) => account === user || counterpart?.account === user)
    .map((item) => ({ ...item, moved: bondsMovedFor(item, user) }));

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
    case "send":
      return `Sent ${a} dollars`;
    case "receive":
      return `Received ${a} dollars`;
    case "repay":
      return `Paid back ${a} dollars`;
    case "settle":
      return `Paid back ${a} dollars with ${b} locked bonds`;
    case "withdraw":
      return `Took out ${a} bonds`;
    case "sell":
      return `Sold ${a} bonds for ${b} dollars`;
    case "sell_usdc":
      return `Sold ${a} bonds for ${b} USDC`;
    case "to_usdc":
      return `Changed ${a} dollars into ${b} USDC`;
    case "to_ptsi":
      return `Changed ${a} USDC into ${b} dollars`;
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

/** A loan that somebody closed in the simulation. */
export interface ClosedLoan {
  user: Address;
  caller: Address;
  paid: bigint;
  seized: bigint;
  time: number;
  hash: string;
  /** How many operations the world had applied before it. */
  after: number;
}

/** The simulation's receipt as the event the vault would have emitted, or null when it would emit none. */
export function activityOfReceipt({ operation, effects, takenFromTarget, hash, time, explorerUrl }: Receipt, sequence: number): Activity | null {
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
  const swap = (target: Address | null): Activity => ({
    ...entry(target === null ? "redeem" : "redeem_from", effects.subject, "ptsiAmount" in operation ? operation.ptsiAmount : null, effects.bondDelta),
    // Whoever swaps against their own loan sees in the effects what it lost.
    ...(target === null ? {} : { counterpart: { account: target, bonds: -(takenFromTarget ?? -effects.collateralDelta) } }),
  });
  switch (operation.kind) {
    case "deposit":
    case "mint":
    case "repay":
    case "withdraw":
      return entry(operation.kind, operation.user, operation.amount);
    case "pay":
      return entry("pay", operation.user, operation.amount);
    case "send":
      return { ...entry("send", operation.user, operation.amount), party: operation.to };
    case "sell":
      return entry("sell", operation.user, operation.bondAmount, effects.ptsiDelta);
    case "redeem":
      return swap(null);
    case "redeem_from":
    case "exit":
      // The vault emits the event of the redemption an exit is.
      return swap(operation.target);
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

/** A loan the simulation closed, as the event the vault would have emitted. After every operation and grant of that moment. */
export const activityOfClosed = ({ user, caller, paid, seized, time, hash, after }: ClosedLoan): Activity => ({
  id: `${orderId(after)}-closed-${hash}`,
  kind: "close",
  account: user,
  amount: paid,
  other: seized,
  counterpart: { account: caller, bonds: seized },
  on: null,
  time,
  hash,
  explorerUrl: null,
});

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
