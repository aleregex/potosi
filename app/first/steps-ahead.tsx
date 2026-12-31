"use client";

import { useNumbered, type StepName } from "./progress";
import { useInSheet } from "./sheet";

const LINES = "flex flex-col gap-1.5 text-small leading-[1.4]";

/** Before the press of something that takes more than one operation: each of them, in order. Nothing when it is only one; `reserve` keeps the room of two in a sheet, where another amount may need them. */
export function StepsAhead({ steps, reserve = false }: { steps: readonly StepName[]; reserve?: boolean }) {
  const names = useNumbered(steps);
  const inSheet = useInSheet() !== null;
  if (steps.length < 2) {
    return reserve && inSheet ? (
      <div aria-hidden="true" className={LINES}>
        <span className="h-[1lh]" />
        <span className="h-[1lh]" />
      </div>
    ) : null;
  }
  return (
    <ol data-testid="steps-ahead" className={`${LINES} border-l-2 border-edge pl-3`}>
      {names.map((name) => (
        <li key={name}>{name}</li>
      ))}
    </ol>
  );
}
