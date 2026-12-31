"use client";

import { useCopy } from "@/app/copy";
import { Glyph } from "@/app/ui/icons";

/** What Potosí does, step by step: bonds, what they earn, and dollars for whoever wants them. Under it, who pays the yield. */
export function HowStrip() {
  const { copy } = useCopy();
  const { steps, yield: paid } = copy.account.strip;
  return (
    <section data-testid="how-strip" aria-label={copy.account.strip.title} className="flex flex-col gap-6">
      <ol>
        {steps.map(({ name, text }, index) => {
          const last = index === steps.length - 1;
          return (
            // The space between two steps is inside the first, so that the line goes from one number to the next.
            <li key={name} className={`relative flex gap-4 ${last ? "" : "pb-6"}`}>
              {last ? null : <span aria-hidden="true" className="absolute bottom-0 left-[13.5px] top-7 border-l border-line" />}
              <span className="numeric grid size-7 shrink-0 place-items-center rounded-full bg-ink text-note font-medium text-paper">{index + 1}</span>
              <p className="pt-[3px] text-small leading-[1.4] text-muted">
                <span className="mb-1 block text-body font-semibold text-ink">{name}</span>
                {text}
              </p>
            </li>
          );
        })}
      </ol>
      <p className="flex gap-4 text-small leading-[1.4] text-positive">
        <span className="grid w-7 shrink-0 place-items-start justify-center">
          <Glyph name="yield" className="size-[18px]" />
        </span>
        {paid}
      </p>
    </section>
  );
}
