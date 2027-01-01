/**
 * One round of the hosted helper, without a network: which users it looks
 * after, one check for each, and what is written about it. The rule is `decide`
 * of lib/potosi/keeper.ts and the check is that of `pnpm keeper`.
 */
import type { VaultEvent } from "../../lib/potosi/accounts.ts";
import { recordedHelper } from "../../lib/potosi/soroban/deployment.ts";
import { logLine, shortError, type CheckRecord } from "./keeper.ts";

/** The name that the workflow gives the key in the `stellar` CLI of its runner. */
export const HELPER_IDENTITY = "potosi-hosted-helper";

/**
 * `helper.address` of a deployment record, or null while the record has none.
 * The app takes a wrong one for none; here it is an error, so that a mistake in
 * the file does not pass for a helper that is not set up yet.
 */
export function helperAddress(record: { accounts: Record<string, string>; helper?: { address?: unknown } }): string | null {
  if (record.helper === undefined) return null;
  const address = recordedHelper(record);
  if (address === null || !address.startsWith("G")) throw new Error("deployments/testnet.json: helper.address is not the address of an account (G...)");
  if (Object.values(record.accounts).includes(address)) throw new Error("deployments/testnet.json: helper.address has another job already, and needs a key of its own");
  return address;
}

/** No check starts later than this into a round, so that what was done is written before the job's own limit. */
export const ROUND_LIMIT_MS = 8 * 60_000;

/** What `agent_of` says, as far as the choice of users needs it. */
export interface Grant {
  agent: string;
  limits: { expiresAt: number };
}

export type Standing = "served" | "nobody" | "another" | "expired";

/** `now` and `expiresAt` in unix seconds. `expiresAt` is the last second in which the vault lets the helper act. */
export function standingOf(grant: Grant | null, helper: string, now: number): Standing {
  if (grant === null) return "nobody";
  if (grant.agent !== helper) return "another";
  return now > grant.limits.expiresAt ? "expired" : "served";
}

/** Every account the vault's events name, the first to use it first. */
export const accountsOf = (events: readonly Pick<VaultEvent, "account">[]): string[] => [...new Set(events.map(({ account }) => account))];

export interface RoundPorts {
  agentOf: (user: string) => Promise<Grant | null>;
  /** One check: it reads, decides and sends one transaction at most. */
  check: (user: string) => CheckRecord;
  /** Milliseconds. */
  clock: () => number;
  /** Takes the line of each check as soon as it is made. */
  log: (line: string) => void;
}

/** What a round starts from. */
export interface RoundInput {
  helper: string;
  vault: string;
  /** The accounts that used the vault. */
  accounts: readonly string[];
  /** The network's time, in unix seconds. */
  now: number;
  /** Whether some events were never read, so that a user could be missing. */
  gap: boolean;
}

export interface Round {
  network: "testnet";
  vault: string;
  helper: string;
  /** ISO 8601. */
  startedAt: string;
  finishedAt: string;
  gap: boolean;
  /** How many accounts used the vault, and how each stands. `unread` ones did not answer. */
  accounts: Record<Standing | "total" | "unread", number>;
  checks: CheckRecord[];
}

function failedCheck(user: string, helper: string, time: number, error: string): CheckRecord {
  const decision = { action: null, reason: "The check failed, so the helper does nothing." };
  return { time: new Date(time).toISOString(), user, helper, input: null, decision, hash: null, error };
}

const said = (error: unknown) => shortError(error instanceof Error ? error.message : String(error));

/** How many accounts are asked about at once. All of them at once is more than a public testnet node answers in time. */
const GROUP = 8;

/** Asks about each account, a few at a time, and once more about those that gave no answer. */
async function readInGroups<T>(accounts: readonly string[], read: (user: string) => Promise<T>): Promise<PromiseSettledResult<T>[]> {
  const results: PromiseSettledResult<T>[] = new Array(accounts.length);
  const pass = async (indexes: number[]) => {
    for (let start = 0; start < indexes.length; start += GROUP) {
      const group = indexes.slice(start, start + GROUP);
      const settled = await Promise.allSettled(group.map((index) => read(accounts[index])));
      for (const [place, index] of group.entries()) results[index] = settled[place];
    }
  };
  await pass(accounts.map((_, index) => index));
  await pass(accounts.flatMap((_, index) => (results[index].status === "rejected" ? [index] : [])));
  return results;
}

/** Looks after every user who named the helper. What goes wrong with one is written down and the next one follows. */
export async function runRound(ports: RoundPorts, { helper, vault, accounts, now, gap }: RoundInput): Promise<Round> {
  const started = ports.clock();
  const counts: Round["accounts"] = { total: accounts.length, served: 0, nobody: 0, another: 0, expired: 0, unread: 0 };
  const checks: CheckRecord[] = [];
  const keep = (record: CheckRecord) => {
    checks.push(record);
    ports.log(logLine(record));
  };

  const grants = await readInGroups(accounts, (user) => ports.agentOf(user));
  const served: string[] = [];
  for (const [index, user] of accounts.entries()) {
    const grant = grants[index];
    if (grant.status === "rejected") {
      counts.unread += 1;
      keep(failedCheck(user, helper, ports.clock(), `whom the user named could not be read: ${said(grant.reason)}`));
      continue;
    }
    const standing = standingOf(grant.value, helper, now);
    counts[standing] += 1;
    if (standing === "served") served.push(user);
  }

  for (const user of served) {
    const time = ports.clock();
    if (time - started > ROUND_LIMIT_MS) {
      keep(failedCheck(user, helper, time, "not checked: the round ran out of time"));
      continue;
    }
    try {
      keep(ports.check(user));
    } catch (error) {
      keep(failedCheck(user, helper, time, said(error)));
    }
  }

  const iso = (time: number) => new Date(time).toISOString();
  return { network: "testnet", vault, helper, startedAt: iso(started), finishedAt: iso(ports.clock()), gap, accounts: counts, checks };
}

export const failures = ({ checks }: Pick<Round, "checks">): CheckRecord[] => checks.filter(({ error }) => error !== null);

/** The round as a file: each check as in its line of the log. */
export function roundFile(round: Round): string {
  const checks = round.checks.map((record) => JSON.parse(logLine(record)) as unknown);
  return `${JSON.stringify({ ...round, checks }, null, 2)}\n`;
}

const TITLE = "## The hosted helper";
const cell = (text: string) => text.replaceAll("|", "\\|").replaceAll(/\s+/g, " ");
const EXPLORER = "https://stellar.expert/explorer/testnet/tx";

/** What the page of the run shows. */
export function summaryOf(round: Round): string {
  const { accounts, checks, helper, startedAt, finishedAt } = round;
  const lines = [
    TITLE,
    "",
    `Checked from ${startedAt} to ${finishedAt} (UTC), as \`${helper}\` on Stellar testnet.`,
    "",
    `${accounts.total} accounts used the vault. ${accounts.served} named this helper and its time has not ended; ${accounts.expired} named it and its time has ended; ${accounts.another} named another; ${accounts.nobody} named none${accounts.unread > 0 ? `; ${accounts.unread} could not be read` : ""}.`,
  ];
  if (round.gap) {
    lines.push("", "**Some accounts may be missing.** Testnet no longer has the events between the recorded accounts and today: run `pnpm record:accounts` and commit its record.");
  }
  if (checks.length === 0) return `${[...lines, "", "There was nobody to look after, so nothing was sent."].join("\n")}\n`;
  lines.push("", "| User | Decision | Why | Transaction |", "|---|---|---|---|");
  for (const record of checks) {
    const { decision, amount } = JSON.parse(logLine(record)) as { decision: string; amount: string | null };
    const why = record.error === null ? record.decision.reason : `**Failed:** ${record.error}`;
    const sent = record.hash === null ? "none" : `[\`${record.hash.slice(0, 8)}…\`](${EXPLORER}/${record.hash})${record.error === null ? "" : " (may not have been applied)"}`;
    lines.push(`| \`${record.user}\` | ${amount === null ? decision : `${decision} ${amount}`} | ${cell(why)} | ${sent} |`);
  }
  return `${lines.join("\n")}\n`;
}

/** For a round that ended before its first check. */
export const failureSummary = (reason: string, at: string): string => `${TITLE}\n\n**The round of ${at} (UTC) failed before any check, and nothing was sent:** ${cell(reason)}\n`;
