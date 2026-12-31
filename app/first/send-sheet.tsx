"use client";

import { useId, useLayoutEffect, useState } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { fill } from "@/lib/i18n";
import { COST_OF_DOLLARS, accountAfter, formatShare, isNetworkAddress, limitUse, payDollars, statementOf, type Missing } from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { AmountField, useAmount } from "./amount-field";
import { AmountPaper, useHeld } from "./amount-paper";
import { CENT, useCloseDelay, useFigures } from "./figures";
import { FirstFor } from "./first";
import { useHandOver } from "./instead";
import { missingOf } from "./missing";
import { Line, Screen, Title, Waiting } from "./parts";
import { PendingGate } from "./pending";
import type { StepName } from "./progress";
import { StepsAhead } from "./steps-ahead";
import { useSend } from "./use-send";
import { useVisit, type Visit } from "./use-statement";

/**
 * Dollars for somebody else. The vault lends them against the account's bonds and
 * delivers them to the address, so they are owed here and the dollars that the
 * account holds stay: the form says so.
 */
export function SendSheet() {
  const { copy } = useCopy();
  const { shown, sending, hold } = useHeld(useVisit());
  // It is lent the same way as what one borrows, so it lacks the same.
  const lacks = shown === null || sending ? null : missingOf(shown).get;
  useHandOver(lacks !== null, "send-submit");
  if (shown === null) return <Waiting />;
  return (
    <PendingGate visit={shown}>
      <Screen intro={<Title>{copy.send.title}</Title>}>
        <SendForm key={lacks === null ? "ready" : "waiting"} visit={shown} hold={hold} lacks={lacks} />
      </Screen>
    </PendingGate>
  );
}

function SendForm({ visit, hold, lacks }: { visit: Visit; hold: ReturnType<typeof useHeld>["hold"]; lacks: Missing | null }) {
  const { copy, locale } = useCopy();
  const { mode, payee } = usePotosi();
  const { money, exactMoney, shortMoney } = useFigures();
  const { client, account, statement, price } = visit;
  const send = useSend(visit);
  const delay = useCloseDelay();
  const t = copy.send;
  const off = lacks !== null;
  const most = off ? 0n : (statement.available / CENT) * CENT;
  const input = useAmount(null, most, CENT);
  const { amount } = input;
  const [typed, setTyped] = useState("");
  // The address of something already sent does not wait in the next form.
  useLayoutEffect(() => () => setTyped(""), []);
  const to = typed.trim();
  // In the simulation an account is any name.
  const wrong = to === "" ? null : to === account.address ? t.own : mode !== "mock" && !isNetworkAddress(to) ? t.bad : null;
  const depositing = statement.wallet > 0n && amount > statement.ready;
  const steps: StepName[] = depositing ? ["deposit", "pay"] : ["pay"];
  const after = statementOf(accountAfter(depositing ? accountAfter(account, "deposit", statement.wallet) : account, "pay", amount), price);
  const { state, fall } = limitUse(after, { maxDebt: after.owed + after.ready });
  const near = state === "near" || state === "over";

  return (
    <AmountPaper
      first={off ? <FirstFor action="get" lacks={lacks} visit={visit} /> : null}
      field={
        <>
          <Recipient value={typed} onChange={setTyped} problem={wrong} off={off} test={payee?.screen ?? null} />
          <AmountField
            id="send-amount"
            label={copy.get.amount}
            unit="dollars"
            input={input}
            hint={fill(t.upTo, { amount: money(most) })}
            above={fill(t.above, { amount: money(most) })}
            below={fill(t.below, { amount: money(CENT) })}
            off={off}
          />
        </>
      }
      lines={
        <>
          <Line label={copy.get.owe} testId="send-owe">
            {money(after.owed)}
          </Line>
          <Line label={copy.get.cost} testId="send-cost">
            {money(COST_OF_DOLLARS)}
          </Line>
        </>
      }
      before={off ? null : <StepsAhead steps={steps} />}
      action={
        <ActionButton
          testId="send-submit"
          replace
          look={off ? "off" : "primary"}
          disabled={off || amount === 0n || to === "" || wrong !== null}
          doing={{ title: fill(copy.progress.doing.send, { amount: shortMoney(amount) }), steps }}
          action={(step) =>
            hold(() =>
              send({ kind: "send", amount }, (last) => {
                const told: Parameters<typeof payDollars>[0] = {
                  balances: (address) => client.balances(address),
                  submit: (operation) => {
                    const isLast = operation.kind !== "deposit";
                    if (isLast) last();
                    step(isLast ? "pay" : "deposit");
                    return client.submit(operation);
                  },
                };
                return payDollars(told, account.address, to, amount, depositing);
              }),
            )
          }
        >
          {off ? copy.meta.send : to === "" || wrong !== null ? t.empty : input.fault === "above" ? copy.amount.less : input.fault === "below" ? copy.amount.more : amount === 0n ? copy.get.submitEmpty : fill(t.submit, { amount: exactMoney(amount) })}
        </ActionButton>
      }
      help={off ? null : near ? <span className="text-ink" data-testid="send-near">{fill(copy.get.near, { fall: formatShare(fall * 100, locale), delay })}</span> : <span data-testid="send-lent">{account.balances.ptsi > 0n ? `${t.lent} ${fill(t.stay, { held: money(account.balances.ptsi) })}` : t.lent}</span>}
      signatures={off ? 0 : steps.length}
      details={
        <>
          {near ? <p>{t.lent}</p> : null}
          <p>{t.accepts}</p>
          <p>{copy.get.already}</p>
        </>
      }
    />
  );
}

/** Who receives. While it is empty, a test address is one press away: another person's is not always at hand. */
function Recipient({ value, onChange, problem, off, test }: { value: string; onChange: (text: string) => void; problem: string | null; off: boolean; test: string | null }) {
  const { copy } = useCopy();
  const said = useId();
  const t = copy.send;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="send-to" className="text-small font-medium">
        {t.to}
      </label>
      <div className={`flex min-h-14 items-center gap-2 border bg-field pl-3.5 pr-2 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink ${problem !== null ? "border-danger" : off ? "border-line" : "border-ink"}`}>
        <input
          id="send-to"
          data-testid="send-to"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          disabled={off}
          placeholder={t.placeholder}
          value={value}
          aria-describedby={problem === null ? undefined : said}
          aria-invalid={problem === null ? undefined : true}
          onChange={(event) => onChange(event.target.value)}
          className="code w-0 min-w-0 flex-1 border-0 bg-transparent text-body !outline-none placeholder:text-muted/60"
        />
        {value === "" && test !== null ? (
          <button type="button" data-testid="send-test" disabled={off} onClick={() => onChange(test)} className="min-h-11 shrink-0 border border-edge px-3 text-small font-medium hover:bg-desk disabled:border-line disabled:text-muted">
            {t.test}
          </button>
        ) : null}
      </div>
      {problem === null ? null : (
        <p id={said} role="alert" data-testid="send-to-problem" className="text-small leading-[1.4] text-danger">
          {problem}
        </p>
      )}
    </div>
  );
}
