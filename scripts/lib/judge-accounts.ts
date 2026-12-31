/**
 * The checks of `pnpm judge` on the recorded accounts. The counting here is
 * written apart from lib/potosi/accounts.ts, which the page uses, so that one
 * can be held against the other.
 */
import { scValToNative, StrKey, xdr } from "@stellar/stellar-sdk";
import { decisionProblems } from "./account-owners.ts";
import type { AccountsRecord, Counts, Tester, VaultEvent } from "../../lib/potosi/accounts.ts";

const DAY = 86_400;

const isAccount = (address: string) => StrKey.isValidEd25519PublicKey(address) || StrKey.isValidContract(address);

export function recount(events: readonly VaultEvent[], ours: ReadonlySet<string>, testers: readonly Tester[], now: number): Counts {
  const named = new Set(testers.map(({ account }) => account));
  const accounts: Record<string, true> = {};
  const sets = { setAside: [new Set<string>(), new Set<string>()], gotDollars: [new Set<string>(), new Set<string>()] };
  const gaveBack = { day: 0, total: 0 };
  for (const { name, account, debt, time } of events) {
    accounts[account] = true;
    if (ours.has(account)) continue;
    const recent = now - time < DAY;
    const into = name === "deposited" || name === "agent_topped_up" ? sets.setAside : name === "minted" || name === "paid" ? sets.gotDollars : null;
    if (into !== null) {
      into[1].add(account);
      if (recent) into[0].add(account);
    } else if ((name === "repaid" || name === "agent_repaid") && debt === "0") {
      gaveBack.total += 1;
      if (recent) gaveBack.day += 1;
    }
  }
  const all = Object.keys(accounts);
  const mine = all.filter((account) => ours.has(account)).length;
  const theirs = all.filter((account) => !ours.has(account) && named.has(account)).length;
  const size = ([day, total]: Set<string>[]) => ({ day: day.size, total: total.size });
  return {
    accounts: all.length,
    ours: mine,
    cannotTell: all.length - mine - theirs,
    notOurs: theirs,
    setAside: size(sets.setAside),
    gotDollars: size(sets.gotDollars),
    gaveBack,
  };
}

/** What differs between two counts, in words. */
export function differences(found: Counts, expected: Counts): string[] {
  const flat = (counts: Counts) =>
    Object.entries(counts).flatMap(([name, value]) => (typeof value === "number" ? [[name, value]] : [[`${name} in 24 h`, value.day], [`${name} in total`, value.total]])) as [string, number][];
  const wanted = new Map(flat(expected));
  return flat(found).flatMap(([name, value]) => (wanted.get(name) === value ? [] : [`${name} is ${value}, and counted again ${wanted.get(name)}`]));
}

export function recordProblems(record: AccountsRecord, vault: string, ours: ReadonlyArray<{ address: string; what: string }>, testers: readonly Tester[]): string[] {
  const problems: string[] = [];
  if (record.network !== "testnet" || record.vault !== vault) problems.push("the record is not of the vault of deployments/testnet.json: run pnpm record:accounts");
  // An entry with an empty address holds the place of one that is not made yet.
  const entries = ours.filter(({ address }) => address !== "");
  const listed = new Set(entries.map(({ address }) => address));
  if (listed.size !== entries.length) problems.push("our list has an address twice");
  problems.push(...entries.filter(({ address, what }) => !isAccount(address) || !what).map(({ address }) => `our list: ${address} is not an address with a reason`));
  problems.push(...decisionProblems(record.decided, record.events, listed));
  const mine = new Set([...listed, ...record.decided.map(({ account }) => account)]);
  problems.push(...testers.filter(({ account }) => mine.has(account)).map(({ name, account }) => `${name}'s account ${listed.has(account) ? "is on our list" : "is tied to us by a transaction"}`));

  let last = "";
  for (const { id, name, account, debt, time, hash } of record.events) {
    const repayment = name === "repaid" || name === "agent_repaid";
    const sound = id > last && isAccount(account) && /^[0-9a-f]{64}$/.test(hash) && (repayment ? /^\d+$/.test(debt ?? "") : debt === null);
    if (!sound) problems.push(`event ${id} is malformed, repeated or out of order`);
    if (!(time >= record.deployed.time && time <= record.recordedAt)) problems.push(`event ${id} is from before the deployment or after the reading`);
    last = id;
  }

  const { totals } = record;
  if (totals.ours + totals.cannotTell + totals.notOurs !== totals.accounts) problems.push("ours, cannot tell and not ours do not add up to the accounts");
  return [...problems, ...differences(totals, recount(record.events, mine, testers, record.recordedAt))];
}

const LOAN_STEPS: Array<(event: VaultEvent) => boolean> = [
  ({ name }) => name === "deposited",
  ({ name }) => name === "minted" || name === "paid",
  ({ name, debt }) => name === "repaid" && debt === "0",
  ({ name }) => name === "withdrawn",
];

/** The first events of one account, oldest first, that make a loan: bonds in, dollars out, nothing owed again and bonds out. It ends before the first step that is missing. */
export function loanOf(events: readonly VaultEvent[]): VaultEvent[] {
  const done: VaultEvent[] = [];
  for (const event of events) if (done.length < LOAN_STEPS.length && LOAN_STEPS[done.length](event)) done.push(event);
  return done;
}

/** Whether they hold all four. */
export const madeACompleteLoan = (events: readonly VaultEvent[]): boolean => loanOf(events).length === LOAN_STEPS.length;

/** An event of `getEvents` as the RPC sends it, read by this file alone. null when it names no account. */
export function eventOfReply(reply: { id: string; topic: string[]; value: string; ledgerClosedAt: string; txHash: string }, names: readonly string[]): VaultEvent | null {
  const native = (text: string) => scValToNative(xdr.ScVal.fromXdr(text, "base64")) as unknown;
  const [name, account] = reply.topic.slice(0, 2).map(native);
  if (typeof name !== "string" || !names.includes(name) || typeof account !== "string") return null;
  const data = (native(reply.value) ?? {}) as { debt?: bigint };
  const repayment = name === "repaid" || name === "agent_repaid";
  return { id: reply.id, name, account, debt: repayment ? String(data.debt) : null, time: Date.parse(reply.ledgerClosedAt) / 1000, hash: reply.txHash };
}
