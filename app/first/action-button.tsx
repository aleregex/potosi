"use client";

import { useRouter } from "next/navigation";
import { createContext, startTransition, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import type { Copy } from "@/lib/i18n";
import { isPotosiError } from "@/lib/potosi";

/** After this long the button says that it is still at it. */
export const STILL_WORKING_MS = 15_000;

/** One sentence for any failure, in the visitor's language. The error itself is never shown. */
export function failureText(error: unknown, errors: Copy["errors"]): string {
  const known: Record<string, string> = errors;
  return (isPotosiError(error) && Object.hasOwn(known, error.errorName) && known[error.errorName]) || errors.unknown;
}

export const BUTTON = {
  primary: "min-h-14 bg-ink px-4 text-[17px] font-semibold text-white hover:bg-ink-soft",
  outlined: "min-h-[50px] border border-ink px-3 text-[15px] font-medium text-ink hover:bg-surface",
  /** The four actions of the account, side by side: the next one, and the others. */
  action: "min-h-12 lg:min-h-[52px] bg-ink px-2 text-[16px] font-semibold text-white hover:bg-ink-soft",
  otherAction: "min-h-12 lg:min-h-[52px] border border-ink bg-surface px-2 text-[16px] font-semibold text-ink hover:bg-desk",
  link: "min-h-11 px-3 text-[14px] text-ink underline underline-offset-2 hover:text-positive lg:justify-start lg:px-0",
};

export const BUTTON_SHAPE = "flex w-full items-center justify-center gap-2.5 rounded-control text-center";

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
 */
export function ActionButton({
  children,
  action,
  look = "primary",
  disabled = false,
  testId,
  explain = (_error, text) => text,
}: {
  children: ReactNode;
  action: () => Promise<string | void>;
  look?: keyof typeof BUTTON;
  disabled?: boolean;
  testId: string;
  explain?: (error: unknown, text: string) => string;
}) {
  const { copy } = useCopy();
  const router = useRouter();
  const [state, setState] = useState<"idle" | "working" | "slow">("idle");
  const own = useProblems();
  const problems = useContext(ProblemsContext) ?? own;
  const problem = problems.shown?.testId === testId ? problems.shown.text : null;
  const running = useRef(false);
  const working = state !== "idle";

  useEffect(() => {
    if (!working) return;
    const timer = setTimeout(() => setState("slow"), STILL_WORKING_MS);
    return () => clearTimeout(timer);
  }, [working]);

  async function press() {
    if (running.current || disabled) return;
    running.current = true;
    problems.show(null);
    const press = (problems.newest.current += 1);
    setState("working");
    try {
      const next = await action();
      // The button rests in the same moment the next screen appears.
      startTransition(() => {
        if (typeof next === "string") router.push(next);
        setState("idle");
      });
    } catch (error) {
      if (press === problems.newest.current) problems.show({ testId, text: explain(error, failureText(error, copy.errors)) });
      setState("idle");
    } finally {
      running.current = false;
    }
  }

  // Never `disabled` while it works: that would take the keyboard's focus away.
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        data-testid={testId}
        aria-disabled={working || disabled || undefined}
        aria-busy={working || undefined}
        aria-describedby={problem === null ? undefined : `${testId}-problem`}
        onClick={() => void press()}
        className={`${BUTTON_SHAPE} ${BUTTON[look]} aria-disabled:cursor-default ${disabled ? "opacity-60" : ""}`}
      >
        {working ? (
          <>
            <span aria-hidden="true" className="size-3.5 animate-spin border-2 border-current border-t-transparent [border-radius:50%]" />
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
        <p id={`${testId}-problem`} role="alert" data-testid={`${testId}-problem`} className="text-center text-[13px] leading-[1.4] lg:text-left">
          {problem}
        </p>
      )}
    </div>
  );
}
