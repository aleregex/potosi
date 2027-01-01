/**
 * The vault's events as `getEvents` returns them, read into `Activity`. Pure:
 * no network here. The event names and their data are in
 * `contracts/vault/src/types.rs`.
 */
import { scValToNative, type rpc } from "@stellar/stellar-sdk";
import type { Activity, ActivityKind } from "../activity";
import type { OfficialValue } from "../client";
import { activityOfExchange, exchangeOf, type Moved } from "../exchange";
import { readTransferred } from "./codec";
import { explorerLinks, TESTNET_DEPLOYMENT, type Deployment } from "./deployment";

/** How many ledgers one request is asked to cover. The public RPC looks through no more than this. */
export const LEDGERS_PER_REQUEST = 10_000;
/** The oldest ledger moves on while the requests are on their way: start a few minutes after it. */
export const OLDEST_MARGIN = 120;

/** The history from `oldest` to `latest` cut into `[start, end)` pieces, the newest first. */
export function ledgerChunks(oldest: number, latest: number, margin = OLDEST_MARGIN): Array<[number, number]> {
  const first = Math.min(oldest + margin, latest);
  const chunks: Array<[number, number]> = [];
  for (let end = latest + 1; end > first; end -= LEDGERS_PER_REQUEST) {
    chunks.push([Math.max(first, end - LEDGERS_PER_REQUEST), end]);
  }
  return chunks;
}

interface Shape {
  kind: ActivityKind;
  /** Whether the first topic after the name is the account. */
  account?: true;
  /** Fields of the data. */
  amount?: string;
  other?: string;
  /** The field with the bonds of the account in the second topic, and whether it got them or lost them. */
  counterpart?: { field: string; gets: boolean };
}

const SHAPES: Record<string, Shape> = {
  // The bond's own event for new bonds. On testnet they come from its faucet, and the vault has no event by this name.
  mint: { kind: "faucet", account: true, amount: "amount" },
  // The desk's.
  bought: { kind: "buy", account: true, amount: "bonds", other: "usdc" },
  deposited: { kind: "deposit", account: true, amount: "amount" },
  minted: { kind: "mint", account: true, amount: "amount" },
  paid: { kind: "pay", account: true, amount: "amount" },
  repaid: { kind: "repay", account: true, amount: "amount" },
  settled: { kind: "settle", account: true, amount: "amount", other: "bonds" },
  withdrawn: { kind: "withdraw", account: true, amount: "amount" },
  sold: { kind: "sell", account: true, amount: "amount", other: "paid" },
  redeemed: { kind: "redeem", account: true, amount: "amount", other: "bonds" },
  redeemed_from: { kind: "redeem_from", account: true, amount: "amount", other: "bonds", counterpart: { field: "collateral_taken", gets: false } },
  position_closed: { kind: "close", account: true, amount: "debt", other: "seized", counterpart: { field: "seized", gets: true } },
  over_limit_started: { kind: "over_limit_started", account: true },
  over_limit_cleared: { kind: "over_limit_cleared", account: true },
  agent_set: { kind: "agent_set", account: true },
  agent_revoked: { kind: "agent_revoked", account: true },
  agent_topped_up: { kind: "agent_topup", account: true, amount: "amount" },
  agent_repaid: { kind: "agent_repay", account: true, amount: "amount" },
  position_frozen: { kind: "position_frozen", account: true },
  position_unfrozen: { kind: "position_unfrozen", account: true },
  loss_booked: { kind: "loss_booked", account: true, amount: "amount" },
  position_released: { kind: "position_released", account: true },
  vault_frozen: { kind: "vault_frozen" },
  vault_unfrozen: { kind: "vault_unfrozen" },
  issuance_paused: { kind: "issuance_paused" },
  issuance_resumed: { kind: "issuance_resumed" },
  exit_only_set: { kind: "exit_only" },
  loss_written_off: { kind: "loss_written_off", amount: "missing" },
  excess_booked: { kind: "excess_booked", amount: "excess" },
  shortfall_covered: { kind: "shortfall_covered", amount: "amount" },
};

type EventReply = Pick<rpc.Api.EventResponse, "id" | "topic" | "value" | "ledgerClosedAt" | "txHash">;

/** One token that an account gave or got. By itself it says nothing yet: a swap is at least two of them. */
export interface TokenMove extends Moved {
  /** What it is when nothing else of its transaction explains it: dollars sent or received. null for the other tokens, which this app does not list. */
  alone: Activity | null;
  id: string;
  hash: string;
  account: string;
  time: number;
  explorerUrl: string;
}

export function decodeMove(event: EventReply & Pick<rpc.Api.EventResponse, "contractId">, account: string, { bond, ptsi, swapUsdc, explorer }: Pick<Deployment, "bond" | "ptsi" | "swapUsdc" | "explorer">): TokenMove | null {
  const sent = decodeTransfer(event, explorer);
  const contract = String(event.contractId);
  const token = contract === ptsi ? "PTSI" : contract === bond ? "BOND" : contract === swapUsdc ? "USDC" : null;
  if (sent === null || sent.amount === null || token === null) return null;
  const delta = (sent.party === account ? sent.amount : 0n) - (sent.account === account ? sent.amount : 0n);
  return { token, delta, alone: token === "PTSI" ? sent : null, id: sent.id, hash: sent.hash, account, time: sent.time, explorerUrl: sent.explorerUrl! };
}

/** The list with each swap as one thing. What the vault says of a transaction is the whole of it, so the tokens that moved in it are left out. */
export function joinMoves(items: readonly (Activity | TokenMove)[]): Activity[] {
  const isMove = (item: Activity | TokenMove): item is TokenMove => "delta" in item;
  const ofVault = new Set(items.flatMap((item) => (isMove(item) ? [] : [item.hash])));
  const together = new Map<string, TokenMove[]>();
  for (const item of items) if (isMove(item) && !ofVault.has(item.hash)) together.set(item.hash, [...(together.get(item.hash) ?? []), item]);
  return items.flatMap((item) => {
    if (!isMove(item)) return [item];
    const moves = together.get(item.hash);
    if (moves === undefined) return [];
    const swap = exchangeOf(moves);
    if (swap === null) return item.alone === null ? [] : [item.alone];
    // Once, in the place of its first movement.
    return moves[0] === item ? [{ ...activityOfExchange({ ...swap, user: item.account, hash: item.hash, time: item.time, simulated: false, explorerUrl: item.explorerUrl }), id: item.id }] : [];
  });
}

/** Dollars sent from one account to another: the `transfer` event of PTSI, by SEP-41. */
export function decodeTransfer({ id, topic, value, ledgerClosedAt, txHash }: EventReply, explorer = TESTNET_DEPLOYMENT.explorer): Activity | null {
  const [name, from, to] = topic.map((item) => scValToNative(item) as unknown);
  if (name !== "transfer" || typeof from !== "string" || typeof to !== "string") return null;
  return {
    id,
    kind: "send",
    account: from,
    party: to,
    amount: readTransferred(scValToNative(value)),
    other: null,
    on: null,
    time: Math.floor(Date.parse(ledgerClosedAt) / 1000),
    hash: txHash,
    explorerUrl: explorerLinks(explorer).transaction(txHash),
  };
}

/** null for an event this app does not know, or whose data is not what the vault writes. */
export function decodeEvent({ id, topic, value, ledgerClosedAt, txHash }: EventReply, explorer = TESTNET_DEPLOYMENT.explorer): Activity | null {
  const [name, subject, second] = topic.map((item) => scValToNative(item) as unknown);
  if (typeof name !== "string" || !Object.hasOwn(SHAPES, name)) return null;
  const { kind, account, amount, other, counterpart } = SHAPES[name];
  const data = (scValToNative(value) ?? {}) as Record<string, unknown>;
  const read = (field: string | undefined) => (field === undefined ? null : data[field]);
  const main = read(amount);
  const exchanged = read(other);
  const bonds = read(counterpart?.field);
  if (account && typeof subject !== "string") return null;
  if ((amount !== undefined && typeof main !== "bigint") || (other !== undefined && typeof exchanged !== "bigint")) return null;
  return {
    id,
    kind,
    account: account ? (subject as string) : null,
    amount: main as bigint | null,
    other: exchanged as bigint | null,
    ...(counterpart && typeof second === "string" && typeof bonds === "bigint" ? { counterpart: { account: second, bonds: counterpart.gets ? bonds : -bonds } } : {}),
    on: kind === "exit_only" ? data.on === true : null,
    time: Math.floor(Date.parse(ledgerClosedAt) / 1000),
    hash: txHash,
    explorerUrl: explorerLinks(explorer).transaction(txHash),
  };
}

/** A report of the price contract, or null for its other events. */
export function decodeReport({ topic, value, ledgerClosedAt }: EventReply): OfficialValue | null {
  if (scValToNative(topic[0]) !== "nav_reported") return null;
  const { nav, timestamp } = (scValToNative(value) ?? {}) as Record<string, unknown>;
  if (typeof nav !== "bigint" || typeof timestamp !== "bigint") return null;
  return { nav, timestamp: Number(timestamp), since: Math.floor(Date.parse(ledgerClosedAt) / 1000) };
}
