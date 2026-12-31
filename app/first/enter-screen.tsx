"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { fill } from "@/lib/i18n";
import {
  BPS,
  COST_OF_DOLLARS,
  exampleStatement,
  formatMoney,
  formatWhole,
  formatYearlyRate,
  growthOver,
  type PriceInfo,
} from "@/lib/potosi";
import { Coin } from "./coin";
import { HeroPicture } from "./hero-picture";
import { Block, ButtonLink, Document, Lead, Screen, Title } from "./parts";
import { Questions, Steps, TheName } from "./landing";
import { PriceNotice } from "./price-refresh";

/**
 * Screen 0: what this is, what it does with a thousand bonds, and one button, which leads to the ways in (login-screen.tsx).
 * `price` is what the server read, for the example until the browser has its
 * own. Under them, over the whole width: how it works, the three things a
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
          <Questions />
          <TheName />
        </>
      }
    >
      <HeroPicture />
      {/* On a phone the picture and the button come first, and the example after them. On a desk it stays under the picture. */}
      <div className="max-lg:order-1 lg:contents">
        <Example read={price} />
      </div>
    </Screen>
  );
}

/** A bar of the example: the ink part of a line that stands for all of the bonds' value. */
const Bar = ({ share }: { share: number }) => (
  <div aria-hidden="true" className="h-2.5 border border-edge">
    <div className="h-full bg-ink" style={{ width: `${share}%` }} />
  </div>
);

/** What a test account can do, drawn to scale: what the bonds are worth, and under it how much of that can be taken. */
function Example({ read }: { read: PriceInfo | null }) {
  const { copy, locale } = useCopy();
  const { snapshot } = usePotosi();
  const t = copy.enter.example;
  const price = snapshot?.price ?? read;
  const example = price && exampleStatement(price);
  const row = "flex items-baseline justify-between gap-3 text-body";
  return (
    <Document gap="gap-2.5" testId="example">
      <div className="flex items-center justify-between">
        <p className="caps !text-ink" data-testid="example-mark">
          {t.mark}
        </p>
        <Coin legend={copy.enter.coin} className="-my-1 size-11 lg:size-14" />
      </div>
      <div className="flex flex-col gap-1.5">
        <p className={row}>
          <span>{example ? fill(t.bonds, { count: formatWhole(example.bonds, locale) }) : <Block className="my-1 inline-block h-3.5 w-24 align-middle" />}</span>
          <span className="numeric text-head font-medium" data-testid="example-value">
            {example ? formatMoney(example.value, locale) : <Block className="my-1 inline-block h-3.5 w-24 align-middle" />}
          </span>
        </p>
        <Bar share={100} />
      </div>
      <p className={`${row} font-medium text-positive`}>
        <span data-testid="enter-rate">{price ? fill(t.yearly, { rate: formatYearlyRate(price.accrual.ratePerDay, locale) }) : <Block className="my-1 inline-block h-3.5 w-24 align-middle" />}</span>
        <span className="numeric" data-testid="example-year">
          {example && price ? fill(t.yearlyAmount, { amount: formatMoney(growthOver(example.value, price.accrual, 365), locale) }) : <Block className="my-1 inline-block h-3.5 w-24 align-middle" />}
        </span>
      </p>
      <div className="flex flex-col gap-1.5">
        <p className={row}>
          <span>{t.take}</span>
          <span className="numeric text-head font-medium" data-testid="example-available">
            {example && example.available > 0n ? formatMoney(example.available, locale) : <Block className="my-1 inline-block h-3.5 w-24 align-middle" />}
          </span>
        </p>
        <Bar share={price ? (price.maxLtvBps * 100) / Number(BPS) : 0} />
      </div>
      <p className={row}>
        <span>{t.cost}</span>
        <span className="numeric font-medium" data-testid="enter-cost">
          {formatMoney(COST_OF_DOLLARS, locale, 0)}
        </span>
      </p>
    </Document>
  );
}
