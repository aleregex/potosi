"use client";

import Link from "next/link";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { goToMainnet } from "@/app/ui/network-switch";
import { fill } from "@/lib/i18n";
import { mainnetOn } from "@/lib/potosi";
import { BUTTON, BUTTON_SHAPE } from "./button-look";
import styles from "./landing.module.css";
import { MAINNET_LINKS, MAINNET_RUN_DOC, TOLD, figuresOf, walkedOn } from "./mainnet-run";
import { INLINE_LINK } from "./parts";

/** Where the first view leads for the run. */
export const MAINNET_ID = "mainnet";

/**
 * What was done on mainnet with real money, step by step, each with its
 * transaction, and what it does not show. It is a record, so it is the same
 * where mainnet is off. Only the way to do it oneself is missing there.
 */
export function MainnetBand() {
  const { copy, locale } = useCopy();
  const { mode } = usePotosi();
  const t = copy.run;
  const figures = figuresOf(locale);
  return (
    <section id={MAINNET_ID} data-testid="mainnet-band" aria-labelledby="mainnet-title" className={`flex flex-col gap-6 lg:gap-8 ${styles.band}`}>
      <div className="flex flex-col gap-3 lg:gap-4">
        <h2 id="mainnet-title" className={`text-balance font-serif font-semibold ${styles.statement}`}>
          {t.title}
        </h2>
        <p className="max-w-[680px] text-pretty text-lead leading-[1.5] text-muted">{fill(t.when, { day: walkedOn(locale) })}</p>
      </div>
      <ol className="grid divide-y divide-line border border-edge bg-surface lg:grid-cols-4 lg:divide-y-0">
        {TOLD.map(({ name, tx }, index) => (
          <li key={name} className="flex border-line lg:not-nth-[4n]:border-r lg:nth-[n+5]:border-t">
            <a href={MAINNET_LINKS.transaction(tx)} target="_blank" rel="noreferrer" data-testid="mainnet-step" data-step-name={name} className="flex w-full gap-4 p-4 outline-offset-[-3px] hover:bg-desk lg:flex-col lg:gap-3">
              <span className="numeric w-4 shrink-0 text-lead font-medium leading-[1.3] text-muted">{index + 1}</span>
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="text-body font-semibold leading-[1.3]">{t.steps[name].name}</span>
                <span className="text-small leading-[1.4] text-muted">{fill(t.steps[name].text, { ...figures[name], swapped: figures.swap.got })}</span>
                <span className="pt-1 text-note text-muted underline underline-offset-2 lg:mt-auto">
                  {t.see} <span aria-hidden="true">↗</span>
                </span>
              </span>
            </a>
          </li>
        ))}
      </ol>
      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-12">
        <div className="flex flex-col gap-3">
          <p className="max-w-[680px] text-pretty text-small leading-[1.5]" data-testid="mainnet-limits">
            {t.limits} {fill(t.failed, { amount: figures.failed })}
          </p>
          <p className="flex flex-wrap gap-x-6 text-small">
            <a href={MAINNET_RUN_DOC} target="_blank" rel="noreferrer" data-testid="mainnet-doc" className={`inline-flex min-h-11 items-center ${INLINE_LINK}`}>
              {t.full}
            </a>
            <Link href="/proof" data-testid="mainnet-proof" className={`inline-flex min-h-11 items-center ${INLINE_LINK}`}>
              {t.proof}
            </Link>
          </p>
        </div>
        {mainnetOn() && mode !== "mainnet" ? (
          <button type="button" data-testid="mainnet-enter" aria-haspopup="dialog" onClick={goToMainnet} className={`${BUTTON_SHAPE} ${BUTTON.outlined}`}>
            {t.enter}
          </button>
        ) : null}
      </div>
    </section>
  );
}
