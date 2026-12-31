"use client";

import { useCopy } from "@/app/copy";
import { useNumbered, type StepName } from "./progress";

/** Before the press of something that takes more than one operation: each of them, in order. Nothing when it is only one. */
export function StepsAhead({ steps }: { steps: readonly StepName[] }) {
  const { steps: names } = useCopy().copy.progress;
  const numbered = useNumbered(steps);
  if (steps.length < 2) return null;
  return (
    <ol data-testid="steps-ahead" className="flex flex-col gap-2 text-small leading-[1.4]">
      {steps.map((step, index) => (
        <li key={step} className="relative flex items-center gap-3">
          {/* One mark for each, and the line that joins it to the next. */}
          <span aria-hidden="true" className={`size-2 shrink-0 border border-ink ${index === 0 ? "bg-ink" : "bg-surface"}`} />
          {index === steps.length - 1 ? null : <span aria-hidden="true" className="absolute left-[3.5px] top-[calc(50%+4px)] h-[calc(100%)] border-l border-edge" />}
          <span aria-hidden="true">{names[step]}</span>
          <span className="sr-only">{numbered[index]}</span>
        </li>
      ))}
    </ol>
  );
}
