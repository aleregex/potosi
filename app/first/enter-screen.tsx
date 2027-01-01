"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { HOME } from "@/app/ui/places";
import type { PriceInfo } from "@/lib/potosi";
import { OneProblem } from "./action-button";
import { HeroPicture } from "./hero-picture";
import { Closing, Questions } from "./landing";
import styles from "./landing.module.css";
import { ButtonLink, Page } from "./parts";
import { PriceNotice } from "./price-refresh";
import { Steps } from "./steps";

/**
 * Screen 0: what this is, and one button, which leads to the ways in (login-screen.tsx).
 * `price` is what the server read, for the rate of the bonds until the browser
 * has its own. The first view fills the window. Under it, in the order in which
 * one asks: how it works, who pays the yield, what it costs and what can go
 * wrong, and the same button again.
 */
export function EnterScreen({ price = null }: { price?: PriceInfo | null }) {
  const { copy } = useCopy();
  const { mode, account } = usePotosi();
  const t = copy.enter;

  return (
    <Page bare outside>
      <main className="flex flex-1 flex-col">
        <section className={styles.hero}>
          <div className={`flex flex-col gap-3 lg:gap-6 ${styles.intro}`}>
            <h1 className={`text-balance font-serif font-semibold ${styles.headline}`}>{t.title}</h1>
            <p className="max-w-[440px] text-pretty text-lead leading-[1.45] text-muted lg:text-[clamp(18px,1.4vw,21px)]">{t.lead}</p>
          </div>
          <HeroPicture className={styles.picture} />
          <div className={`flex flex-col gap-2.5 lg:max-w-[360px] ${styles.actions}`}>
            <OneProblem>
              <PriceNotice at="first" />
              {account !== null ? (
                <ButtonLink href={HOME} look="primary" testId="enter-resume">
                  {t.resume}
                </ButtonLink>
              ) : (
                <ButtonLink href="/login" look="primary" testId="enter-start">
                  {t.begin}
                </ButtonLink>
              )}
              <p className="text-center text-note leading-[1.4] text-muted lg:text-left" data-testid="enter-note">
                {mode === "mock" ? t.simulated : t.network}
              </p>
            </OneProblem>
          </div>
        </section>
        <Steps />
        <div className={styles.sections}>
          <Questions read={mode === "mainnet" ? null : price} />
          <Closing />
        </div>
      </main>
    </Page>
  );
}
