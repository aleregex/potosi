"use client";

import { useMemo, useSyncExternalStore } from "react";
import { usePotosi } from "@/app/potosi-provider";
import { PENDING_MS, PotosiError, browserStore, clearPending, isPotosiError, keepMemo, landed, memoIn, memoryStore, memosText, parseMemos, prefixed, readPending, receiptOf, saveMemo, savePending, tabStore, type Activity, type ExchangeKind, type KeyValueStore, type Mode, type Pending } from "@/lib/potosi";
import type { Visit } from "./use-statement";

export const LOOK_EVERY_MS = 2_500;
/** Nothing in the simulation takes time, so what did not happen at once never will. */
const SIMULATED_MS = 4_000;

/** How long after it was sent an operation of this visitor can still go through. */
export function usePendingLife(): number {
  const { mode, testAccount } = usePotosi();
  return mode === "mock" ? SIMULATED_MS : testAccount ? PENDING_MS.testAccount : PENDING_MS.wallet;
}

/** The one this page itself is waiting for. After a reload there is none, and what is written down is what is left of it. */
let live: number | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

const stores: Partial<Record<Mode, KeyValueStore>> = {};
/** Where the account is, so are its operations: the simulated one ends with the tab, and one address can have some on each network. */
const storeFor = (mode: Mode): KeyValueStore => (stores[mode] ??= mode === "mock" ? tabStore() : mode === "mainnet" ? prefixed("mainnet.", browserStore(memoryStore)) : browserStore(memoryStore));

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** The operation of this account that another load of the page sent, while nobody knows how it ended. */
export function usePending(account: string | null): Pending | null {
  const { mode } = usePotosi();
  const key = useSyncExternalStore(
    subscribe,
    () => {
      const pending = account === null ? null : readPending(storeFor(mode), account);
      return pending === null || pending.sentAt === live ? null : pending.sentAt;
    },
    () => null,
  );
  return useMemo(() => (key === null || account === null ? null : readPending(storeFor(mode), account)), [key, account, mode]);
}

/** What the account wrote for itself about dollars it sent, for the operation that sent them. Whoever receives them has none. */
export function useMemoOf(): (operation: Activity) => string | null {
  const { mode } = usePotosi();
  const text = useSyncExternalStore(
    subscribe,
    () => memosText(storeFor(mode)),
    () => "",
  );
  const memos = useMemo(() => parseMemos(text), [text]);
  return ({ kind, account, hash }) => ((kind === "send" || kind === "pay") && account !== null ? memoIn(memos, account, hash) : null);
}

/** Keeps what was written for an operation that was found after a reload. */
export function useKeepMemo(): (client: Visit["client"], pending: Pending) => Promise<void> {
  const { mode } = usePotosi();
  return async (client, pending) => {
    await keepMemo(storeFor(mode), client, pending);
    changed();
  };
}

export function useForget(): () => void {
  const { mode } = usePotosi();
  return () => {
    clearPending(storeFor(mode));
    changed();
  };
}

/** What is sent. A purchase and a swap say what there was before them of what they give, which the statement does not have. */
type Sent = { kind: Exclude<Pending["kind"], "buy" | "send" | ExchangeKind>; amount: bigint } | { kind: "buy" | ExchangeKind; amount: bigint; before: bigint } | { kind: "send"; amount: bigint; to: string; memo: string };

/**
 * Sends one operation of the account and returns the address of its receipt.
 * It is written down first. When its end is not known it stays written, and the
 * next try looks at whether it went through before anything is sent again. While
 * it still can, that try waits, looks once more and sends nothing: a passkey's
 * two signatures would both count, as no sequence number tells them apart.
 * When `act` sends something else first, it calls `last` as it starts with the one
 * that is written down: the time that one has to go through is counted from there.
 */
export function useSend({ client, account, statement }: Visit): (what: Sent, act: (last: () => void) => Promise<{ hash: string }>) => Promise<string> {
  const { mode, settle } = usePotosi();
  const life = usePendingLife();

  /** Whether an earlier operation went through. Fails while it is not known. */
  async function ended(earlier: Pending): Promise<boolean> {
    for (const last of [false, true]) {
      // Read before looking: one that is not there after its time will never be.
      const late = Date.now() - earlier.sentAt > life;
      if (await landed(client, earlier)) return true;
      if (late) return false;
      if (!last) await new Promise((resolve) => setTimeout(resolve, LOOK_EVERY_MS));
    }
    throw new PotosiError("Unconfirmed");
  }

  return async (what, act) => {
    const { kind, amount } = what;
    const store = storeFor(mode);
    const earlier = readPending(store, account.address);
    if (earlier !== null) {
      const done = await ended(earlier);
      clearPending(store);
      if (done) {
        await settle();
        await keepMemo(store, client, earlier).catch(() => undefined);
        return receiptOf(client, earlier);
      }
    }
    const before = "before" in what ? what.before : kind === "deposit" || kind === "withdraw" ? statement.kept : kind === "sell" ? statement.bonds : kind === "exit" || kind === "send" ? account.balances.ptsi : statement.owed;
    const write = () => {
      live = Date.now();
      savePending(store, { account: account.address, kind, amount, before, sentAt: live, ...(what.kind === "send" ? { to: what.to, memo: what.memo } : {}) });
    };
    write();
    try {
      const { hash } = await act(write);
      if (what.kind === "send") saveMemo(store, account.address, hash, what.memo);
      clearPending(store);
      await settle();
      return `/receipt/${hash}`;
    } catch (error) {
      if (!isPotosiError(error) || error.errorName !== "Unconfirmed") clearPending(store);
      throw error;
    } finally {
      changed();
    }
  };
}
