/** Reads what testnet still has of the vault into docs/evidence/accounts.json. Used by `pnpm record:accounts` and `pnpm testers:add`. It only reads the network. */
import { readFileSync, writeFileSync } from "node:fs";
import { countAccounts, mergeEvents, oursOf, type AccountsRecord, type Decision, type VaultEvent } from "../../lib/potosi/accounts.ts";
import { readVaultEvents } from "../../lib/potosi/soroban/account-events.ts";
import { TESTNET_DEPLOYMENT } from "../../lib/potosi/soroban/deployment.ts";
import { shownBy } from "./account-owners.ts";
import { creationOf, horizonTransaction } from "./judge-net.ts";

export const ACCOUNTS_FILE = "docs/evidence/accounts.json";
const at = (path: string) => new URL(`../../${path}`, import.meta.url);
export const json = <T>(path: string) => JSON.parse(readFileSync(at(path), "utf8")) as T;
export const save = (path: string, text: string) => writeFileSync(at(path), text);

/** The record kept of the vault that is deployed now, or null. */
export function recordOfThisVault(): AccountsRecord | null {
  try {
    const record = json<AccountsRecord>(ACCOUNTS_FILE);
    return record.vault === TESTNET_DEPLOYMENT.vault ? record : null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function deploymentOf(hash: string | undefined): Promise<AccountsRecord["deployed"]> {
  if (hash === undefined) throw new Error("there is no record of this vault: pass --deploy <hash of the transaction that deployed it>");
  const found = (await horizonTransaction(hash)) as { successful: boolean; ledger: number; created_at: string } | null;
  if (!found?.successful) throw new Error(`testnet has no successful transaction ${hash}`);
  return { ledger: found.ledger, time: Math.floor(Date.parse(found.created_at) / 1000), hash };
}

/** What ties an account to us, or null. */
async function tie(account: string, events: VaultEvent[], listed: ReadonlySet<string>): Promise<Decision | null> {
  for (const event of events.filter((candidate) => candidate.account === account)) {
    const transaction = await horizonTransaction(event.hash);
    if (transaction === null) throw new Error(`Horizon does not have ${event.hash}`);
    const found = shownBy(event, transaction, listed);
    if (found !== null) return found;
  }
  // A contract has no account of its own on Horizon.
  const made = account.startsWith("G") ? await creationOf(account) : null;
  return made !== null && listed.has(made.creator) ? { account, by: "created", who: made.creator, hash: made.hash } : null;
}

export interface Extension {
  /** The accounts of the named testers. */
  named: ReadonlySet<string>;
  /** The transaction that deployed the vault, for one without a record. */
  deploy?: string;
  /** Ask whose they are only of this account and of those with new events. Without it, of all. */
  only?: string;
}

/** The kept record with what testnet has now, counted again. Writes nothing. */
export async function extendRecord({ named, deploy, only }: Extension): Promise<{ record: AccountsRecord; added: number }> {
  const kept = recordOfThisVault();
  const deployed = kept?.deployed ?? (await deploymentOf(deploy));
  const { events: read, now, searchedFrom } = await readVaultEvents();
  const events = mergeEvents(kept?.events ?? [], read);
  const gaps = [...(kept?.gaps ?? [])];
  const covered = kept?.recordedAt ?? deployed.time;
  if (searchedFrom > covered) gaps.push({ from: covered, to: searchedFrom });

  const list = json<Array<{ address: string }>>("docs/evidence/our-accounts.json");
  const listed = new Set(list.map(({ address }) => address));
  const decided = (kept?.decided ?? []).filter(({ account }) => !listed.has(account));
  const settled = oursOf(list, decided);
  const known = new Set(kept?.events.map(({ id }) => id));
  const asked = only === undefined ? events : events.filter(({ id, account }) => account === only || !known.has(id));
  for (const account of new Set(asked.map((event) => event.account))) {
    const found = settled.has(account) ? null : await tie(account, events, listed);
    if (found !== null) decided.push(found);
  }
  const totals = countAccounts(events, oursOf(list, decided), named, now);
  return { record: { network: "testnet", vault: TESTNET_DEPLOYMENT.vault, deployed, recordedAt: now, gaps, decided, totals, events }, added: events.length - (kept?.events.length ?? 0) };
}

/** One event to a line, so that a later run adds lines and changes few. */
export function saveRecord(record: AccountsRecord): void {
  const lines = record.events.map((event) => `    ${JSON.stringify(event)}`).join(",\n");
  save(ACCOUNTS_FILE, `${JSON.stringify({ ...record, events: [] }, null, 2).replace('"events": []', `"events": [\n${lines}\n  ]`)}\n`);
}
