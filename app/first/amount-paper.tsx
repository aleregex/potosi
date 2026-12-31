"use client";

import { useLayoutEffect, useState, type ReactNode } from "react";
import { OneProblem } from "./action-button";
import { Details, Document, SheetFoot } from "./parts";
import { TwoSignatures } from "./progress";
import { SamePlace } from "./same-place";
import { useInSheet } from "./sheet";
import type { Visit } from "./use-statement";

interface Paper {
  /** What has to happen first, while nothing can be done here. */
  first?: ReactNode;
  field: ReactNode;
  /** What will happen: three lines at most. */
  lines: ReactNode;
  /** The operations it will take, when there is more than one. */
  before?: ReactNode;
  action: ReactNode;
  /** One short line over the button. */
  help?: ReactNode;
  /** The other lines that may take its place: it is as tall as the tallest, so that the button and the field stay where they are. */
  helps?: readonly string[];
  /** How many times it will have to be approved, which is said before when it is more than once. */
  signatures?: number;
  /** Another amount may take two operations: what says so has its room already. */
  mayTakeTwo?: boolean;
  /** Everything else that is true, one press away. */
  details?: ReactNode;
}

/** The one paper of every amount: the field, the lines that say what will happen, and the button at the foot, which in a sheet is always in view. Only a sheet keeps room for what may come: it is as tall as what is in it, and a page is not. */
export function AmountPaper({ first, field, lines, before, action, help, helps = [], signatures = 0, mayTakeTwo = false, details }: Paper) {
  const inSheet = useInSheet() !== null;
  const room = inSheet ? helps : [];
  return (
    <Document gap="gap-4" flat>
      {first}
      {field}
      <div className="flex flex-col gap-2" aria-live="polite" data-testid="lines">
        {lines}
      </div>
      {before}
      {details ? <Details>{details}</Details> : null}
      <SheetFoot>
        {help || room.length > 0 ? (
          <SamePlace atFoot texts={room} className="text-balance text-center text-small leading-[1.4] text-muted">
            <p>{help}</p>
          </SamePlace>
        ) : null}
        <TwoSignatures count={signatures} reserve={inSheet && mayTakeTwo} />
        <OneProblem>{action}</OneProblem>
      </SheetFoot>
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
