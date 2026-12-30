"use client";

import { useSyncExternalStore } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";

/** The network chosen in the bar. Kept outside the screens, which each have a header of their own. */
type Choice = "test" | "mainnet";

let chosen: Choice = "test";
const choiceListeners = new Set<() => void>();

function choose(next: Choice): void {
  chosen = next;
  for (const listener of choiceListeners) listener();
}

const listenToChoice = (listener: () => void) => {
  choiceListeners.add(listener);
  return () => void choiceListeners.delete(listener);
};

const SEGMENT = "h-9 rounded-full px-2 text-[12px] font-medium";

const useChoice = () => useSyncExternalStore(listenToChoice, () => chosen, (): Choice => "test");

/**
 * The thin yellow band across the very top of a page: it says that no money
 * here is real. Nothing where it is.
 */
export function TestBand() {
  const { copy } = useCopy();
  const { mode } = usePotosi();
  const choice = useChoice();
  if (mode === "mainnet") return null;
  return (
    <div data-testid="network-bar" className="flex min-h-7 flex-wrap items-center justify-center gap-x-2 border-b border-test-line bg-test px-4 py-1 text-center text-[12px] font-medium leading-[1.35] text-ink">
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-ink" />
        <span data-testid="test-mark">{copy.header.note[mode]}</span>
      </span>
      {choice === "mainnet" ? (
        <span role="status" data-testid="network-soon" className="font-normal">
          {copy.header.network.soon}
        </span>
      ) : null}
    </div>
  );
}

/**
 * The switch between this network and Mainnet, beside the language in the header.
 * For now it is only the look: Mainnet is not connected, and choosing it makes
 * the band say so and changes nothing else.
 */
export function NetworkSwitch({ className = "" }: { className?: string }) {
  const { copy } = useCopy();
  const { mode } = usePotosi();
  const choice = useChoice();
  if (mode === "mainnet") return null;
  const t = copy.header.network;
  const options = [
    { value: "test", label: t[mode], testId: "network-test" },
    { value: "mainnet", label: t.mainnet, testId: "network-mainnet" },
  ] as const;
  return (
    <div role="group" aria-label={t.label} className={`inline-flex shrink-0 rounded-full border border-line bg-surface p-0.5 ${className}`}>
      {options.map(({ value, label, testId }) => (
        <button key={value} type="button" aria-pressed={choice === value} data-testid={testId} className={`${SEGMENT} ${choice === value ? "bg-ink text-white" : "text-ink hover:bg-desk"}`} onClick={() => choose(value)}>
          {label}
        </button>
      ))}
    </div>
  );
}
