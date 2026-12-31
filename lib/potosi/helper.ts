/**
 * The helper, as both screens that have it use it: turning it on and off, one
 * run of its rule, and what the ledger says it did. Pure but for the client it
 * is handed.
 */
import type { Activity } from "./activity";
import type { Address, AgentLimits, Operation, PotosiClient, Receipt } from "./client";
import { TRIGGER_BPS, allowanceFor, decide, keeperInput, type Decision, type KeeperInput } from "./keeper";
import { maxDebt } from "./pricing";
import { BPS } from "./units";

/** The longest a screen lets a permission last. */
export const HELPER_MAX_DAYS = 90;

/** A label for a helper that exists only in the simulation: there is no key behind it. */
export function mockHelperAddress(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(2));
  return `helper-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

type Submit = (operation: Operation) => Promise<Receipt>;

export interface HelperGrant {
  user: Address;
  agent: Address;
  limits: AgentLimits;
  /** The time of the reading the limits were made from. */
  now: number;
}

/**
 * Turns the helper on with two signatures: `set_agent`, then the bond allowance
 * its top-ups come out of. `named`: the first one already went through.
 */
export async function turnHelperOn(submit: Submit, { user, agent, limits, now }: HelperGrant, onStep?: (step: "name" | "allow") => void, named = false): Promise<void> {
  if (!named) {
    onStep?.("name");
    await submit({ kind: "set_agent", user, agent, limits });
  }
  onStep?.("allow");
  await allowHelper(submit, user, limits, now);
}

/** Lets the vault take from the wallet all that the limits allow for adding bonds. */
export async function allowHelper(submit: Submit, user: Address, limits: AgentLimits, now: number): Promise<void> {
  await submit({ kind: "approve_topups", user, amount: allowanceFor(limits, now), expiresAt: limits.expiresAt });
}

/** `revoke_agent`, then an allowance of zero, so that a helper named later does not find it. `revoked` hears that the first went through. */
export async function turnHelperOff(submit: Submit, user: Address, onStep?: (step: "revoke" | "takeBack") => void): Promise<void> {
  onStep?.("revoke");
  await submit({ kind: "revoke_agent", user });
  onStep?.("takeBack");
  await submit({ kind: "approve_topups", user, amount: 0n, expiresAt: 0 });
}

export interface HelperRun {
  decision: Decision;
  /** Why it did nothing. null when it had something to do. */
  quiet: "ended" | "nothing_owed" | "calm" | "cannot" | null;
  /** When the numbers were read. */
  now: number;
  /** What was sent and applied. */
  receipt: Receipt | null;
  /** Why what it tried to send did not go through. */
  problem: unknown;
}

function quietReason(input: KeeperInput, { action }: Decision): HelperRun["quiet"] {
  if (action !== null) return null;
  if (input.now > input.expiresAt) return "ended";
  if (input.debt === 0n) return "nothing_owed";
  const limit = input.price !== null && input.ltvBps > 0 ? maxDebt(input.collateral, input.price, input.ltvBps) : 0n;
  return limit > 0n && input.debt * BPS <= limit * TRIGGER_BPS ? "calm" : "cannot";
}

/** What the rule decides now, and why when it is nothing. Only reads. null without a helper. */
export async function planHelper(client: PotosiClient, user: Address): Promise<(Pick<HelperRun, "decision" | "quiet" | "now"> & { agent: Address }) | null> {
  const [status, position, balances, price, health] = await Promise.all([client.agentOf(user), client.position(user), client.balances(user), client.price(), client.health()]);
  if (status === null) return null;
  const input = keeperInput({ status, position, balances, price, health });
  const decision = decide(input);
  return { decision, quiet: quietReason(input, decision), now: price.now, agent: status.agent };
}

/** Reads the account, applies the rule once and sends what it decides, signed by the helper's key. null without a helper. */
export async function runHelperOnce(client: PotosiClient, user: Address): Promise<HelperRun | null> {
  const plan = await planHelper(client, user);
  if (plan === null) return null;
  const { decision, quiet, now, agent } = plan;
  const run: HelperRun = { decision, quiet, now, receipt: null, problem: null };
  if (decision.action === null) return run;
  const { kind, amount } = decision.action;
  const helper = client.as(agent);
  try {
    run.receipt = await (kind === "topup" ? helper.agentTopup(agent, user, amount) : helper.agentRepay(agent, user, amount));
  } catch (error) {
    run.problem = error;
  }
  return run;
}

export interface HelperRecord {
  /** When the permission in force was given. null when that is older than the history there is. */
  since: number | null;
  /** What the helper did under it, newest first. */
  done: Activity[];
}

/** Read from the list of one account, newest first: everything after the last `agent_set`. */
export function helperRecord(items: readonly Activity[]): HelperRecord {
  const done: Activity[] = [];
  for (const item of items) {
    if (item.kind === "agent_set") return { since: item.time, done };
    if (item.kind === "agent_revoked") break;
    if (item.kind === "agent_topup" || item.kind === "agent_repay") done.push(item);
  }
  return { since: null, done };
}
