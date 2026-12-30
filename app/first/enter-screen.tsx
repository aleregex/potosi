"use client";

import { useLayoutEffect, useState } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { fill } from "@/lib/i18n";
import {
  BPS,
  COST_OF_DOLLARS,
  bondsFromFaucet,
  enterTwice,
  exampleStatement,
  formatMoney,
  formatWhole,
  formatYearlyRate,
  growthOver,
  isPotosiError,
  type EntryProgress,
  type PriceInfo,
} from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { Coin } from "./coin";
import { HeroPicture } from "./hero-picture";
import { Chevron } from "@/app/ui/icons";
import { Block, ButtonLink, Document, Lead, Note, Screen, Title } from "./parts";
import { Questions, Steps, TheName } from "./landing";
import { PriceNotice } from "./price-refresh";

/**
 * Screen 0: what this is, what it does with a thousand bonds, and one button.
 * `price` is what the server read, for the example until the browser has its
 * own. Under them, over the whole width: how it works, the three things a
 * person asks before trying, and where the name comes from.
 */
export function EnterScreen({ price = null }: { price?: PriceInfo | null }) {
  const { copy } = useCopy();
  const { mode, account } = usePotosi();
  const t = copy.enter;
  const faucet = bondsFromFaucet(mode);
  // Entering makes the account before the next screen is there, and the button stays until then.
  const [entering, setEntering] = useState(false);
  useLayoutEffect(() => () => setEntering(false), []);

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
          <PriceNotice />
          {account !== null && !entering ? (
            <ButtonLink href="/account" look="primary" testId="enter-resume">
              {t.resume}
            </ButtonLink>
          ) : (
            <>
              {faucet ? <TestEntry onEntering={setEntering} /> : null}
              {faucet ? (
                <details
                  className="text-body"
                  data-testid="enter-own"
                  onToggle={(event) => {
                    if (event.currentTarget.open) event.currentTarget.scrollIntoView?.({ block: "nearest" });
                  }}
                >
                  <summary className="mx-auto flex min-h-11 w-fit cursor-pointer list-none items-center gap-1.5 px-3 text-small font-medium text-muted hover:text-ink lg:mx-0 lg:px-0 [&::-webkit-details-marker]:hidden">
                    <span>{t.own}</span>
                    <Chevron />
                  </summary>
                  <div className="flex flex-col gap-2.5 border border-edge bg-surface p-4" data-testid="enter-own-ways">
                    <p className="font-serif text-lead font-semibold">{t.ownTitle}</p>
                    <OwnEntries first={false} onEntering={setEntering} />
                  </div>
                </details>
              ) : (
                <OwnEntries first onEntering={setEntering} />
              )}
            </>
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

const STEPS: readonly EntryProgress[] = ["creating", "confirming"];

/**
 * The way in for whoever has nothing: one press, no wallet, no fingerprint and
 * no dialog. The line under the button tells what is happening meanwhile.
 */
function TestEntry({ onEntering }: { onEntering: (entering: boolean) => void }) {
  const { copy } = useCopy();
  const { enterDemo } = usePotosi();
  const [progress, setProgress] = useState<EntryProgress | null>(null);
  const t = copy.enter;
  return (
    <>
      <ActionButton
        testId="enter-test"
        explain={(error, text) => (isPotosiError(error) && error.errorName === "NetworkUnavailable" ? t.testFailed : text)}
        action={async () => {
          onEntering(true);
          try {
            await enterTwice((onStep) => enterDemo(0n, onStep), setProgress);
          } catch (error) {
            onEntering(false);
            throw error;
          } finally {
            setProgress(null);
          }
          return "/account";
        }}
      >
        {t.start}
      </ActionButton>
      <div aria-live="polite" data-testid="enter-progress">
        <Note>{progress === null ? t.startNote : fill(t.progress[progress], { step: STEPS.indexOf(progress) + 1, total: STEPS.length })}</Note>
      </div>
    </>
  );
}

/** The visitor's own wallet and a passkey. The simulation has nothing to sign, so there they are only shown. */
function OwnEntries({ first, onEntering }: { first: boolean; onEntering: (entering: boolean) => void }) {
  const { copy } = useCopy();
  const { mode, client, wallet, passkey } = usePotosi();
  const t = copy.enter;
  const why = mode === "mock" ? t.onlyTest : client !== null && passkey === null ? t.noPasskey : null;

  /** The buttons stay until the next screen is there, or come back when nobody got in. */
  const entering = (enter: () => Promise<string>) => async () => {
    onEntering(true);
    try {
      return await enter();
    } catch (error) {
      onEntering(false);
      throw error;
    }
  };

  function explain(error: unknown, text: string): string {
    if (!isPotosiError(error)) return text;
    if (error.errorName === "WalletWrongNetwork") return fill(text, { network: wallet!.networkName });
    // Without a wallet there is still a way in, where it is switched on.
    return error.errorName === "WalletMissing" && passkey !== null ? `${text} ${t.withoutWallet}` : text;
  }

  return (
    <>
      <ActionButton
        testId="enter-wallet"
        look={first ? "primary" : "outlined"}
        disabled={wallet === null}
        explain={explain}
        action={entering(async () => {
          await wallet!.connect();
          return "/account";
        })}
      >
        {t.wallet}
      </ActionButton>
      <Note>{t.walletNote}</Note>
      <ActionButton
        testId="enter-passkey"
        look="outlined"
        disabled={passkey === null}
        action={entering(async () => {
          if (passkey!.known()) {
            await passkey!.signIn();
            return "/account";
          }
          await passkey!.create();
          return "/start";
        })}
      >
        {t.passkey}
      </ActionButton>
      {why === null ? null : (
        <Note>
          <span data-testid="enter-why">{why}</span>
        </Note>
      )}
    </>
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
