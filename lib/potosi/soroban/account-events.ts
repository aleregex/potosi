/** The vault's events that name an account, as far back as the public RPC keeps them: about a week. */
import { scValToNative, type rpc } from "@stellar/stellar-sdk";
import { ACCOUNT_EVENTS, mergeEvents, type VaultEvent } from "../accounts";
import { OLDEST_MARGIN, ledgerChunks } from "./events";
import { SorobanNetwork, type NetworkOptions } from "./network";

/** More than the ledgers skipped at the old end of the window take, in seconds. */
const MARGIN_SECONDS = OLDEST_MARGIN * 8;

type EventReply = Pick<rpc.Api.EventResponse, "id" | "topic" | "value" | "ledgerClosedAt" | "txHash">;

/** null for an event that names no account. */
export function decodeVaultEvent({ id, topic, value, ledgerClosedAt, txHash }: EventReply): VaultEvent | null {
  const [name, account] = topic.map((item) => scValToNative(item) as unknown);
  if (typeof name !== "string" || !ACCOUNT_EVENTS.includes(name) || typeof account !== "string") return null;
  const data = (scValToNative(value) ?? {}) as { debt?: unknown };
  const repayment = name === "repaid" || name === "agent_repaid";
  return {
    id,
    name,
    account,
    debt: repayment && typeof data.debt === "bigint" ? data.debt.toString() : null,
    time: Math.floor(Date.parse(ledgerClosedAt) / 1000),
    hash: txHash,
  };
}

export interface ReadEvents {
  /** Oldest first. */
  events: VaultEvent[];
  /** The network's time, in unix seconds. */
  now: number;
  /** Every event since this moment was looked at. */
  searchedFrom: number;
}

export async function readVaultEvents(options: NetworkOptions = {}): Promise<ReadEvents> {
  const network = new SorobanNetwork(options);
  const { oldest, latest } = await network.eventRange();
  const replies = await Promise.all(ledgerChunks(oldest, latest).map(([start, end]) => network.contractEvents(network.deployment.vault, start, end)));
  return {
    events: mergeEvents([], replies.flatMap(({ events }) => events.flatMap((event) => decodeVaultEvent(event) ?? []))),
    now: Math.max(0, ...replies.map(({ latestTime }) => latestTime)),
    searchedFrom: Math.max(0, ...replies.map(({ oldestTime }) => oldestTime)) + MARGIN_SECONDS,
  };
}
