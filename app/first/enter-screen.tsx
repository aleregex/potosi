"use client";

import Link from "next/link";
import { useState } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { fill } from "@/lib/i18n";
import { COST_OF_DOLLARS, bondsFromFaucet, enterTwice, exampleStatement, formatMoney, formatShare, formatYearlyRate, isPotosiError, type EntryProgress, type PriceInfo } from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { Coin } from "./coin";
import { Certificate, INLINE_LINK, Note, Screen, Title } from "./parts";
import { PriceNotice } from "./price-refresh";
import { useWide } from "./use-wide";
import { ValueChart } from "./value-chart";

/**
 * Screen 0: what this is, in one sentence, what the visitor will hold, and the
 * ways in. `price` is what the server read, for the example until the browser
 * has its own.
 */
export function EnterScreen({ price = null }: { price?: PriceInfo | null }) {
  const { copy } = useCopy();
  const { mode, client, passkey } = usePotosi();
  const t = copy.enter;
  const why = mode === "mock" ? t.onlyTest : client !== null && passkey === null ? t.noPasskey : null;

  return (
    <Screen
      place="account"
      gap="gap-[18px]"
      intro={
        <>
          <Coin legend={t.coin} className="size-[76px] self-start lg:hidden" />
          <Title large>{t.title}</Title>
          <ol className="flex flex-col gap-2.5 text-[15px] leading-[1.4] lg:mt-1 lg:max-w-[440px] lg:text-[clamp(17px,0.95vw,19px)]">
            {t.steps.map((step, index) => (
              <li key={step} className="flex gap-2.5">
                <span aria-hidden="true" className="numeric text-muted">
                  {index + 1}
                </span>
                {step}
              </li>
            ))}
          </ol>
        </>
      }
      actions={
        <>
          <PriceNotice />
          {bondsFromFaucet(mode) ? <TestEntry /> : null}
          {mode === "mock" ? <ShownEntries /> : <OwnEntries first={!bondsFromFaucet(mode)} />}
          <p className="mt-1.5 text-center text-[12px] leading-[1.4] text-muted lg:text-pretty lg:text-left lg:text-[13px]" data-testid="enter-note">
            {why === null ? null : <>{why} </>}
            {mode === "mock" ? t.simulated : t.network}{" "}
            <Link href="/proof" className={INLINE_LINK} data-testid="enter-proof">
              {t.proof}
            </Link>
          </p>
        </>
      }
    >
      <Example read={price} />
    </Screen>
  );
}

const STEPS: readonly EntryProgress[] = ["creating", "confirming"];

/**
 * The way in for whoever has nothing: one press, no wallet, no fingerprint and
 * no dialog. The line under the button tells what is happening meanwhile.
 */
function TestEntry() {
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
          try {
            await enterTwice((onStep) => enterDemo(0n, onStep), setProgress);
          } finally {
            setProgress(null);
          }
          return "/account";
        }}
      >
        {t.test}
      </ActionButton>
      <div aria-live="polite" data-testid="enter-progress" className="mb-1.5">
        <Note>{progress === null ? t.testNote : fill(t.progress[progress], { step: STEPS.indexOf(progress) + 1, total: STEPS.length })}</Note>
      </div>
    </>
  );
}

/** The visitor's own wallet and a passkey, for whoever has one or the other. */
function OwnEntries({ first }: { first: boolean }) {
  const { copy } = useCopy();
  const { wallet, passkey } = usePotosi();
  const t = copy.enter;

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
        action={async () => {
          await wallet!.connect();
          return "/account";
        }}
      >
        {t.wallet}
      </ActionButton>
      <Note className="mb-1.5">{t.walletNote}</Note>
      <ActionButton
        testId="enter-passkey"
        look="outlined"
        disabled={passkey === null}
        action={async () => {
          await (passkey!.known() ? passkey!.signIn() : passkey!.create());
          return "/account";
        }}
      >
        {t.passkey}
      </ActionButton>
    </>
  );
}

/** In the simulation there is nothing to sign, so the other two are only shown. */
function ShownEntries() {
  const { copy } = useCopy();
  const t = copy.enter;
  // The sentence under them says that they do not work here: a desk shows only the sentence.
  return [
    { testId: "enter-wallet", text: t.wallet },
    { testId: "enter-passkey", text: t.passkey },
  ].map(({ testId, text }) => (
    <div key={testId} className="lg:hidden">
      <ActionButton testId={testId} look="outlined" disabled action={async () => {}}>
        {text}
      </ActionButton>
    </div>
  ));
}

/**
 * What the visitor will hold. A desk shows the certificate, marked as an
 * example, and the three figures are its lines; a phone only the figures.
 */
function Example({ read }: { read: PriceInfo | null }) {
  const { copy, locale } = useCopy();
  const { snapshot } = usePotosi();
  const wide = useWide();
  const t = copy.enter;
  const price = snapshot?.price ?? read ?? undefined;
  const example = price && exampleStatement(price);
  const figures = [
    { testId: "enter-rate", label: t.yearly, line: t.exampleYield, value: price && formatYearlyRate(price.accrual.ratePerDay, locale), tone: "lg:text-positive" },
    { testId: "enter-share", label: t.share, line: t.exampleAvailable, value: price && formatShare(price.maxLtvBps, locale), amount: example && formatMoney(example.available, locale) },
    { testId: "enter-cost", label: t.cost, line: t.exampleCost, value: formatMoney(COST_OF_DOLLARS, locale, 0) },
  ];
  return (
    <Certificate
      example
      corner={
        <span className="caps !text-ink" data-testid="example-mark">
          {t.example}
        </span>
      }
      value={example ? formatMoney(example.value, locale) : "\u00a0"}
      valueTestId="example-value"
    >
      <dl className="grid grid-cols-3 gap-3 border-y border-ink py-3 lg:flex lg:flex-col lg:gap-2 lg:border-0 lg:py-1">
        {figures.map(({ testId, label, line, value, amount, tone = "" }) => (
          <div key={testId} className="flex flex-col-reverse justify-end lg:flex-row lg:items-baseline lg:justify-between lg:gap-3 lg:text-[15px]">
            <dt className="text-[12px] leading-[1.3] text-muted lg:text-[15px]">
              <span className="lg:hidden">{label}</span>
              <span className="hidden lg:inline">{line}</span>
            </dt>
            <dd className={`numeric min-h-[29px] text-[22px] font-medium lg:min-h-0 lg:text-[15px] ${tone}`}>
              {amount === undefined ? (
                <span data-testid={testId}>{value}</span>
              ) : (
                <>
                  <span className="hidden font-sans font-normal text-muted lg:inline">{t.upTo} </span>
                  <span className="lg:font-normal lg:text-muted" data-testid={testId}>
                    {value}
                  </span>
                  <span className="hidden lg:ml-4 lg:inline" data-testid="example-available">
                    {amount}
                  </span>
                </>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {wide && example ? <ValueChart bonds={example.bonds} /> : <div className="hidden h-[60px] lg:block" />}
    </Certificate>
  );
}
