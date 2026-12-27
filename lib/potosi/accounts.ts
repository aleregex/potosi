/**
 * How many accounts used the vault, and whose they are. Pure: no network.
 *
 * The network names an account and never its owner. An account is ours when it
 * is on the project's list, confirmed not ours when a person who is named said
 * it is theirs, and otherwise nobody can tell: our own test runs and a
 * visitor's account look the same.
 */

/** The vault's events whose first topic after the name is the account they are about. */
export const ACCOUNT_EVENTS: readonly string[] = [
  "deposited",
  "minted",
  "paid",
  "repaid",
  "settled",
  "withdrawn",
  "sold",
  "redeemed",
  "redeemed_from",
  "position_closed",
  "over_limit_started",
  "over_limit_cleared",
  "agent_set",
  "agent_revoked",
  "agent_topped_up",
  "agent_repaid",
  "position_frozen",
  "position_unfrozen",
  "loss_booked",
  "position_released",
];

export interface VaultEvent {
  /** Unique, and larger for a later event. */
  id: string;
  name: string;
  account: string;
  /** What the account owes after it, for a repayment. null for every other event. */
  debt: string | null;
  /** Unix seconds of the ledger that applied it. */
  time: number;
  hash: string;
}

export interface Metric {
  /** In the 24 hours before the reading. */
  day: number;
  total: number;
}

export interface Counts {
  accounts: number;
  ours: number;
  cannotTell: number;
  notOurs: number;
  /** The three below leave out the accounts on our list. */
  setAside: Metric;
  gotDollars: Metric;
  gaveBack: Metric;
}

/** The record `pnpm record:accounts` keeps in docs/evidence. */
export interface AccountsRecord {
  network: "testnet";
  vault: string;
  deployed: { ledger: number; time: number; hash: string };
  /** The network's time of the last reading, in unix seconds. */
  recordedAt: number;
  /** Stretches whose events the network had forgotten before they were read. */
  gaps: Array<{ from: number; to: number }>;
  totals: Counts;
  events: VaultEvent[];
}

export interface Tester {
  name: string;
  /** Their own words. */
  said: string;
  /** YYYY-MM-DD. */
  date: string;
  account: string;
  agreedToBeNamed: true;
}

/** A classic account or a contract account, as the network writes them. */
export const NETWORK_ACCOUNT = /^[GC][A-Z2-7]{55}$/;

const DAY = 86_400;

export function whose(account: string, ours: ReadonlySet<string>, named: ReadonlySet<string>): "ours" | "cannotTell" | "notOurs" {
  if (ours.has(account)) return "ours";
  return named.has(account) ? "notOurs" : "cannotTell";
}

/** Both, each event once, oldest first. */
export function mergeEvents(kept: readonly VaultEvent[], read: readonly VaultEvent[]): VaultEvent[] {
  const byId = new Map([...kept, ...read].map((event) => [event.id, event]));
  return [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}

export function countAccounts(events: readonly VaultEvent[], ours: ReadonlySet<string>, named: ReadonlySet<string>, now: number): Counts {
  const all = new Set(events.map(({ account }) => account));
  const counts = { ours: 0, cannotTell: 0, notOurs: 0 };
  for (const account of all) counts[whose(account, ours, named)] += 1;

  const others = events.filter(({ account }) => !ours.has(account));
  const measure = (names: string[], count: (found: VaultEvent[]) => number, wanted: (event: VaultEvent) => boolean = () => true): Metric => {
    const found = others.filter((event) => names.includes(event.name) && wanted(event));
    return { day: count(found.filter(({ time }) => time > now - DAY)), total: count(found) };
  };
  const accounts = (found: VaultEvent[]) => new Set(found.map(({ account }) => account)).size;

  return {
    accounts: all.size,
    ...counts,
    setAside: measure(["deposited", "agent_topped_up"], accounts),
    gotDollars: measure(["minted", "paid"], accounts),
    // Loans, not accounts: one account can give back several.
    gaveBack: measure(["repaid", "agent_repaid"], (found) => found.length, ({ debt }) => debt === "0"),
  };
}

/** The entries of docs/evidence/testers.json. Throws at the first one that may not be published. */
export function parseTesters(data: unknown): Tester[] {
  if (!Array.isArray(data)) throw new Error("The testers file is not a list.");
  return data.map((entry: Partial<Tester> | null, index) => {
    const at = `Tester ${index + 1}`;
    if (entry?.agreedToBeNamed !== true) throw new Error(`${at} has not agreed to be named.`);
    const { name, said, date, account } = entry;
    if (![name, said].every((text) => typeof text === "string" && text.trim() !== "")) throw new Error(`${at} lacks a name or their words.`);
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`${at} lacks a date as YYYY-MM-DD.`);
    if (typeof account !== "string" || !NETWORK_ACCOUNT.test(account)) throw new Error(`${at} lacks the account they used.`);
    return { name: name!, said: said!, date, account, agreedToBeNamed: true };
  });
}
