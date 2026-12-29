"use client";

import { useCopy } from "@/app/copy";
import { fill } from "@/lib/i18n";
import { COST_OF_DOLLARS, accountAfter, formatShare, formatWhole, getDollars, limitUse, quickChoices, statementOf } from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { AmountField, useAmount } from "./amount-field";
import { AmountPaper, useHeld } from "./amount-paper";
import { CENT, useCloseDelay, useFigures } from "./figures";
import { Instead, useHandOver } from "./instead";
import { Meter } from "./limit-bar";
import { missingOf } from "./missing";
import { Line, Screen, Title, Waiting } from "./parts";
import { PendingGate } from "./pending";
import { PriceGate, PriceNotice } from "./price-refresh";
import { useSend } from "./use-send";
import { useVisit, type Visit } from "./use-statement";

/** Screen 2: how much, and what that means, before anything is sent. With nothing to take, what to do instead. */
export function GetScreen() {
  const { copy } = useCopy();
  const { shown, sending, hold } = useHeld(useVisit());
  const lacks = shown === null || sending ? null : missingOf(shown).get;
  useHandOver(lacks !== null, "get-submit");
  if (shown === null) return <Waiting />;
  // New prices do not bring bonds: only what waits for a price waits here.
  if (lacks !== null && lacks !== "price") return <Instead action="get" lacks={lacks} visit={shown} />;
  return (
    <PendingGate visit={shown}>
      <PriceGate>
        {lacks === null ? (
          <Screen back="room" intro={<Title>{copy.get.title}</Title>}>
            <GetPaper visit={shown} hold={hold} />
          </Screen>
        ) : (
          <Instead action="get" lacks={lacks} visit={shown} />
        )}
      </PriceGate>
    </PendingGate>
  );
}

/** The form itself, which is also the last of the first three steps. */
export function GetPaper({ visit, hold }: { visit: Visit; hold: ReturnType<typeof useHeld>["hold"] }) {
  const { copy, locale } = useCopy();
  const { money, exactMoney, bonds } = useFigures();
  const { client, account, statement, price } = visit;
  const send = useSend(visit);
  const t = copy.get;
  const delay = useCloseDelay();
  const most = (statement.available / CENT) * CENT;
  const choices = quickChoices(most);
  const input = useAmount(choices[1] ?? choices[0] ?? null, most);
  const { amount, choose } = input;
  // The bonds in the wallet stay there when the deposited ones are enough.
  const depositing = statement.wallet > 0n && amount > statement.ready;
  const after = statementOf(accountAfter(depositing ? accountAfter(account, "deposit", statement.wallet) : account, "mint", amount), price);
  const { state, percent, fall } = limitUse(after, { maxDebt: after.owed + after.ready });
  const share = (whole: number) => formatShare(whole * 100, locale);

  return (
    <AmountPaper
      field={
        <>
          <AmountField id="get-amount" label={t.amount} unit="dollars" input={input} hint={fill(statement.owed === 0n ? t.upToShare : t.upTo, { amount: money(most), share: formatShare(price.maxLtvBps, locale) })} above={fill(t.above, { amount: money(most) })} />
          <div role="group" aria-label={t.choices} className="grid grid-cols-3 gap-2">
            {choices.slice(0, 3).map((choice) => (
              <button
                key={choice.toString()}
                type="button"
                data-testid="get-choice"
                aria-pressed={choice === amount}
                onClick={() => choose(choice)}
                className="numeric h-11 rounded-control border border-line text-[15px] hover:bg-desk aria-pressed:border-ink aria-pressed:font-medium"
              >
                {formatWhole(choice, locale)}
              </button>
            ))}
          </div>
        </>
      }
      lines={
        <>
          <Line label={t.owe} testId="get-owe">
            {money(after.owed)}
          </Line>
          <Line label={t.cost} testId="get-cost">
            {money(COST_OF_DOLLARS)}
          </Line>
          <Line label={t.due} testId="get-due">
            {t.noDue}
          </Line>
          <Line label={t.use} testId="get-use">
            {share(percent)}
          </Line>
          <Meter percent={percent} />
        </>
      }
      note={
        <>
          {state === "near" ? <span className="mb-1.5 block text-ink" data-testid="get-near">{fill(t.near, { fall: share(fall), delay })}</span> : null}
          {state === "calm" ? <span className="mb-1.5 block" data-testid="get-distance">{fill(t.distance, { fall: share(fall), delay })}</span> : null}
          <span data-testid="get-one-step">{depositing ? fill(t.oneStep, { bonds: bonds(statement.wallet) }) : t.already}</span>
        </>
      }
      action={
        <>
          <PriceNotice />
          <ActionButton
            testId="get-submit"
            replace
            disabled={amount === 0n}
            action={() => hold(() => send({ kind: "mint", amount }, () => getDollars(client, account.address, amount, depositing)))}
          >
            {input.fault === "above" ? copy.amount.less : amount === 0n ? t.submitEmpty : fill(t.submit, { amount: exactMoney(amount) })}
          </ActionButton>
        </>
      }
    />
  );
}
