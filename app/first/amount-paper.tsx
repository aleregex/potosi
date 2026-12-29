"use client";

import { useLayoutEffect, useState, type ReactNode } from "react";
import { OneProblem } from "./action-button";
import { Document, Hairline } from "./parts";
import type { Visit } from "./use-statement";

/**
 * The one paper of every amount: the field, the lines that say what will
 * happen, and the button right under them.
 */
export function AmountPaper({ field, lines, note, action }: { field: ReactNode; lines: ReactNode; note: ReactNode; action: ReactNode }) {
  return (
    <Document gap="gap-3" flat>
      {field}
      <Hairline className="" />
      <div className="flex flex-col gap-2" aria-live="polite">
        {lines}
      </div>
      <OneProblem>{action}</OneProblem>
      <p className="text-[14px] leading-[1.4] text-muted lg:text-pretty">{note}</p>
    </Document>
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
