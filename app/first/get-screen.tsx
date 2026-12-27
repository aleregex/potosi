"use client";

import { useRef } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { fill } from "@/lib/i18n";
import { COST_OF_DOLLARS, SCALE, formatCount, formatMoney, formatWhole, getDollars, isPotosiError, quickChoices, wentThrough } from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { AmountField, useAmount } from "./amount-field";
import { Caps, Document, Hairline, Line, Note, Screen, Title, Waiting } from "./parts";
import { PriceGate, PriceNotice } from "./price-refresh";
import { useVisit, type Visit } from "./use-statement";

/** Screen 2: how much, and what that means, before anything is sent. */
export function GetScreen() {
  const visit = useVisit();
  return visit === null ? (
    <Waiting step={1} />
  ) : (
    <PriceGate step={1}>
      <GetForm visit={visit} />
    </PriceGate>
  );
}

function GetForm({ visit }: { visit: Visit }) {
  const { copy, locale } = useCopy();
  const { settle } = usePotosi();
  const { client, account, statement } = visit;
  const t = copy.get;
  const cent = SCALE / 100n;
  const most = (statement.available / cent) * cent;
  const choices = quickChoices(most);
  const { amount, text, type, choose } = useAmount(choices[1] ?? choices[0] ?? 0n, most, locale);
  const unknown = useRef<{ owed: bigint; amount: bigint } | null>(null);
  const money = (value: bigint) => formatMoney(value, locale);
  // The bonds in the wallet stay there when the deposited ones are enough.
  const depositing = statement.wallet > 0n && amount > statement.ready;

  async function submit(): Promise<string> {
    // The last try had no answer: it may have worked, and must not be done twice.
    const before = unknown.current;
    if (before !== null && (await wentThrough(client, account.address, before.owed, before.amount))) {
      unknown.current = null;
      await settle();
      const newest = (await client.activityOf(account.address)).items.find(({ kind }) => kind === "mint");
      return newest === undefined ? "/account" : `/receipt/${newest.hash}`;
    }
    unknown.current = null;
    try {
      const receipt = await getDollars(client, account.address, amount, depositing);
      await settle();
      return `/receipt/${receipt.hash}`;
    } catch (error) {
      if (isPotosiError(error) && error.errorName === "Unconfirmed") unknown.current = { owed: statement.owed, amount };
      throw error;
    }
  }

  return (
    <Screen
      back="/account"
      step={1}
      intro={<Title>{t.title}</Title>}
      actions={
        <>
          <PriceNotice />
          <ActionButton testId="get-submit" disabled={amount === 0n} action={submit}>
            {amount === 0n ? t.submitEmpty : fill(t.submit, { amount: formatCount(amount, locale) })}
          </ActionButton>
          <Note>{t.note}</Note>
        </>
      }
    >
      <Document gap="gap-2.5">
        <AmountField id="get-amount" label={t.amount} text={text} onType={type} describedBy="get-up-to" />
        <div role="group" aria-label={t.choices} className="grid grid-cols-4 gap-2">
          {choices.map((choice) => (
            <button
              key={choice.toString()}
              type="button"
              data-testid="get-choice"
              aria-pressed={choice === amount}
              onClick={() => choose(choice)}
              className="numeric h-11 rounded-control border border-ink text-[14px] hover:bg-desk aria-pressed:bg-ink aria-pressed:text-white"
            >
              {formatWhole(choice, locale)}
            </button>
          ))}
        </div>
        <p id="get-up-to" className="text-[13px] text-muted" data-testid="get-up-to">
          {fill(t.upTo, { amount: money(most) })}
        </p>
      </Document>
      <Document gap="gap-2">
        <Caps as="h2">{t.review}</Caps>
        <Line label={t.receive} testId="get-receive">
          {money(amount)}
        </Line>
        <Line label={t.kept} testId="get-kept">
          {money(depositing ? statement.value : statement.keptValue)}
        </Line>
        <Line label={t.owe} testId="get-owe">
          {money(statement.owed + amount)}
        </Line>
        <Line label={t.cost} testId="get-cost">
          {money(COST_OF_DOLLARS)}
        </Line>
        <Hairline />
        <p className="text-[13px] leading-[1.4] text-muted lg:text-pretty" data-testid="get-one-step">
          {depositing ? t.oneStep : t.already}
        </p>
      </Document>
    </Screen>
  );
}
