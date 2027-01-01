"use client";

import dynamic from "next/dynamic";
import { useCopy } from "@/app/copy";
import { Footer, Header } from "@/app/ui/frame";
import { SETTINGS } from "@/app/ui/places";
import { Notice } from "@/app/ui/primitives";
import { cashKey } from "@/lib/cash";

function Loading() {
  return <p role="status" className="text-small text-muted">{useCopy().copy.cash.loading}</p>;
}

/** Pollar's client reads the browser's storage as it starts, and its code is only for who opens this page. */
const CashPollar = dynamic(() => import("./cash-pollar"), { ssr: false, loading: Loading });

/**
 * Bolivianos for USDC and back, on mainnet and with real money, through Pollar.
 * It is apart from the rest of the app, which is on testnet: another key,
 * another account and a band of its own across the top that says so.
 */
export function CashScreen({ apiKey = cashKey() }: { apiKey?: string | null }) {
  const t = useCopy().copy.cash;
  return (
    <div className="flex min-h-svh flex-col">
      <div data-testid="real-money-band" className="flex min-h-8 items-center justify-center gap-2 bg-ink px-4 text-note font-semibold leading-[1.35] text-paper">
        <span aria-hidden="true" className="size-1.5 shrink-0 bg-paper" />
        {t.band}
      </div>
      <div className="mx-auto w-full max-w-[1200px] px-5 pt-5 lg:px-10">
        <Header back={{ mine: SETTINGS, anyone: "/" }} />
      </div>
      <main className="mx-auto flex w-full max-w-[600px] flex-1 flex-col gap-6 px-5 py-6 lg:py-10">
        <div className="flex flex-col gap-3">
          <h1 className="font-serif text-[28px] font-semibold leading-[1.15] lg:text-[34px]">{t.title}</h1>
          <p className="text-pretty text-body leading-[1.45] text-muted">{t.lead}</p>
        </div>
        <Notice title={t.real.title} testId="cash-real">
          <p>{t.real.text}</p>
          <p className="mt-2">{t.real.apart}</p>
        </Notice>
        {apiKey === null ? (
          <Notice tone="warning" title={t.missing.title} testId="cash-missing">
            {t.missing.text} <code className="font-mono text-note break-all">NEXT_PUBLIC_POLLAR_MAINNET_PUBLISHABLE_KEY</code>
          </Notice>
        ) : (
          <CashPollar apiKey={apiKey} />
        )}
      </main>
      <Footer />
    </div>
  );
}
