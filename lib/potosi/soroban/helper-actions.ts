/** What a helper did for the users who named it, by the vault's events. The public RPC keeps them about a week. */
import { scValToNative, type rpc } from "@stellar/stellar-sdk";
import type { KeeperAction } from "../keeper";
import { ledgerChunks } from "./events";
import { SorobanNetwork, type NetworkOptions } from "./network";

export interface HelperAction extends KeeperAction {
  /** Unique, and larger for a later event. */
  id: string;
  /** Whose loan it is. */
  user: string;
  helper: string;
  /** After it: the bonds locked for a top-up, the PTSI owed for a repayment. */
  left: bigint;
  /** Unix seconds of the ledger that applied it. */
  time: number;
  hash: string;
}

/** The event of each action, and the field that says what it left. */
const EVENTS: Record<string, { kind: KeeperAction["kind"]; left: string }> = {
  agent_topped_up: { kind: "topup", left: "collateral" },
  agent_repaid: { kind: "repay", left: "debt" },
};

type EventReply = Pick<rpc.Api.EventResponse, "id" | "topic" | "value" | "ledgerClosedAt" | "txHash">;

/** null for an event that is no action of a helper. */
export function decodeHelperAction({ id, topic, value, ledgerClosedAt, txHash }: EventReply): HelperAction | null {
  const [name, user, helper] = topic.map((item) => scValToNative(item) as unknown);
  if (typeof name !== "string" || !Object.hasOwn(EVENTS, name)) return null;
  const { kind, left: field } = EVENTS[name];
  const data = scValToNative(value) as Record<string, unknown> | null;
  const [amount, left] = [data?.amount, data?.[field]];
  if (typeof user !== "string" || typeof helper !== "string" || typeof amount !== "bigint" || typeof left !== "bigint") return null;
  return { id, kind, user, helper, amount, left, time: Math.floor(Date.parse(ledgerClosedAt) / 1000), hash: txHash };
}

/** The actions of `helper` that the network still has, oldest first; with `user`, only those for that account. */
export async function readHelperActions(helper: string, { user, ...options }: NetworkOptions & { user?: string } = {}): Promise<HelperAction[]> {
  const network = new SorobanNetwork(options);
  const { oldest, latest } = await network.eventRange();
  const replies = await Promise.all(ledgerChunks(oldest, latest).map(([start, end]) => network.contractEvents(network.deployment.vault, start, end, helper)));
  return replies
    .flatMap(({ events }) => events.flatMap((event) => decodeHelperAction(event) ?? []))
    .filter((action) => action.helper === helper && (user === undefined || action.user === user))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}
