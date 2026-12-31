"use client";

import { createContext, startTransition, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { Working } from "@/app/ui/icons";
import { agree, agreementEnds } from "./agreed";
import { BANNER, BANNER_BUTTON, BUTTON, BUTTON_OFF, BUTTON_SHAPE, failureText } from "./button-look";
import { STILL_WORKING_MS, useProgressHere, type Doing, type StepName } from "./progress";
import { useGo, useInSheet } from "./sheet";

export { STILL_WORKING_MS };

export { BANNER, BANNER_BUTTON, BUTTON, BUTTON_SHAPE, failureText };

interface Problems {
  shown: { testId: string; text: string } | null;
  show: (problem: Problems["shown"]) => void;
  /** Which press is the newest: an older one that fails later has nothing to say any more. */
  newest: { current: number };
}

function useProblems(): Problems {
  const [shown, show] = useState<Problems["shown"]>(null);
  const newest = useRef(0);
  return { shown, show, newest };
}

const ProblemsContext = createContext<Problems | null>(null);

/** The buttons inside share one place for a failure: a new press, of any of them, clears it. */
export function OneProblem({ children }: { children: ReactNode }) {
  return <ProblemsContext.Provider value={useProblems()}>{children}</ProblemsContext.Provider>;
}

/**
 * The button of the first screens. It answers at once, takes one press at a
 * time, says when something takes long, and explains a failure in one sentence
 * with the same button as the way to try again. `action` may return the
 * address to go to next, and `explain` may say more about a failure.
 *
 * With `doing` the operation has a screen of its own from the press until its
 * end, in the place of the form (progress.tsx). `action` is told how to say
 * which of its steps it is at.
 */
export function ActionButton({
  children,
  action,
  doing,
  look = "primary",
  disabled = false,
  testId,
  explain = (_error, text) => text,
  replace = false,
  confirmed,
}: {
  children: ReactNode;
  action: (step: (at: StepName) => void) => Promise<string | void>;
  doing?: Doing;
  look?: keyof typeof BUTTON;
  disabled?: boolean;
  testId: string;
  explain?: (error: unknown, text: string) => string;
  /** The next screen takes the place of this one: going back never returns to a form that was already used. */
  replace?: boolean;
  /** It is the button of a Confirm step: what is on screen is what will be signed, and nobody is asked again (agreed.ts). It is what that screen said, with its amount: if it changes, the yes was not for this. */
  confirmed?: string;
}) {
  const { copy } = useCopy();
  const go = useGo();
  const sheet = useInSheet();
  const [state, setState] = useState<"idle" | "working" | "slow">("idle");
  const own = useProblems();
  const problems = useContext(ProblemsContext) ?? own;
  const problem = problems.shown?.testId === testId ? problems.shown.text : null;
  const running = useRef(false);
  /** What was on screen at the last press. */
  const agreedTo = useRef<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const here = useProgressHere();
  const progress = doing === undefined ? null : here;
  const working = state !== "idle";

  useEffect(() => {
    if (!working) return;
    const timer = setTimeout(() => setState("slow"), STILL_WORKING_MS);
    return () => clearTimeout(timer);
  }, [working]);

  async function press(again = false) {
    // One operation at a time, also when the one that runs was put away.
    if (running.current || disabled || (progress?.run?.state === "working")) return;
    running.current = true;
    // Something else is asked for now: what an operation that still runs was given is not for this one.
    if (confirmed === undefined) agreementEnds();
    if (confirmed !== undefined && doing) {
      // From the screen of a failure the summary is not in view: if it changed meanwhile, that is not what was agreed to.
      if (!again || agreedTo.current === confirmed) agree(doing.signatures ?? doing.steps.length);
      if (!again) agreedTo.current = confirmed;
    }
    problems.show(null);
    const press = (problems.newest.current += 1);
    setState("working");
    if (progress && doing) {
      progress.start(
        doing,
        () => void latest.current(true),
        () => {
          problems.show(null);
          button.current?.focus({ preventScroll: true });
        },
      );
    }
    sheet?.working(true);
    try {
      const next = await action((at) => progress?.step(at));
      // The button rests in the same moment the next screen appears.
      startTransition(() => {
        if (typeof next === "string") go(next, replace);
        progress?.end();
        setState("idle");
      });
    } catch (error) {
      const text = explain(error, failureText(error, copy.errors));
      if (press === problems.newest.current) problems.show({ testId, text });
      progress?.fail(error, text);
      setState("idle");
    } finally {
      if (confirmed !== undefined) agreementEnds();
      running.current = false;
      sheet?.working(false);
    }
  }

  // Trying again sends what the button would send now, not what it was when it failed.
  const latest = useRef(press);
  useEffect(() => {
    latest.current = press;
  });

  // Never `disabled` while it works: that would take the keyboard's focus away.
  return (
    <div className="flex flex-col gap-2">
      <button
        ref={button}
        type="button"
        data-testid={testId}
        aria-disabled={working || disabled || undefined}
        aria-busy={working || undefined}
        aria-describedby={problem === null ? undefined : `${testId}-problem`}
        onClick={() => void press()}
        className={`${BUTTON_SHAPE} ${BUTTON[look]} aria-disabled:cursor-default ${disabled ? BUTTON_OFF : ""}`}
      >
        {working ? (
          <>
            <Working />
            {state === "slow" ? copy.common.stillWorking : copy.common.working}
          </>
        ) : problem === null ? (
          children
        ) : (
          copy.common.retry
        )}
      </button>
      <p role="status" className="sr-only">
        {state === "slow" ? copy.common.stillWorking : working ? copy.common.working : ""}
      </p>
      {problem === null ? null : (
        <p id={`${testId}-problem`} role="alert" data-testid={`${testId}-problem`} className="text-center text-note leading-[1.4] lg:text-left">
          {problem}
        </p>
      )}
    </div>
  );
}
