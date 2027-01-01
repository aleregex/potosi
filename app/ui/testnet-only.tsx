"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { BUTTON, BUTTON_SHAPE } from "@/app/first/button-look";
import { Page } from "@/app/first/parts";
import { usePotosi } from "@/app/potosi-provider";
import { fill } from "@/lib/i18n";
import { capabilitiesOf, chooseMainnet, resolveMode } from "@/lib/potosi";

/** In the place of a page that mainnet does not have: that it is so, and the way to where it works. */
export function NotOnMainnet() {
  const { copy } = useCopy();
  const t = copy.network.only;
  return (
    <section data-testid="not-on-mainnet" className="mx-auto flex w-full max-w-[440px] flex-col gap-5 py-8">
      <h1 className="font-serif text-[28px] font-semibold leading-[1.15]">{t.title}</h1>
      <p className="text-body leading-[1.45] text-muted">{t.text}</p>
      <button type="button" data-testid="leave-mainnet" onClick={() => chooseMainnet(false)} className={`${BUTTON_SHAPE} ${BUTTON.primary}`}>
        {fill(t.back, { network: copy.header.network[resolveMode()] })}
      </button>
      <Link href="/" className={`${BUTTON_SHAPE} ${BUTTON.outlined}`}>
        {t.home}
      </Link>
    </section>
  );
}

/** Around a page that only makes sense with test money. What is inside is not even mounted on mainnet. */
export function TestnetOnly({ children }: { children: ReactNode }) {
  const { mode } = usePotosi();
  if (capabilitiesOf(mode).tools) return children;
  return (
    <Page>
      <main>
        <NotOnMainnet />
      </main>
    </Page>
  );
}
