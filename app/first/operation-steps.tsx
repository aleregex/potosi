"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { ActionButton, OneProblem } from "./action-button";
import { BUTTON, BUTTON_OFF, BUTTON_SHAPE } from "./button-look";
import { Document, Main, Rows, Screen, SheetFoot, Title } from "./parts";
import { Approval, type Doing, type StepName } from "./progress";
import { StepBack } from "./shell";
import { StepsAhead } from "./steps-ahead";
import type { Visit } from "./use-statement";

/** For so long the button of the last step takes no press: the second tap of a double one on Continue would land on it. */
const SETTLE_MS = 300;

/** One thing that is asked before the summary: an address, an amount. */
interface Question {
  title?: string;
  field: ReactNode;
  /** One line at most: what is received, or what is left. */
  result?: ReactNode;
  ready: boolean;
  /** Told when Continue is pressed and cannot go on yet: the field says why. */
  onBlocked?: () => void;
  /** What the button says while it cannot go on, where that helps. */
  cannot?: string;
}

interface Operation {
  /** Its name in the test ids: `<name>-continue` goes on, and `<name>-submit` is the one press that sends. */
  name: string;
  /** The faucet of what is missing, in the place of the first Continue. The form around it is the same as ever. */
  faucet?: ReactNode;
  questions: readonly Question[];
  /** What the press is about: the one strong figure of the summary. */
  main: { label: string; value: string; testId: string };
  /** Everything else that it does, line by line. */
  summary: ReactNode;
  /** One short line at most, and only when it may change somebody's mind. */
  note?: ReactNode;
  /** Over every step. */
  notice?: ReactNode;
  doing: Doing;
  action: (step: (at: StepName) => void) => Promise<string>;
  explain?: (error: unknown, text: string) => string;
  /** Inside a screen that has a title of its own. */
  bare?: boolean;
  /** Where the first step goes back to, when something was asked before it. */
  onBack?: () => void;
}

/**
 * Every form of the app, one step at a time in one place: what is asked, and then
 * what will happen with the one button that sends it. Continue sends nothing.
 */
export function OperationSteps({ name, faucet, questions, main, summary, note, notice, doing, action, explain, bare = false, onBack }: Operation) {
  const { copy } = useCopy();
  // `moved`: a press led to this step, and not the screen coming back.
  const [{ at, moved }, setStep] = useState({ at: 0, moved: false });
  const box = useRef<HTMLDivElement>(null);
  // Next.js keeps a screen that was left: the next visit starts at the first step.
  useLayoutEffect(() => () => setStep({ at: 0, moved: false }), []);
  // The button that was pressed is gone: the keyboard and the reading go on from the new step.
  useEffect(() => {
    if (moved) box.current?.focus();
  }, [at, moved]);
  const go = (to: number) => setStep({ at: to, moved: true });

  const back = at === 0 ? onBack : () => go(at - 1);
  const question = questions[at] as Question | undefined;
  const last = question === undefined;
  const t = copy.steps;
  const title = question?.title ?? (last ? t.confirmTitle : "");
  const blocked = questions.find(({ ready }) => !ready);
  const body = (
    <>
    {/* It stays through the steps: what it asks for is asked once. */}
    {notice}
    <div ref={box} key={at} role="group" aria-label={title || undefined} tabIndex={-1} data-testid="operation-step" data-step={last ? "confirm" : at + 1} className={`!outline-none ${at === 0 ? "" : "motion-safe:animate-appear"}`}>
      <Document gap="gap-6" flat>
        {last && bare ? (
          <div className="flex items-center gap-1">
            {back === undefined ? null : <StepBack onBack={back} />}
            <h2 className="font-serif text-head font-semibold">{title}</h2>
          </div>
        ) : null}
        {question?.field}
        {last || question?.result ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-6" aria-live="polite" data-testid="lines">
              {last ? (
                <Main label={main.label} testId={main.testId}>
                  {main.value}
                </Main>
              ) : null}
              {last ? <Rows>{summary}</Rows> : <div className="border-t border-line pt-4">{question?.result}</div>}
            </div>
            {last ? <StepsAhead steps={doing.steps} /> : null}
            {last && note ? <p className="text-small leading-[1.4] text-muted">{note}</p> : null}
          </div>
        ) : null}
        <SheetFoot>
          {question === undefined ? (
            <Confirm name={name} says={`${doing.title} ${main.value}`} doing={doing} action={action} explain={explain} disabled={blocked !== undefined}>
              {blocked?.cannot ?? t.confirm}
            </Confirm>
          ) : at === 0 && faucet ? (
            faucet
          ) : (
            <>
              <button
                type="button"
                data-testid={`${name}-continue`}
                aria-disabled={!question.ready || undefined}
                onClick={() => (question.ready ? go(at + 1) : question.onBlocked?.())}
                className={`${BUTTON_SHAPE} ${BUTTON.primary} aria-disabled:cursor-default ${question.ready ? "" : BUTTON_OFF}`}
              >
                {(question.ready ? undefined : question.cannot) ?? t.next}
              </button>
            </>
          )}
        </SheetFoot>
      </Document>
    </div>
    </>
  );
  return bare ? (
    body
  ) : (
    <Screen back="room" intro={<Title onBack={back}>{title}</Title>}>
      {body}
    </Screen>
  );
}

function Confirm({ name, says, children, ...button }: { name: string; says: string; children: ReactNode; disabled: boolean } & Pick<Operation, "doing" | "action" | "explain">) {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(true), SETTLE_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <>
      <Approval count={button.doing.steps.length} />
      <div className={settled ? undefined : "pointer-events-none"}>
        <OneProblem>
          <ActionButton testId={`${name}-submit`} replace confirmed={says} {...button}>
            {children}
          </ActionButton>
        </OneProblem>
      </div>
    </>
  );
}

/**
 * The visit a form shows. While its operation runs the account already changes
 * under it, and the form stays as it was sent until the next screen is there.
 */
export function useHeld<T extends Visit = Visit>(visit: T | null): { shown: T | null; sending: boolean; hold: (act: () => Promise<string>) => Promise<string> } {
  const [held, setHeld] = useState<T | null>(null);
  // Next.js keeps the screen after it is left: the next visit starts with the account as it is then.
  useLayoutEffect(() => () => setHeld(null), []);
  return {
    shown: held ?? visit,
    sending: held !== null,
    hold: async (act) => {
      setHeld(visit);
      try {
        return await act();
      } catch (error) {
        setHeld(null);
        throw error;
      }
    },
  };
}
