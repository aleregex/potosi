"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { fill } from "@/lib/i18n";
import { COST_OF_DOLLARS, TEST_WALLET_BONDS, formatMoney, formatShare, formatWhole, formatYearlyRate } from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { Coin } from "./coin";
import { Note, Screen, Title } from "./parts";

/** Screen 0: what this is, in one sentence, and the ways in. */
export function EnterScreen() {
  const { copy, locale } = useCopy();
  const { mode, client, snapshot, enterDemo, passkey, wallet } = usePotosi();
  const t = copy.enter;
  const price = snapshot?.price;
  const figures = [
    { label: t.yearly, value: price && formatYearlyRate(price.accrual.ratePerDay, locale), testId: "enter-rate" },
    { label: t.share, value: price && formatShare(price.maxLtvBps, locale), testId: "enter-share" },
    { label: t.cost, value: formatMoney(COST_OF_DOLLARS, locale, 0), testId: "enter-cost" },
  ];
  const starting = client === null;
  const why = mode === "mock" ? t.onlyTest : !starting && passkey === null ? t.noPasskey : null;

  return (
    <Screen
      gap="gap-[18px]"
      intro={
        <>
          <Coin legend={t.coin} />
          <Title large>{t.title}</Title>
          <ol className="flex flex-col gap-2.5 text-[15px] leading-[1.4]">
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
          <ActionButton
            testId="enter-test"
            disabled={starting}
            action={async () => {
              await enterDemo(TEST_WALLET_BONDS);
              return "/account";
            }}
          >
            {t.test}
          </ActionButton>
          <Note className="mb-1.5">{fill(t.testNote, { bonds: formatWhole(TEST_WALLET_BONDS, locale) })}</Note>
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
          <ActionButton
            testId="enter-wallet"
            look="outlined"
            disabled={wallet === null}
            action={async () => {
              await wallet!.connect();
              return "/account";
            }}
          >
            {t.wallet}
          </ActionButton>
          <p className="mt-1.5 text-center text-[12px] leading-[1.4] text-muted lg:text-pretty lg:text-left" data-testid="enter-note">
            {why === null ? null : <>{why} </>}
            {mode === "mock" ? t.simulated : t.network}
          </p>
        </>
      }
    >
      <dl className="grid grid-cols-3 gap-3 border-y border-ink py-3 lg:flex-1 lg:auto-rows-fr lg:grid-cols-1 lg:gap-0 lg:py-0">
        {figures.map(({ label, value, testId }) => (
          <div key={testId} className="flex flex-col-reverse justify-end lg:flex-row lg:flex-wrap lg:content-end lg:items-baseline lg:justify-between lg:border-t lg:border-line lg:py-5 lg:first:border-t-0">
            <dt className="text-[12px] leading-[1.3] text-muted lg:text-[17px]">{label}</dt>
            <dd className="numeric min-h-[29px] text-[22px] font-medium lg:min-h-[108px] lg:text-[96px] lg:leading-[108px]" data-testid={testId}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </Screen>
  );
}
