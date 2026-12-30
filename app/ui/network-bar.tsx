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

const SEGMENT = "h-7 rounded-full px-2.5 text-[12px] font-medium";

/**
 * Under the header: which network this is, and a switch between it and Mainnet.
 * For now the switch is only the look: Mainnet says that it is not available yet
 * and changes nothing else. Nothing where the money is real.
 */
export function NetworkBar() {
  const { copy } = useCopy();
  const { mode } = usePotosi();
  const choice = useSyncExternalStore(listenToChoice, () => chosen, (): Choice => "test");
  if (mode === "mainnet") return null;
  const t = copy.header.network;
  const options = [
    { value: "test", label: t[mode], testId: "network-test" },
    { value: "mainnet", label: t.mainnet, testId: "network-mainnet" },
  ] as const;
  return (
    <div data-testid="network-bar" className="rounded-control border border-test-line bg-test px-3 py-1.5 text-[13px] leading-tight text-ink">
      <div className="flex items-center justify-between gap-3">
        <p className="flex min-w-0 items-center gap-2 font-medium">
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-ink" />
          <span data-testid="test-mark">{copy.header.note[mode]}</span>
        </p>
        <div role="group" aria-label={t.label} className="inline-flex shrink-0 rounded-full border border-ink bg-surface p-0.5">
          {options.map(({ value, label, testId }) => (
            <button
              key={value}
              type="button"
              aria-pressed={choice === value}
              data-testid={testId}
              className={`${SEGMENT} ${choice === value ? "bg-ink text-white" : "text-ink hover:bg-desk"}`}
              onClick={() => choose(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {choice === "mainnet" ? (
        <p role="status" data-testid="network-soon" className="pt-1.5 text-[12px] leading-[1.4]">
          {t.soon}
        </p>
      ) : null}
    </div>
  );
}
