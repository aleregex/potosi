"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import type { PriceInfo } from "@/lib/potosi";
import { HeroPicture } from "./hero-picture";
import { ButtonLink, Lead, Screen, Title } from "./parts";
import { Questions, TheName } from "./landing";
import { PriceNotice } from "./price-refresh";
import { Steps } from "./steps";

/**
 * Screen 0: what this is, and one button, which leads to the ways in (login-screen.tsx).
 * `price` is what the server read, for the rate of the bonds until the browser
 * has its own. Under them, over the whole width: how it works, the three things a
 * person asks before trying, and where the name comes from.
 */
export function EnterScreen({ price = null }: { price?: PriceInfo | null }) {
  const { copy } = useCopy();
  const { mode, account } = usePotosi();
  const t = copy.enter;

  return (
    <Screen
      intro={
        <>
          <Title large>{t.title}</Title>
          <Lead>{t.lead}</Lead>
        </>
      }
      actions={
        <>
          <PriceNotice at="first" />
          {account !== null ? (
            <ButtonLink href="/account" look="primary" testId="enter-resume">
              {t.resume}
            </ButtonLink>
          ) : (
            <ButtonLink href="/login" look="primary" testId="enter-start">
              {t.begin}
            </ButtonLink>
          )}
          <p className="text-center text-note leading-[1.4] text-muted lg:text-pretty lg:text-left" data-testid="enter-note">
            {mode === "mock" ? t.simulated : t.network}
          </p>
        </>
      }
      after={
        <>
          <Steps />
          <Questions read={price} />
          <TheName />
        </>
      }
    >
      <HeroPicture />
    </Screen>
  );
}
