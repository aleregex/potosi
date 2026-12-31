"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";

/**
 * The thin band across the very top of a page: one line that says that no
 * money here is real. Nothing where the money is real.
 */
export function TestBand() {
  const { copy } = useCopy();
  const { mode } = usePotosi();
  if (mode === "mainnet") return null;
  return (
    <div data-testid="network-bar" className="flex min-h-8 items-center justify-center gap-2 border-b border-test-line bg-test px-4 text-note font-medium leading-[1.35] text-on-test">
      <span aria-hidden="true" className="size-1.5 shrink-0 bg-on-test" />
      <span data-testid="test-mark">{copy.header.note[mode]}</span>
    </div>
  );
}
