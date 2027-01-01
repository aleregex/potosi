"use client";

import type { ReactNode } from "react";
import { useCopy } from "@/app/copy";
import type { Copy } from "@/lib/i18n";
import { AdjustSheet } from "./adjust-sheet";
import { BuyScreen } from "./buy-screen";
import { ExitSheet } from "./exit-sheet";
import { ConvertSheet } from "./exchange-screen";
import { GetScreen } from "./get-screen";
import { GetUstry } from "./get-ustry";
import { GiveBackScreen } from "./give-back-screen";
import { HaveSheet } from "./have-sheet";
import { HelperSheet } from "./helper-sheet";
import { HowSheet } from "./how-sheet";
import { MoveScreen } from "./move-screen";
import { ReceiveSheet } from "./receive-sheet";
import { Receipt } from "./receipt-screen";
import { SellSheet } from "./sell-sheet";
import { SendSheet } from "./send-sheet";
import { Sheet, useSheet, type SheetState } from "./sheet";
import { LocalSheet, WaysSheet } from "./ways-sheet";
import { YieldScreen } from "./yield-screen";

/** What a place opens over itself: the same screens that have an address of their own, and those that live only here. */
const SHOWN: Record<string, { name: keyof Copy["meta"]; body: ReactNode }> = {
  "/buy": { name: "buy", body: <BuyScreen /> },
  "/deposit": { name: "deposit", body: <MoveScreen kind="deposit" /> },
  "/withdraw": { name: "withdraw", body: <MoveScreen kind="withdraw" /> },
  "/get": { name: "get", body: <GetScreen /> },
  "/give-back": { name: "giveBack", body: <GiveBackScreen /> },
  "/sell": { name: "sell", body: <SellSheet /> },
  "/convert": { name: "convert", body: <ConvertSheet /> },
  "/ustry": { name: "buy", body: <GetUstry /> },
  "/exit": { name: "exit", body: <ExitSheet /> },
  "/adjust": { name: "adjust", body: <AdjustSheet /> },
  "/helper": { name: "helper", body: <HelperSheet /> },
  "/send": { name: "send", body: <WaysSheet action="send" /> },
  "/send/address": { name: "send", body: <SendSheet /> },
  "/send/local": { name: "send", body: <LocalSheet action="send" /> },
  "/receive": { name: "receive", body: <WaysSheet action="receive" /> },
  "/receive/address": { name: "receive", body: <ReceiveSheet /> },
  "/receive/local": { name: "receive", body: <LocalSheet action="receive" /> },
  "/have": { name: "have", body: <HaveSheet /> },
  "/how": { name: "how", body: <HowSheet /> },
  "/yield": { name: "yield", body: <YieldScreen /> },
};
/** Pollar opens windows of its own from these. */
const UNDER = ["/send/local", "/receive/local"];
const RECEIPT = "/receipt/";

const shows = (path: string) => Object.hasOwn(SHOWN, path) || path.startsWith(RECEIPT);

/** `home` is the address of the screen the sheet is on. */
export const useAccountSheet = (home: string): SheetState => useSheet(shows, home);

export function AccountSheet({ state }: { state: SheetState }) {
  const { copy } = useCopy();
  const path = state.view?.path ?? "";
  const { name, body } = path.startsWith(RECEIPT) ? { name: "receipt" as const, body: <Receipt hash={path.slice(RECEIPT.length)} /> } : (SHOWN[path] ?? { name: "account" as const, body: null });
  return (
    <Sheet state={state} label={copy.meta[name]} under={UNDER.includes(path)}>
      {body}
    </Sheet>
  );
}
