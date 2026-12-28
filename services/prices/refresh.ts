/**
 * One refresh of the testnet prices, and when one may run.
 *
 * The real guard is the chain. A refresh starts only if a reading there is over
 * an hour old, and each transaction is sent only if a read made just before
 * still says it is needed. It takes the place in the account's sequence that
 * the same read gave, and the network accepts one transaction per place. So
 * servers that know nothing of each other send one refresh between them.
 *
 * The limits below are counted in memory, by each server for itself.
 */
import { REFRESH_AFTER_SECS } from "../../lib/potosi/price-refresh.ts";
import { mirrorRound, type Follow, type Reading, type RoundPorts, type Source } from "../../scripts/lib/report-nav.ts";
import type { ChainState, PriceCall, PriceChain, Role } from "./chain.ts";

/** Least time between two refreshes. A reading younger than this is never written again. */
export const RENEW_AFTER_SECS = 30 * 60;
/** Refreshes one server starts in a day (UTC), the failed ones included. */
export const DAILY_REFRESHES = 48;
/** After a failure, before the next try. */
export const RETRY_AFTER_SECS = 20;
/** After an answer other than new prices, how long the same is answered without asking the chain. */
const QUIET_SECS = 5;
/** How long a refresh goes on looking for a way through. The route is cut at 60 seconds. */
const GIVE_UP_AFTER_SECS = 50;
/** How long mainnet may take to answer. */
const MAINNET_SECS = 10;
const DAY_MS = 86_400_000;

export type Outcome =
  /** Nothing was needed. */
  | "fresh"
  /** The readings are new: written here or, at the same time, by another server. */
  | "updated"
  /** They are old and this server may not start a refresh now. */
  | "limited"
  | "failed";

export interface RefresherOptions {
  chain: PriceChain;
  sources: Source[];
  /** What the sources are set around: followOf the deployment record. */
  follow: Follow;
  readMainnet: () => Promise<{ value: bigint; timestamp: number }>;
  log: (line: string) => void;
  /** Milliseconds, as Date.now. */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Returns the one thing a caller can do: ask for prices that are not old. */
export function priceRefresher({ chain, sources, follow, readMainnet, log, now = Date.now, sleep = pause }: RefresherOptions): () => Promise<Outcome> {
  let running: Promise<Outcome> | null = null;
  /** Until then the readings cannot be old, so nothing is read. */
  let freshUntil = 0;
  let quietUntil = 0;
  let refreshedAt = -Infinity;
  let failedAt = -Infinity;
  let day = 0;
  let today = 0;

  const age = (state: ChainState, { contractId }: Source) => state.now - (state.readings.get(contractId) ?? 0);
  const oldest = (state: ChainState) => Math.max(...sources.map((source) => age(state, source)));

  function isFresh(state: ChainState): boolean {
    const left = REFRESH_AFTER_SECS - oldest(state);
    if (left < 0) return false;
    freshUntil = now() + left * 1000;
    return true;
  }

  /** Whether the limits let a refresh start now. Counts it if so. */
  function admitted(): boolean {
    const at = now();
    if (at - refreshedAt < RENEW_AFTER_SECS * 1000 || at - failedAt < RETRY_AFTER_SECS * 1000) return false;
    const current = Math.floor(at / DAY_MS);
    if (current !== day) {
      day = current;
      today = 0;
    }
    if (today >= DAILY_REFRESHES) return false;
    today += 1;
    return true;
  }

  async function refresh(): Promise<void> {
    const deadline = now() + GIVE_UP_AFTER_SECS * 1000;

    /** Sends `call` unless a read says that it is no longer needed. Returns its hash, or null when it was not. */
    async function settle(role: Role, call: PriceCall, needed: (state: ChainState) => boolean): Promise<string | null> {
      while (now() < deadline) {
        const state = await chain.read();
        if (!needed(state)) return null;
        const sent = await chain.send(role, state.sequences[role], call);
        if (sent.kind === "applied") return sent.hash;
        if (sent.kind === "refused") throw new Error(`${call.method} on ${call.contractId} was refused: ${sent.reason}`);
        await sleep(2_000);
      }
      throw new Error(`${call.method} on ${call.contractId} did not get through in time`);
    }

    let state = await chain.read();
    const ports: RoundPorts = {
      lastReport: async () => (state = await chain.read()).last,
      reportRules: async () => state.rules,
      ledgerTime: async () => BigInt(state.now),
      readMainnet: async (): Promise<Reading> => {
        const late = sleep(MAINNET_SECS * 1000).then(() => ({ error: "no answer in time" }));
        return Promise.race([readMainnet(), late]).catch((error: unknown) => ({ error: error instanceof Error ? error.message : "unknown error" }));
      },
      report: async ({ nav, timestamp }) => {
        const call: PriceCall = { contractId: chain.priceContract, method: "report_nav", value: nav, timestamp };
        try {
          return await settle("reporter", call, ({ last }) => last.timestamp < timestamp);
        } catch (error) {
          // The sources are still refreshed.
          log(message(error));
          return null;
        }
      },
      publish: async (source, price, timestamp) => {
        const call: PriceCall = { contractId: source.contractId, method: "set_price", value: price, timestamp };
        const hash = await settle("sources", call, (seen) => age(seen, source) > RENEW_AFTER_SECS);
        log(`set_price (${source.standsFor} stand-in) ${hash === null ? "already done by another refresh" : `${price} tx ${hash}`}`);
      },
      log,
    };
    const problem = await mirrorRound(ports, sources, follow);
    if (problem) log(problem);
    // The node that answers may be a ledger or two behind.
    for (let tries = 0; !isFresh(await chain.read()); tries += 1) {
      if (tries === 5) throw new Error("the readings are still old after a refresh");
      await sleep(1_000);
    }
  }

  async function answer(): Promise<Outcome> {
    if (now() < freshUntil) return "fresh";
    if (now() < quietUntil) return "limited";
    try {
      if (isFresh(await chain.read())) return "fresh";
      if (!admitted()) {
        quietUntil = now() + QUIET_SECS * 1000;
        return "limited";
      }
      await refresh();
      refreshedAt = now();
      return "updated";
    } catch (error) {
      failedAt = now();
      quietUntil = failedAt + QUIET_SECS * 1000;
      log(`the prices were not refreshed: ${message(error)}`);
      return "failed";
    }
  }

  // Everybody who asks while one runs waits for that one.
  return () => {
    running ??= answer().finally(() => {
      running = null;
    });
    return running;
  };
}

const message = (error: unknown) => (error instanceof Error ? error.message : "unknown error");
