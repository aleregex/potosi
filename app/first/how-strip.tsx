"use client";

import type { ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { OpenLine } from "./parts";

const Icon = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 40 40" aria-hidden="true" className="size-10 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
    {children}
  </svg>
);

/** A certificate with its seal. */
export const BondIcon = () => (
  <Icon>
    <path d="M5 8h30v21H5z" className="fill-surface" />
    <path d="M10 14h13M10 19h8M10 24h5" />
    <circle cx="28" cy="25" r="5" className="fill-silver" />
    <path d="M25 29.5V36l3-2 3 2v-6.5" className="fill-surface" />
  </Icon>
);

/** Taller every day, with an arrow over it. */
const EarnIcon = () => (
  <Icon>
    <path d="M5 26h7v9H5zM16.5 21h7v14h-7zM28 15h7v20h-7z" className="fill-silver" />
    <path d="M5 17L16 11.5l5 2L33 5M26.5 4.5L33 5l-2 6" />
  </Icon>
);

/** Two coins. */
export const DollarIcon = () => (
  <Icon>
    <circle cx="25" cy="23" r="11" className="fill-silver" />
    <circle cx="16" cy="17" r="11" className="fill-surface" />
    <path d="M19.5 13.5c-.8-1-2-1.5-3.5-1.5-2 0-3.5 1-3.5 2.5 0 3.5 7 1.5 7 5 0 1.5-1.5 2.5-3.5 2.5-1.5 0-2.8-.5-3.5-1.5M16 10v14" />
  </Icon>
);

/** What Potosí does, drawn: bonds, what they earn, and dollars for whoever wants them. Under it, who pays the yield. `across`: side by side where the window is wide. */
export function HowStrip({ across = true }: { across?: boolean }) {
  const { copy } = useCopy();
  const { steps, yield: paid } = copy.account.strip;
  const icons = [<BondIcon key="bonds" />, <EarnIcon key="earn" />, <DollarIcon key="dollars" />];
  return (
    <section data-testid="how-strip" aria-label={copy.account.strip.title} className="flex flex-col gap-3 rounded-form border border-line bg-surface px-4 py-3.5 lg:px-6 lg:py-5">
      <ol className={`grid gap-2.5 ${across ? "lg:grid-cols-3 lg:gap-8" : ""}`}>
        {steps.map(({ name, text }, index) => (
          <li key={name} className="flex items-center gap-3.5">
            {icons[index]}
            <p className="text-[14px] leading-[1.35] text-muted">
              <span className="block text-[15px] font-semibold text-ink">
                <span className="numeric font-medium">{index + 1}</span> {name}
              </span>
              {text}
            </p>
          </li>
        ))}
      </ol>
      <p className="border-t border-line pt-2.5 text-[14px] leading-[1.4] text-positive">{paid}</p>
    </section>
  );
}

/** The same behind one button, for whoever has seen it. */
export function HowItWorks() {
  const { copy } = useCopy();
  return (
    <details data-testid="how-it-works">
      <OpenLine>{copy.account.strip.title}</OpenLine>
      <div className="pt-2.5">
        <HowStrip />
      </div>
    </details>
  );
}
