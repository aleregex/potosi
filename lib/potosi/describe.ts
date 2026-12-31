/** Turns operations, effects and times into the plain text the interface shows. */
import type { Effects, Operation } from "./client";
import { BOND_SYMBOL, PTSI_SYMBOL } from "./config";
import { formatAmount } from "./units";

export interface EffectLine {
  label: string;
  value: string;
}

function signed(value: bigint, symbol: string): string {
  const sign = value > 0n ? "+" : "";
  return `${sign}${formatAmount(value)} ${symbol}`;
}

/** A network address cut to its ends ("GCHR…7GZA"). Short names stay whole. */
export function shortAddress(address: string): string {
  return address.length > 24 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}

/** The lines of a preview or a result: only what actually changes. */
export function describeEffects(effects: Effects): EffectLine[] {
  const lines: EffectLine[] = [];
  if (effects.bondDelta !== 0n) lines.push({ label: "Bonds in your wallet", value: signed(effects.bondDelta, BOND_SYMBOL) });
  if (effects.collateralDelta !== 0n) lines.push({ label: "Bonds locked in the vault", value: signed(effects.collateralDelta, BOND_SYMBOL) });
  if (effects.debtDelta !== 0n) lines.push({ label: "Dollars you owe", value: signed(effects.debtDelta, PTSI_SYMBOL) });
  if (effects.ptsiDelta !== 0n) lines.push({ label: "PTSI in your wallet", value: signed(effects.ptsiDelta, PTSI_SYMBOL) });
  if (effects.paidTo !== null) lines.push({ label: `Paid to ${shortAddress(effects.paidTo)}`, value: `${formatAmount(effects.paidAmount)} ${PTSI_SYMBOL}` });
  if (effects.feeAsset !== null) {
    lines.push({ label: "Fee", value: `${formatAmount(effects.fee)} ${effects.feeAsset === "BOND" ? BOND_SYMBOL : PTSI_SYMBOL}` });
  }
  if (effects.priceUsed !== null) lines.push({ label: "Price used", value: `$${formatAmount(effects.priceUsed, { minDecimals: 7 })} per bond` });
  if (lines.length === 0) lines.push({ label: "Balances", value: "No change" });
  return lines;
}

const OPERATION_TITLES: Record<Operation["kind"], string> = {
  deposit: "Lock bonds",
  mint: "Get dollars",
  repay: "Pay back",
  withdraw: "Take bonds out",
  pay: "Pay",
  send: "Send dollars",
  sell: "Sell to the vault",
  redeem: "Swap PTSI for bonds",
  redeem_from: "Swap PTSI for someone's locked bonds",
  exit: "Emergency exit",
  sync_freeze: "Check for a freeze",
  set_agent: "Give a helper permission",
  revoke_agent: "Remove the helper's permission",
  approve_topups: "Let the helper add bonds",
  agent_topup: "Helper adds bonds",
  agent_repay: "Helper pays back",
};

export function operationTitle(kind: Operation["kind"]): string {
  return OPERATION_TITLES[kind];
}

/** The exact call, written the way the contract receives it. */
export function describeCall(operation: Operation): string {
  // Exact, not rounded for display: an attack can differ from the limit by one unit.
  const amount = (value: bigint) => formatAmount(value, { maxDecimals: 7 });
  switch (operation.kind) {
    case "deposit":
    case "mint":
    case "repay":
    case "withdraw":
      return `${operation.kind}(${operation.user}, ${amount(operation.amount)})`;
    case "pay":
      return `pay(${operation.user}, ${operation.to}, ${amount(operation.amount)})`;
    case "send":
      return `transfer(${operation.user}, ${operation.to}, ${amount(operation.amount)})`;
    case "sell":
      return `sell(${operation.user}, ${amount(operation.bondAmount)})`;
    case "redeem":
      return `redeem(${operation.caller}, ${amount(operation.ptsiAmount)})`;
    case "redeem_from":
      return `redeem_from(${operation.caller}, ${amount(operation.ptsiAmount)}, ${operation.target})`;
    case "exit":
      return `exit(${operation.caller}, ${amount(operation.ptsiAmount)}, ${operation.target ?? "none"})`;
    case "sync_freeze":
      return `sync_freeze(${operation.user})`;
    case "set_agent":
      return `set_agent(${operation.user}, ${operation.agent}, limits)`;
    case "revoke_agent":
      return `revoke_agent(${operation.user})`;
    case "approve_topups":
      return `approve(${operation.user}, vault, ${amount(operation.amount)})`;
    case "agent_topup":
    case "agent_repay":
      return `${operation.kind}(${operation.agent}, ${operation.user}, ${amount(operation.amount)})`;
  }
}

const CLOCK_FORMAT = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "UTC",
});

/** "Friday, Dec 18, 22:00 UTC" */
export function formatClock(unixSeconds: number): string {
  return `${CLOCK_FORMAT.format(new Date(unixSeconds * 1000))} UTC`;
}

export function weekdayName(unixSeconds: number): string {
  return ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][
    new Date(unixSeconds * 1000).getUTCDay()
  ];
}

/** "1 h", "18 h", "2 d 18 h" */
export function formatAge(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  if (hours < 1) return `${Math.floor(seconds / 60)} min`;
  if (hours < 48) return `${hours} h`;
  return `${Math.floor(hours / 24)} d ${hours % 24} h`;
}
