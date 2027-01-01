"use client";

import { useCopy } from "@/app/copy";
import { Lead, Page, Title } from "@/app/first/parts";
import { usePotosi } from "@/app/potosi-provider";
import { HOME } from "@/app/ui/places";
import { Notice } from "@/app/ui/primitives";
import { LocalMoney } from "./local-money";

/** An address of its own for what Receive and Send of the home open: both sides, the account and the orders. */
export function CashScreen() {
  const t = useCopy().copy.cash;
  const { mode } = usePotosi();
  return (
    <Page back={{ mine: HOME, anyone: "/" }}>
      <main className="mx-auto flex w-full max-w-[600px] flex-1 flex-col gap-6">
        <Title>{t.title}</Title>
        <Lead>{t.lead}</Lead>
        {mode === "mainnet" ? <Notice title={t.real.title} testId="cash-real">{t.real.text}</Notice> : null}
        <LocalMoney />
      </main>
    </Page>
  );
}
