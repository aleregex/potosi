"use client";

import { useCopy } from "@/app/copy";
import { Glyph, type IconName } from "@/app/ui/icons";

const ICONS: readonly IconName[] = ["bonds", "yield", "dollars"];

/** What Potosí does, drawn: bonds, what they earn, and dollars for whoever wants them. Under it, who pays the yield. */
export function HowStrip() {
  const { copy } = useCopy();
  const { steps, yield: paid } = copy.account.strip;
  return (
    <section data-testid="how-strip" aria-label={copy.account.strip.title} className="flex flex-col gap-3 border border-edge bg-surface px-4 py-3.5 lg:px-6 lg:py-5">
      <ol className="grid gap-3">
        {steps.map(({ name, text }, index) => (
          <li key={name} className="flex items-center gap-3.5">
            <span className="grid size-11 shrink-0 place-items-center border border-line">
              <Glyph name={ICONS[index]} />
            </span>
            <p className="text-small leading-[1.35] text-muted">
              <span className="block text-body font-semibold text-ink">
                <span className="numeric font-medium">{index + 1}</span> {name}
              </span>
              {text}
            </p>
          </li>
        ))}
      </ol>
      <p className="border-t border-line pt-2.5 text-small leading-[1.4] text-positive">{paid}</p>
    </section>
  );
}
