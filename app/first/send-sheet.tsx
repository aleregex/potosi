"use client";

import { useId, useLayoutEffect, useState } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { fill } from "@/lib/i18n";
import { accountAfter, isNetworkAddress } from "@/lib/potosi";
import { AmountField, useAmount } from "./amount-field";
import { CENT, useFigures } from "./figures";
import { First } from "./first";
import { useHandOver } from "./instead";
import { OperationSteps, useHeld } from "./operation-steps";
import { ButtonLink, Line, Screen, Title, Waiting } from "./parts";
import { PendingGate } from "./pending";
import { useSend } from "./use-send";
import { useVisit, type Visit } from "./use-statement";

/** Dollars that the account holds, for somebody else: never more than there are, and what is owed stays owed. */
export function SendSheet() {
  const { shown, sending, hold } = useHeld(useVisit());
  const none = shown !== null && !sending && shown.account.balances.ptsi < CENT;
  useHandOver(none, "send-continue");
  if (shown === null) return <Waiting />;
  return (
    <PendingGate visit={shown}>
      {none ? <NoDollars /> : <SendForm visit={shown} hold={hold} />}
    </PendingGate>
  );
}

/** With nothing to send there is no form to fill in: why, and a quiet way to where dollars come from. */
function NoDollars() {
  const { copy } = useCopy();
  return (
    <Screen
      back="room"
      intro={<Title>{copy.meta.send}</Title>}
      actions={
        <>
          <ButtonLink href="/account" look="outlined" testId="send-close">
            {copy.common.close}
          </ButtonLink>
          <ButtonLink href="/loan" look="plain" testId="first-go-loan">
            {copy.send.toLoan}
          </ButtonLink>
        </>
      }
    >
      <First lacks="dollars" text={copy.send.none} />
    </Screen>
  );
}

function SendForm({ visit, hold }: { visit: Visit; hold: ReturnType<typeof useHeld>["hold"] }) {
  const { copy } = useCopy();
  const { mode, payee } = usePotosi();
  const figures = useFigures();
  const { money, shortMoney } = figures;
  const { client, account, statement } = visit;
  const send = useSend(visit);
  const t = copy.send;
  const most = (account.balances.ptsi / CENT) * CENT;
  const input = useAmount(null, most, CENT);
  const { amount } = input;
  const [typed, setTyped] = useState("");
  // The address of something already sent does not wait in the next form.
  useLayoutEffect(() => () => setTyped(""), []);
  const to = typed.trim();
  // In the simulation an account is any name.
  const wrong = to === "" ? null : to === account.address ? t.own : mode !== "mock" && !isNetworkAddress(to) ? t.bad : null;

  const left = (
    <Line label={t.left} testId="send-left">
      {money(accountAfter(account, "send", amount).balances.ptsi)}
    </Line>
  );
  return (
    <OperationSteps
      name="send"
      questions={[
        {
          title: t.title,
          field: <Recipient value={typed} onChange={setTyped} problem={wrong} test={mode === "mock" ? (payee?.screen ?? null) : null} />,
          help: to === "" ? <span data-testid="send-missing">{t.empty}</span> : null,
          ready: to !== "" && wrong === null,
        },
        {
          title: t.howMuch,
          field: (
            <AmountField
              id="send-amount"
              label={copy.get.amount}
              unit="dollars"
              input={input}
              hint={fill(t.upTo, { amount: money(most) })}
              above={fill(t.above, { amount: money(most) })}
              below={fill(t.below, { amount: money(CENT) })}
            />
          ),
          result: left,
          ready: amount > 0n,
          cannot: input.fault === "above" ? copy.amount.less : input.fault === "below" ? copy.amount.more : copy.get.submitEmpty,
        },
      ]}
      summary={
        <>
          <Line label={t.you} testId="send-pay">
            {figures.typed.dollars(amount)}
          </Line>
          {/* Whole: it is what gets signed, and there is no way back from a wrong one. */}
          <div className="flex items-baseline justify-between gap-6 text-body">
            <span className="text-muted">{copy.receipt.toWhom}</span>
            <span data-testid="send-whom" className="code min-w-0 break-all text-right font-medium">
              {to}
            </span>
          </div>
          {left}
          {statement.owed === 0n ? null : (
            <Line label={t.owe} testId="send-owe">
              {money(statement.owed)}
            </Line>
          )}
        </>
      }
      note={t.accepts}
      doing={{ title: fill(copy.progress.doing.send, { amount: shortMoney(amount) }), steps: ["network"] }}
      action={() => hold(() => send({ kind: "send", amount, to }, () => client.send(account.address, to, amount)))}
    />
  );
}

/** Who receives. In the simulation a test address is one press away: there is nobody to ask for one. */
function Recipient({ value, onChange, problem, test }: { value: string; onChange: (text: string) => void; problem: string | null; test: string | null }) {
  const { copy } = useCopy();
  const said = useId();
  const t = copy.send;
  return (
    <div className="flex flex-col">
      <label htmlFor="send-to" className="mb-2 text-small font-medium">
        {t.to}
      </label>
      <input
        id="send-to"
        data-testid="send-to"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        placeholder={t.placeholder}
        value={value}
        aria-describedby={problem === null ? undefined : said}
        aria-invalid={problem === null ? undefined : true}
        onChange={(event) => onChange(event.target.value)}
        className={`code min-h-14 w-full border bg-field px-3.5 text-body placeholder:text-muted/60 focus:outline-2 focus:!-outline-offset-2 focus:outline-ink ${problem !== null ? "border-danger" : "border-ink"}`}
      />
      {/* The line under the field is always there: what it says changes, and nothing moves. */}
      <div className="flex min-h-11 items-center text-small leading-[1.4]">
        {problem !== null ? (
          <p id={said} role="alert" data-testid="send-to-problem" className="text-danger">
            {problem}
          </p>
        ) : value === "" && test !== null ? (
          <button
            type="button"
            data-testid="send-test"
            onClick={() => {
              onChange(test);
              // The link goes away with the press: the keyboard goes on from the field.
              document.getElementById("send-to")?.focus();
            }}
            className="min-h-11 font-medium text-muted hover:text-ink"
          >
            {t.test}
          </button>
        ) : null}
      </div>
    </div>
  );
}
