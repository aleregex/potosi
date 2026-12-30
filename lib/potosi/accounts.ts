/**
 * How many accounts used the vault, and whose they are. Pure: no network.
 *
 * The network names an account and never its owner. An account is ours when it
 * is on the project's list or a transaction ties it to us, confirmed not ours
 * when a person who is named said it is theirs, and otherwise nobody can tell:
 * most of our own test runs and a visitor's account look the same.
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

/**
 * Why an account that is not on the list is ours all the same:
 *
 * - `sent`: an address on the list sent, or paid for, a transaction that only
 *   the account itself could allow. Not used for passkey accounts: the public
 *   site pays for those of its visitors too.
 * - `created`: an address on the list created it.
 * - `local`: its passkey signed on a copy of the site on the signer's own
 *   computer, and until `PRIVATE_UNTIL` only the project had the code.
 */
export interface Decision {
  account: string;
  by: "sent" | "created" | "local";
  /** The address on the list, or the address of the site that the passkey signed for. */
  who: string;
  /** The transaction that shows it. */
  hash: string;
}

/** The repository was still private then, 2026-12-27 18:00 UTC, so nobody else could run the site on their own computer. */
export const PRIVATE_UNTIL = 1_798_394_400;

/** The addresses on the list and those that a transaction ties to us. */
export const oursOf = (listed: ReadonlyArray<{ address: string }>, decided: readonly Decision[]): Set<string> =>
  new Set([...listed.map(({ address }) => address), ...decided.map(({ account }) => account)]);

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
  /** The three below leave out our accounts. */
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
  /** Accounts that are ours without being on the list. */
  decided: Decision[];
  totals: Counts;
  events: VaultEvent[];
}

/** The three transactions of a tester's loan. */
export const TESTER_STEPS = ["setAside", "gotDollars", "gaveBack"] as const;

export interface Tester {
  /** The name they gave, or their GitHub user name when they agreed in an issue. */
  name: string;
  /** Their own words, when they gave some. */
  said?: string;
  /** YYYY-MM-DD: of the issue, or the day they were added. */
  date: string;
  account: string;
  agreedToBeNamed: true;
  /** The address of the issue, or the place as the owner stated it. */
  agreedIn?: string;
  /** To the author, as stated. */
  relation?: string;
  /** Their hashes. */
  transactions?: Record<(typeof TESTER_STEPS)[number], string>;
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

const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";

/**
 * The entries of docs/evidence/testers.json. Throws at the first one that may
 * not be published. `pnpm judge` asks for more (scripts/lib/testers.ts).
 */
export function parseTesters(data: unknown): Tester[] {
  if (!Array.isArray(data)) throw new Error("The testers file is not a list.");
  return data.map((entry: Partial<Tester> | null, index) => {
    const at = `Tester ${index + 1}`;
    if (entry?.agreedToBeNamed !== true) throw new Error(`${at} has not agreed to be named.`);
    const { name, said, date, account, agreedIn, relation, transactions } = entry;
    if (!isText(name)) throw new Error(`${at} lacks a name.`);
    for (const [what, text] of Object.entries({ said, agreedIn, relation })) if (text !== undefined && !isText(text)) throw new Error(`${at} has an empty "${what}".`);
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`${at} lacks a date as YYYY-MM-DD.`);
    if (typeof account !== "string" || !NETWORK_ACCOUNT.test(account)) throw new Error(`${at} lacks the account they used.`);
    if (transactions !== undefined && !TESTER_STEPS.every((step) => /^[0-9a-f]{64}$/.test(transactions?.[step] ?? ""))) throw new Error(`${at} lacks the hash of a transaction.`);
    return {
      name,
      ...(said === undefined ? {} : { said }),
      date,
      account,
      agreedToBeNamed: true,
      ...(agreedIn === undefined ? {} : { agreedIn }),
      ...(relation === undefined ? {} : { relation }),
      ...(transactions === undefined ? {} : { transactions }),
    };
  });
}
