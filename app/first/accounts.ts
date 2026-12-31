/** What the accounts page states, put together on the server so that it is in the HTML itself. */
import { cacheLife } from "next/cache";
import oursFile from "@/docs/evidence/our-accounts.json";
import record from "@/docs/evidence/accounts.json";
import testersFile from "@/docs/evidence/testers.json";
import { countAccounts, mergeEvents, oursOf, parseTesters, type AccountsRecord, type Counts, type Tester } from "@/lib/potosi/accounts";
import { resolveMode } from "@/lib/potosi/config";
import { TESTNET_DEPLOYMENT } from "@/lib/potosi/soroban/deployment";
import { readVaultEvents } from "@/lib/potosi/soroban/account-events";
import { notTooOld, readingLife } from "./reading";

const PATIENCE_MS = 20_000;

export interface ShownAccounts {
  counts: Counts;
  testers: Tester[];
  /** How many addresses are on our list. */
  listed: number;
  /** How many accounts are ours by a transaction and not by the list. */
  shown: number;
  /** Why the figures are the recorded ones. null when the network was read. */
  recorded: "simulated" | "unread" | null;
  /** When it was read or recorded, in unix seconds. */
  time: number;
  /** When the vault was deployed. */
  since: number;
  /** Whether some events were never seen, so that the figures can be too low. */
  gap: boolean;
}

export interface Sources {
  record: AccountsRecord;
  ours: ReadonlyArray<{ address: string }>;
  testers: unknown;
  vault: string;
}

const SOURCES: Sources = { record: record as AccountsRecord, ours: oursFile, testers: testersFile, vault: TESTNET_DEPLOYMENT.vault };

/** The figures from the record and, on testnet, from what the network still keeps. */
export async function accountsToShow(read = readVaultEvents, sources = SOURCES): Promise<ShownAccounts> {
  const { record: kept, vault } = sources;
  if (kept.vault !== vault) throw new Error("The recorded accounts are of another vault: run pnpm record:accounts.");
  const ours = oursOf(sources.ours, kept.decided);
  const testers = parseTesters(sources.testers);
  const named = new Set(testers.map(({ account }) => account));
  const base = { testers, listed: sources.ours.filter(({ address }) => address !== "").length, shown: kept.decided.length, since: kept.deployed.time };
  const recorded = (why: "simulated" | "unread"): ShownAccounts => ({
    ...base,
    counts: countAccounts(kept.events, ours, named, kept.recordedAt),
    recorded: why,
    time: kept.recordedAt,
    gap: kept.gaps.length > 0,
  });

  if (resolveMode() !== "testnet") return recorded("simulated");
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("too long")), PATIENCE_MS);
  });
  try {
    const { events, now, searchedFrom } = await Promise.race([read({ timeoutMs: 8_000 }), tooLong]);
    return {
      ...base,
      counts: countAccounts(mergeEvents(kept.events, events), ours, named, now),
      recorded: null,
      time: now,
      gap: kept.gaps.length > 0 || searchedFrom > kept.recordedAt,
    };
  } catch {
    return recorded("unread");
  } finally {
    clearTimeout(timer);
  }
}

/** Shared by the visitors: in the cache of the host, which every server instance reads. */
async function keptAccounts(): Promise<ShownAccounts> {
  "use cache: remote";
  const shown = await accountsToShow();
  cacheLife(readingLife(shown.recorded));
  return shown;
}

/**
 * The same, read at most every two minutes however many visitors there are, and never older than ten.
 * For a page that is made when it is asked for: one made ahead would keep what it read.
 */
export async function cachedAccounts(): Promise<ShownAccounts> {
  return notTooOld(await keptAccounts(), () => accountsToShow());
}
