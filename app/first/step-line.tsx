"use client";

/** The operations one button sends, one after the other: the one being sent, and those already done. Nothing before the press. */
export function StepLine<Step extends string>({ steps, words, at }: { steps: readonly Step[]; words: Record<Step, string>; at: Step | null }) {
  const current = at === null ? -1 : steps.indexOf(at);
  return (
    <div role="status" className={at === null ? "hidden" : undefined}>
      {at === null ? null : (
        <ol className="grid grid-flow-col gap-2" data-testid="steps" data-at={at}>
          {steps.map((step, index) => (
            <li key={step} data-state={index < current ? "done" : index === current ? "now" : "next"} className="flex flex-col gap-1.5 text-[14px] text-muted data-[state=now]:font-medium data-[state=now]:text-ink">
              <span aria-hidden="true" className={`h-1.5 rounded-full ${index < current ? "bg-ink" : index === current ? "bg-ink motion-safe:animate-pulse" : "bg-line"}`} />
              <span>
                {words[step]}
                {index < current ? <span aria-hidden="true"> ✓</span> : null}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
