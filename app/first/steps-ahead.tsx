"use client";

import { useNumbered, type StepName } from "./progress";

/** Before the press of something that takes more than one operation: each of them, in order. Nothing when it is only one. */
export function StepsAhead({ steps }: { steps: readonly StepName[] }) {
  const names = useNumbered(steps);
  if (steps.length < 2) return null;
  return (
    <ol data-testid="steps-ahead" className="flex flex-col gap-1.5 border-l-2 border-edge pl-3 text-small leading-[1.4]">
      {names.map((name) => (
        <li key={name}>{name}</li>
      ))}
    </ol>
  );
}
