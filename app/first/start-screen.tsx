"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { fill } from "@/lib/i18n";
import { formatYearlyRate, growthOver, moveBonds } from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { useHeld } from "./amount-paper";
import { CENT, useFigures } from "./figures";
import { GetPaper } from "./get-screen";
import { BuyLink } from "./buy-screen";
import { Document, Lead, Line, Note, Screen, Title, Waiting } from "./parts";
import { PendingGate } from "./pending";
import { useCovered } from "./progress";
import { PriceNotice } from "./price-refresh";
import { TestBondsButton, useBondSource } from "./test-bonds";
import { useSend } from "./use-send";
import { useVisit, type Visit } from "./use-statement";

type Step = 0 | 1 | 2;

/** The step an account is at. It is read from the account, so a reload or another tab goes on where it was. */
const stepOf = ({ statement: { bonds, kept } }: Visit): Step => (bonds === 0n ? 0 : kept === 0n ? 1 : 2);

/** The first time: three screens with one button each, from no bonds to dollars. Who already owes dollars is past them. */
export function StartScreen() {
  const [taking, setTaking] = useState(false);
  useLayoutEffect(() => () => setTaking(false), []);
  const { shown, hold } = useHeld(useVisit(({ statement }) => (statement.owed > 0n && !taking ? "/account" : null)));
  if (shown === null) return <Waiting />;
  return (
    <PendingGate visit={shown} stay>
      <Steps
        visit={shown}
        holdLast={async (act) => {
          setTaking(true);
          try {
            return await hold(act);
          } catch (error) {
            setTaking(false);
            throw error;
          }
        }}
      />
    </PendingGate>
  );
}

function Steps({ visit, holdLast }: { visit: Visit; holdLast: ReturnType<typeof useHeld>["hold"] }) {
  const step = stepOf(visit);
  // What there was before the button of this step was pressed: the next step tells it.
  const [before, setBefore] = useState<{ step: Step; bonds: bigint } | null>(null);
  const had = before !== null && before.step === step - 1 ? before.bonds : null;

  // The button that was pressed is gone with its step: reading goes on from the new headline.
  const heading = useRef<HTMLDivElement>(null);
  const last = useRef(step);
  // The operation is still over the page: the headline waits for it to go.
  const covered = useCovered();
  useEffect(() => {
    if (covered || last.current === step) return;
    last.current = step;
    heading.current?.focus();
  }, [step, covered]);

  const props = { visit, had, head: (title: string) => <Head step={step} title={title} ref={heading} /> };
  if (step === 0) return <Receive {...props} onAsk={() => setBefore({ step, bonds: 0n })} />;
  if (step === 1) return <Keep {...props} onAsk={() => setBefore({ step, bonds: visit.statement.kept })} />;
  return <Take {...props} hold={holdLast} />;
}

interface StepProps {
  visit: Visit;
  had: bigint | null;
  head: (title: string) => ReactNode;
}

/** Where one is: the three names with the current one marked, and the headline. */
function Head({ step, title, ref }: { step: Step; title: string; ref: React.Ref<HTMLDivElement> }) {
  const { copy } = useCopy();
  const t = copy.start;
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between pb-2 text-small">
          <p className="font-medium" data-testid="start-step">
            {fill(t.step, { step: step + 1, total: t.steps.length })}
          </p>
          <Link href="/account" className="-my-3 inline-flex min-h-11 items-center border border-edge bg-surface px-3 font-medium hover:bg-desk" data-testid="start-skip">
            {t.skip}
          </Link>
        </div>
        <ol className="grid grid-cols-3 gap-1.5 text-note">
          {t.steps.map((name, index) => (
            <li key={name} aria-current={index === step ? "step" : undefined} className={`flex flex-col gap-1 border-t-4 pt-1.5 ${index <= step ? "border-ink" : "border-line text-muted"} ${index === step ? "font-medium" : ""}`}>
              {name}
            </li>
          ))}
        </ol>
      </div>
      <div ref={ref} tabIndex={-1} className="outline-none">
        <Title>{title}</Title>
      </div>
    </>
  );
}

/** A figure that just changed: what it was and what it is. */
function Change({ from, to, label, testId }: { from: string | null; to: string; label: string; testId: string }) {
  const { copy } = useCopy();
  return (
    <div className="flex items-end justify-between gap-3" data-testid={testId}>
      {from === null ? null : (
        <p className="text-body text-muted">
          <span className="block text-small">{copy.start.before}</span>
          <span className="numeric whitespace-nowrap">{from}</span>
        </p>
      )}
      <p className={from === null ? "" : "text-right"}>
        <span className="block text-small text-muted">{from === null ? label : copy.start.now}</span>
        <span className="numeric whitespace-nowrap text-[28px] font-medium leading-[1.15]">{to}</span>
      </p>
    </div>
  );
}

function Receive({ visit: { statement }, head, onAsk }: StepProps & { onAsk: () => void }) {
  const { copy } = useCopy();
  const { bonds } = useFigures();
  const source = useBondSource(null);
  const t = copy.start.receive;
  return (
    <Screen
      intro={
        <>
          {head(t.title)}
          <Lead>{source.faucet ? t.text : source.text}</Lead>
        </>
      }
    >
      <Document gap="gap-3">
        <Line label={t.have} testId="start-have">
          {bonds(statement.bonds)}
        </Line>
        {source.faucet ? <TestBondsButton statement={statement} look="primary" onAsk={onAsk} /> : null}
        <BuyLink />
      </Document>
    </Screen>
  );
}

function Keep({ visit, had, head, onAsk }: StepProps & { onAsk: () => void }) {
  const { copy, locale } = useCopy();
  const { money, bonds, exactBonds } = useFigures();
  const { client, account, statement, price } = visit;
  const send = useSend(visit);
  const t = copy.start.keep;
  const { pollar } = usePotosi();
  return (
    <Screen
      intro={
        <>
          {head(fill(t.title, { bonds: bonds(statement.bonds) }))}
          <Lead>{pollar?.active && pollar.active !== "wallet" ? t.managed : t.text}</Lead>
        </>
      }
    >
      <Document gap="gap-3">
        <Change from={had === null ? null : bonds(had)} to={bonds(statement.bonds)} label={t.have} testId="start-change" />
        <Line label={t.worth} testId="start-worth">
          {money(statement.value)}
        </Line>
        <Line label={fill(t.earn, { rate: formatYearlyRate(price.accrual.ratePerDay, locale) })} testId="start-earn" figure="font-medium text-positive">
          +{money(growthOver(statement.value, price.accrual, 365))}
        </Line>
        <ActionButton
          testId="deposit-submit"
          doing={{ title: fill(copy.progress.doing.deposit, { bonds: bonds(statement.wallet) }), steps: ["network"] }}
          action={async () => {
            onAsk();
            // The next step takes the place of this one by itself.
            await send({ kind: "deposit", amount: statement.wallet }, () => moveBonds(client, account.address, "deposit", statement.wallet));
          }}
        >
          {fill(t.submit, { bonds: exactBonds(statement.wallet) })}
        </ActionButton>
      </Document>
      <Note>{t.free}</Note>
    </Screen>
  );
}

function Take({ visit, had, head, hold }: StepProps & { hold: ReturnType<typeof useHeld>["hold"] }) {
  const { copy } = useCopy();
  const { bonds } = useFigures();
  const { statement } = visit;
  const t = copy.start.take;
  return (
    <Screen
      intro={
        <>
          {head(t.title)}
          <Lead>{t.text}</Lead>
          {had === null ? null : (
            <p className="text-body" data-testid="start-change">
              {t.kept}: <span className="numeric text-muted">{bonds(had)}</span> → <span className="numeric font-medium">{bonds(statement.kept)}</span>
            </p>
          )}
        </>
      }
    >
      {statement.available < CENT ? (
        <>
          <PriceNotice at="form" />
          <p className="text-body" data-testid="not-now">
            {copy.account.notNow.price}
          </p>
        </>
      ) : (
        <GetPaper visit={visit} hold={hold} />
      )}
    </Screen>
  );
}
