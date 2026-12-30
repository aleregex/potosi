"use client";

import { useMemo, useSyncExternalStore } from "react";
import { usePotosi } from "@/app/potosi-provider";
import { browserStore, clearPending, isPotosiError, landed, memoryStore, readPending, receiptOf, savePending, tabStore, type KeyValueStore, type Mode, type Pending, type PendingKind } from "@/lib/potosi";
import type { Visit } from "./use-statement";

/** The one this page itself is waiting for. After a reload there is none, and what is written down is what is left of it. */
let live: number | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

const stores: Partial<Record<Mode, KeyValueStore>> = {};
/** Where the account is, so are its operations: the simulated one ends with the tab. */
const storeFor = (mode: Mode): KeyValueStore => (stores[mode] ??= mode === "mock" ? tabStore() : browserStore(memoryStore));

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

export function useForget(): () => void {
  const { mode } = usePotosi();
  return () => {
    clearPending(storeFor(mode));
    changed();
  };
}

/** What is sent. A purchase says what USDC there was before it, which the statement does not have. */
type Sent = { kind: Exclude<PendingKind, "buy">; amount: bigint } | { kind: "buy"; amount: bigint; before: bigint };

/**
 * Sends one operation of the account and returns the address of its receipt.
 * It is written down first. When its end is not known it stays written, and the
 * next try looks at whether it went through before anything is sent again.
 */
export function useSend({ client, account, statement }: Visit): (what: Sent, act: () => Promise<{ hash: string }>) => Promise<string> {
  const { mode, settle } = usePotosi();
  return async (what, act) => {
    const { kind, amount } = what;
    const store = storeFor(mode);
    const earlier = readPending(store, account.address);
    if (earlier !== null) {
      const done = await landed(client, earlier);
      clearPending(store);
      if (done) {
        await settle();
        return receiptOf(client, earlier);
      }
    }
    const before = what.kind === "buy" ? what.before : kind === "deposit" || kind === "withdraw" ? statement.kept : kind === "sell" ? statement.bonds : kind === "exit" ? account.balances.ptsi : statement.owed;
    live = Date.now();
    savePending(store, { account: account.address, kind, amount, before, sentAt: live });
    try {
      const { hash } = await act();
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
