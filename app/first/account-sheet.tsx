"use client";

import type { ReactNode } from "react";
import { useCopy } from "@/app/copy";
import type { Copy } from "@/lib/i18n";
import { BuyScreen } from "./buy-screen";
import { ExitSheet } from "./exit-sheet";
import { GetScreen } from "./get-screen";
import { GiveBackScreen } from "./give-back-screen";
import { HowSheet, MoreSheet } from "./more-sheet";
import { MoveScreen } from "./move-screen";
import { Receipt } from "./receipt-screen";
import { SellSheet } from "./sell-sheet";
import { Sheet, useSheet, type SheetState } from "./sheet";
import { YieldScreen } from "./yield-screen";

/** What the account opens over itself: the same screens that have an address of their own, and four that live only here. */
const SHOWN: Record<string, { name: keyof Copy["meta"]; body: ReactNode }> = {
  "/buy": { name: "buy", body: <BuyScreen /> },
  "/deposit": { name: "deposit", body: <MoveScreen kind="deposit" /> },
  "/withdraw": { name: "withdraw", body: <MoveScreen kind="withdraw" /> },
  "/get": { name: "get", body: <GetScreen /> },
  "/give-back": { name: "giveBack", body: <GiveBackScreen /> },
  "/sell": { name: "sell", body: <SellSheet /> },
  "/exit": { name: "exit", body: <ExitSheet /> },
  "/more": { name: "more", body: <MoreSheet /> },
  "/how": { name: "how", body: <HowSheet /> },
  "/yield": { name: "yield", body: <YieldScreen /> },
};
const RECEIPT = "/receipt/";

const shows = (path: string) => Object.hasOwn(SHOWN, path) || path.startsWith(RECEIPT);

export const useAccountSheet = (): SheetState => useSheet(shows, "/account");

export function AccountSheet({ state }: { state: SheetState }) {
  const { copy } = useCopy();
  const path = state.view?.path ?? "";
  const { name, body } = path.startsWith(RECEIPT) ? { name: "receipt" as const, body: <Receipt hash={path.slice(RECEIPT.length)} /> } : (SHOWN[path] ?? { name: "account" as const, body: null });
  return (
    <Sheet state={state} label={copy.meta[name]}>
      {body}
    </Sheet>
  );
}
