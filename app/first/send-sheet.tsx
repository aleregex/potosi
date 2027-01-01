"use client";

import { useId, useLayoutEffect, useState } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { fill } from "@/lib/i18n";
import { MEMO_MAX, accountAfter, isNetworkAddress } from "@/lib/potosi";
import { AmountField, useAmount } from "./amount-field";
import { CENT, useFigures } from "./figures";
import { OperationSteps, useHeld } from "./operation-steps";
import { Line, Waiting } from "./parts";
import { PendingGate } from "./pending";
import { useGo } from "./sheet";
import { useSend } from "./use-send";
import { useVisit, type Visit } from "./use-statement";

/** Dollars that the account holds, for somebody else: never more than there are, and what is owed stays owed. */
export function SendSheet() {
  const { shown, hold } = useHeld(useVisit());
  if (shown === null) return <Waiting />;
  return (
    <PendingGate visit={shown}>
      <SendForm visit={shown} hold={hold} />
    </PendingGate>
  );
}

function SendForm({ visit, hold }: { visit: Visit; hold: ReturnType<typeof useHeld>["hold"] }) {
  const { copy } = useCopy();
  const { mode, payee } = usePotosi();
  const figures = useFigures();
  const { money, shortMoney } = figures;
  const { client, account, statement } = visit;
  const leaveTo = useGo();
  const send = useSend(visit);
  const t = copy.send;
  const most = (account.balances.ptsi / CENT) * CENT;
  const input = useAmount(null, most, CENT);
  const { amount } = input;
  const [typed, setTyped] = useState("");
  const [written, setWritten] = useState("");
  const memo = written.trim();
  /** Continue was pressed, or the field left: until then nothing is said of what is typed. */
  const [tried, setTried] = useState(false);
  // The address of something already sent does not wait in the next form.
  useLayoutEffect(
    () => () => {
      setTyped("");
      setWritten("");
      setTried(false);
    },
    [],
  );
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
      onBack={() => leaveTo("/send")}
      questions={[
        {
          title: t.title,
          field: (
            <div className="flex flex-col gap-2">
              <Recipient
                value={typed}
                onChange={(text) => {
                  setTyped(text);
                  setTried(false);
                }}
                onLeave={() => setTried(to !== "")}
                problem={!tried ? null : to === "" ? t.empty : wrong}
                test={mode === "mock" ? (payee?.screen ?? null) : null}
              />
              <MemoField value={written} onChange={setWritten} />
            </div>
          ),
          onBlocked: () => setTried(true),
          ready: to !== "" && wrong === null,
        },
        {
          title: t.title,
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
          cannot: most === 0n ? undefined : input.fault === "above" ? copy.amount.less : input.fault === "below" ? copy.amount.more : copy.get.submitEmpty,
        },
      ]}
      main={{ label: t.you, value: figures.typed.dollars(amount), testId: "send-pay" }}
      summary={
        <>
          {/* Whole: it is what gets signed, and there is no way back from a wrong one. */}
          <div className="flex items-baseline justify-between gap-6 text-body">
            <span className="text-muted">{copy.receipt.toWhom}</span>
            <span data-testid="send-whom" className="code min-w-0 break-all text-right font-medium">
              {to}
            </span>
          </div>
          {memo === "" ? null : (
            <Line label={copy.receipt.memo} testId="send-memo-said" figure="min-w-0 !whitespace-normal break-words font-sans font-medium">
              {memo}
            </Line>
          )}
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
      action={() => hold(() => send({ kind: "send", amount, to, memo }, () => client.send(account.address, to, amount)))}
    />
  );
}

/** Words for the account itself: they stay in this browser, and never go with the dollars. */
function MemoField({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  const { copy } = useCopy();
  const said = useId();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="send-memo" className="text-small font-medium">
        {copy.receipt.memo} <span className="font-normal text-muted">({copy.send.optional})</span>
      </label>
      <input
        id="send-memo"
        data-testid="send-memo"
        autoComplete="off"
        maxLength={MEMO_MAX}
        value={value}
        aria-describedby={said}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-12 w-full border border-ink bg-field px-3.5 text-body focus:outline-2 focus:!-outline-offset-2 focus:outline-ink"
      />
      <p id={said} className="text-small leading-[1.4] text-muted">
        {copy.send.memoNote}
      </p>
    </div>
  );
}

/** Who receives. In the simulation a test address is one press away: there is nobody to ask for one. */
function Recipient({ value, onChange, onLeave, problem, test }: { value: string; onChange: (text: string) => void; onLeave: () => void; problem: string | null; test: string | null }) {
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
        onBlur={onLeave}
        className={`code min-h-12 w-full border bg-field px-3.5 text-body placeholder:text-muted/60 focus:outline-2 focus:!-outline-offset-2 focus:outline-ink ${problem !== null ? "border-danger" : "border-ink"}`}
      />
      {/* The line under the field is always there: what it says changes, and nothing moves. */}
      <div className="flex min-h-5 flex-wrap items-center gap-x-4 text-small leading-[1.4]">
        {problem !== null ? (
          <p id={said} role="alert" data-testid="send-to-problem" className="text-danger">
            {problem}
          </p>
        ) : null}
        {value === "" && test !== null ? (
          <button
            type="button"
            data-testid="send-test"
            onClick={() => {
              onChange(test);
              // The link goes away with the press: the keyboard goes on from the field.
              document.getElementById("send-to")?.focus();
            }}
            className="-my-2 min-h-9 font-medium text-muted hover:text-ink"
          >
            {t.test}
          </button>
        ) : null}
      </div>
    </div>
  );
}
