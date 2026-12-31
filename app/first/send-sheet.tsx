"use client";

import { useId, useLayoutEffect, useState } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { fill } from "@/lib/i18n";
import { accountAfter, isNetworkAddress } from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { AmountField, useAmount } from "./amount-field";
import { AmountPaper, useHeld } from "./amount-paper";
import { CENT, useFigures } from "./figures";
import { First } from "./first";
import { useHandOver } from "./instead";
import { ButtonLink, Line, Screen, Title, Waiting } from "./parts";
import { PendingGate } from "./pending";
import { useSend } from "./use-send";
import { useVisit, type Visit } from "./use-statement";

/** Dollars that the account holds, for somebody else: never more than there are, and what is owed stays owed. */
export function SendSheet() {
  const { copy } = useCopy();
  const { shown, sending, hold } = useHeld(useVisit());
  const none = shown !== null && !sending && shown.account.balances.ptsi < CENT;
  useHandOver(none, "send-submit");
  if (shown === null) return <Waiting />;
  return (
    <PendingGate visit={shown}>
      <Screen intro={<Title>{copy.send.title}</Title>}>
        <SendForm key={none ? "waiting" : "ready"} visit={shown} hold={hold} none={none} />
      </Screen>
    </PendingGate>
  );
}

function SendForm({ visit, hold, none }: { visit: Visit; hold: ReturnType<typeof useHeld>["hold"]; none: boolean }) {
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
  const missing = to === "" ? t.empty : input.text.trim() === "" ? t.emptyAmount : null;
  // In the simulation an account is any name.
  const wrong = to === "" ? null : to === account.address ? t.own : mode !== "mock" && !isNetworkAddress(to) ? t.bad : null;

  return (
    <AmountPaper
      first={
        none ? (
          <First lacks="dollars" text={t.none}>
            <ButtonLink href="/loan" look="primary" testId="first-go-loan">
              {t.toLoan}
            </ButtonLink>
          </First>
        ) : null
      }
      field={
        <>
          <Recipient value={typed} onChange={setTyped} problem={wrong} off={none} test={mode === "mock" ? (payee?.screen ?? null) : null} />
          <AmountField
            id="send-amount"
            label={copy.get.amount}
            labelled
            unit="dollars"
            input={input}
            hint={fill(t.upTo, { amount: money(most) })}
            above={fill(t.above, { amount: money(most) })}
            below={fill(t.below, { amount: money(CENT) })}
            off={none}
          />
        </>
      }
      lines={
        <>
          <Line label={t.left} testId="send-left">
            {money(accountAfter(account, "send", amount).balances.ptsi)}
          </Line>
          {statement.owed === 0n ? null : (
            <Line label={t.owe} testId="send-owe">
              {money(statement.owed)}
            </Line>
          )}
        </>
      }
      action={
        <ActionButton
          testId="send-submit"
          replace
          look={none ? "off" : "primary"}
          disabled={none || amount === 0n || to === "" || wrong !== null}
          doing={{ title: fill(copy.progress.doing.send, { amount: shortMoney(amount) }), steps: ["network"] }}
          action={() => hold(() => send({ kind: "send", amount, to }, () => client.send(account.address, to, amount)))}
        >
          {none || missing !== null || wrong !== null || amount === 0n ? copy.money.send : fill(t.submit, { amount: figures.typed.dollars(amount) })}
        </ActionButton>
      }
      help={none || missing === null ? null : <span data-testid="send-missing">{missing}</span>}
      helps={none ? [] : [t.empty, t.emptyAmount]}
      details={<p>{t.accepts}</p>}
    />
  );
}

/** Who receives. In the simulation a test address is one press away: there is nobody to ask for one. */
function Recipient({ value, onChange, problem, off, test }: { value: string; onChange: (text: string) => void; problem: string | null; off: boolean; test: string | null }) {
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
        disabled={off}
        placeholder={t.placeholder}
        value={value}
        aria-describedby={problem === null ? undefined : said}
        aria-invalid={problem === null ? undefined : true}
        onChange={(event) => onChange(event.target.value)}
        className={`code min-h-14 w-full border bg-field px-3.5 text-body placeholder:text-muted/60 focus:outline-2 focus:!-outline-offset-2 focus:outline-ink ${problem !== null ? "border-danger" : off ? "border-line" : "border-ink"}`}
      />
      {/* The line under the field is always there: what it says changes, and nothing moves. */}
      <div className="flex min-h-11 items-center text-small leading-[1.4]">
        {problem !== null ? (
          <p id={said} role="alert" data-testid="send-to-problem" className="text-danger">
            {problem}
          </p>
        ) : value === "" && test !== null && !off ? (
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
