"use client";

import { createContext, startTransition, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { Working } from "@/app/ui/icons";
import type { Copy } from "@/lib/i18n";
import { isPotosiError } from "@/lib/potosi";
import { useGo, useInSheet } from "./sheet";

/** After this long the button says that it is still at it. */
export const STILL_WORKING_MS = 15_000;

/** One sentence for any failure, in the visitor's language. The error itself is never shown. */
export function failureText(error: unknown, errors: Copy["errors"]): string {
  const known: Record<string, string> = errors;
  return (isPotosiError(error) && Object.hasOwn(known, error.errorName) && known[error.errorName]) || errors.unknown;
}

/** Every action looks like something to press: one solid per view, the others with a border. */
export const BUTTON = {
  primary: "min-h-14 bg-ink px-4 text-lead font-semibold text-paper hover:bg-ink-soft",
  outlined: "min-h-[50px] border border-edge bg-surface px-3 text-body font-medium text-ink hover:bg-desk",
  quiet: "min-h-11 border border-edge bg-surface px-3 text-small font-medium text-ink hover:bg-desk",
  /** The main one of a form that cannot be sent yet: what can be pressed is the way there. */
  off: "min-h-14 bg-line px-4 text-lead font-semibold text-muted",
  /** A row of a list of actions: a drawing, the name, and under it what it is for. */
  row: "min-h-[60px] !justify-start bg-surface px-3.5 py-2 !text-left text-body font-medium text-ink outline-offset-[-3px] hover:bg-desk",
  /** A solid one the size of the outlined ones beside it. */
  solid: "min-h-[50px] border border-edge bg-ink px-3 text-body font-semibold text-paper hover:bg-ink-soft",
};

/** One line over a screen about something that is happening, and what can be done about it. */
export const BANNER = "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border border-edge bg-surface px-3.5 py-2 text-small leading-[1.4]";
export const BANNER_BUTTON = "inline-flex min-h-11 items-center border border-edge px-3 text-small font-medium hover:bg-desk";

export const BUTTON_SHAPE = "flex w-full items-center justify-center gap-2.5 text-center";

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
  replace = false,
}: {
  children: ReactNode;
  action: () => Promise<string | void>;
  look?: keyof typeof BUTTON;
  disabled?: boolean;
  testId: string;
  explain?: (error: unknown, text: string) => string;
  /** The next screen takes the place of this one: going back never returns to a form that was already used. */
  replace?: boolean;
}) {
  const { copy } = useCopy();
  const go = useGo();
  const sheet = useInSheet();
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
    sheet?.working(true);
    try {
      const next = await action();
      // The button rests in the same moment the next screen appears.
      startTransition(() => {
        if (typeof next === "string") go(next, replace);
        setState("idle");
      });
    } catch (error) {
      if (press === problems.newest.current) problems.show({ testId, text: explain(error, failureText(error, copy.errors)) });
      setState("idle");
    } finally {
      running.current = false;
      sheet?.working(false);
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
        className={`${BUTTON_SHAPE} ${BUTTON[look]} aria-disabled:cursor-default ${disabled && look !== "off" ? "opacity-60" : ""}`}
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
