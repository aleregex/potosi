"use client";

import { useCopy } from "@/app/copy";
import { fill } from "@/lib/i18n";
import { COST_OF_DOLLARS, accountAfter, formatShare, getDollars, limitUse, proposedAmount, statementOf, type Missing } from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { AmountField, useAmount } from "./amount-field";
import { AmountPaper, useHeld } from "./amount-paper";
import { CENT, useCloseDelay, useFigures } from "./figures";
import { FirstFor } from "./first";
import { Instead, useHandOver } from "./instead";
import { missingOf } from "./missing";
import { Line, Screen, Title, Waiting } from "./parts";
import { PendingGate } from "./pending";
import type { StepName } from "./progress";
import { PriceGate, PriceNotice } from "./price-refresh";
import { useInSheet } from "./sheet";
import { StepsAhead } from "./steps-ahead";
import { useSend } from "./use-send";
import { useVisit, type Visit } from "./use-statement";

/**
 * Borrowing: how much, against every bond of the account, and what that means, before anything is sent. Bonds that are not set aside yet are, as a first step that the form names. With
 * nothing to take, a sheet shows the same form with what is missing over it,
 * and the address of its own says what to do instead.
 */
export function GetScreen() {
  const { copy } = useCopy();
  const inSheet = useInSheet() !== null;
  const { shown, sending, hold } = useHeld(useVisit());
  const lacks = shown === null || sending ? null : missingOf(shown).get;
  useHandOver(lacks !== null, "get-submit");
  if (shown === null) return <Waiting />;
  const form = (
    <Screen back="room" intro={<Title>{copy.get.title}</Title>}>
      <GetPaper key={lacks === null ? "ready" : "waiting"} visit={shown} hold={hold} lacks={lacks} />
    </Screen>
  );
  if (lacks !== null && inSheet) return <PendingGate visit={shown}>{form}</PendingGate>;
  // New prices do not bring bonds: only what waits for a price waits here.
  if (lacks !== null && lacks !== "price") return <Instead action="get" lacks={lacks} visit={shown} />;
  return (
    <PendingGate visit={shown}>
      <PriceGate>{lacks === null ? form : <Instead action="get" lacks={lacks} visit={shown} />}</PriceGate>
    </PendingGate>
  );
}

/** The form itself, which is also the last of the first three steps. */
export function GetPaper({ visit, hold, lacks = null }: { visit: Visit; hold: ReturnType<typeof useHeld>["hold"]; lacks?: Missing | null }) {
  const { copy, locale } = useCopy();
  const { money, typed, shortMoney, bonds } = useFigures();
  const { client, account, statement, price } = visit;
  const send = useSend(visit);
  const t = copy.get;
  const delay = useCloseDelay();
  const off = lacks !== null;
  const most = off ? 0n : (statement.available / CENT) * CENT;
  const input = useAmount(off ? null : proposedAmount(most), most, CENT);
  const { amount } = input;
  // The bonds in the wallet stay there when the deposited ones are enough.
  const depositing = statement.wallet > 0n && (amount === 0n ? 1n : amount) > statement.ready;
  const mayTakeTwo = !off && statement.wallet > 0n && most > statement.ready;
  const steps: StepName[] = depositing ? ["deposit", "mint"] : ["mint"];
  const after = statementOf(accountAfter(depositing ? accountAfter(account, "deposit", statement.wallet) : account, "mint", amount), price);
  const use = (what: typeof after) => limitUse(what, { maxDebt: what.owed + what.ready });
  const { state, percent, fall } = use(after);
  const near = state === "near" || state === "over";
  const share = (whole: number) => formatShare(whole * 100, locale);
  const oneStepText = fill(t.oneStep, { bonds: bonds(statement.wallet) });
  const nearText = fill(t.near, { fall: share(fall), delay });
  const oneStep = <span data-testid="get-one-step">{depositing ? oneStepText : t.already}</span>;

  return (
    <AmountPaper
      first={off ? <FirstFor action="get" lacks={lacks} visit={visit} /> : null}
      field={
        <AmountField
          id="get-amount"
          label={t.amount}
          unit="dollars"
          input={input}
          hint={fill(t.upTo, { amount: money(most) })}
          above={fill(t.above, { amount: money(most) })}
          below={fill(t.below, { amount: money(CENT) })}
          off={off}
          // The bar is the limit: what is owed already takes its part of it.
          track={{ before: statement.owed === 0n ? 0 : limitUse(statement, { maxDebt: statement.owed + statement.available }).percent, near }}
        />
      }
      lines={
        <>
          <Line label={t.owe} testId="get-owe">
            {money(after.owed)}
          </Line>
          <Line label={t.cost}>
            <span data-testid="get-cost">{money(COST_OF_DOLLARS)}</span>
            {" · "}
            <span data-testid="get-due" className="font-sans">{t.noDue}</span>
          </Line>
          <Line label={t.use} testId="get-use">
            {state === "paused" ? "—" : share(percent)}
          </Line>
        </>
      }
      before={off ? null : <StepsAhead steps={steps} reserve={mayTakeTwo} />}
      action={
        <>
          <PriceNotice at="form" />
          <ActionButton
            testId="get-submit"
            replace
            look={off ? "off" : "primary"}
            disabled={off || amount === 0n}
            doing={{ title: fill(copy.progress.doing.get, { amount: shortMoney(amount) }), steps }}
            action={(step) =>
              hold(() =>
                send({ kind: "mint", amount }, (last) => {
                  // The same two operations as always, each told as it starts.
                  const told: Parameters<typeof getDollars>[0] = {
                    balances: (address) => client.balances(address),
                    submit: (operation) => {
                      if (operation.kind !== "deposit") last();
                      step(operation.kind === "deposit" ? "deposit" : "mint");
                      return client.submit(operation);
                    },
                  };
                  return getDollars(told, account.address, amount, depositing);
                }),
              )
            }
          >
            {off ? copy.account.actions.get : input.fault === "above" ? copy.amount.less : input.fault === "below" ? copy.amount.more : amount === 0n ? t.submitEmpty : fill(t.submit, { amount: typed.dollars(amount) })}
          </ActionButton>
        </>
      }
      // What puts the bonds at stake comes first, then what else the press does.
      help={off ? null : near ? <span className="text-ink" data-testid="get-near">{nearText}</span> : oneStep}
      helps={off ? [] : [nearText, ...(statement.wallet > 0n ? [oneStepText] : [])]}
      signatures={off ? 0 : steps.length}
      mayTakeTwo={mayTakeTwo}
      details={
        <>
          {!off && !near ? null : <p>{oneStep}</p>}
          {state === "calm" ? <p data-testid="get-distance">{fill(t.distance, { fall: share(fall), delay })}</p> : null}
          {price.maxLtvBps > 0 ? <p data-testid="get-limit">{fill(copy.account.limit.what, { share: formatShare(price.maxLtvBps, locale) })}</p> : null}
        </>
      }
    />
  );
}
