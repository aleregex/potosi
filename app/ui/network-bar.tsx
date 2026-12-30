"use client";

import { useSyncExternalStore } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { Chevron } from "./icons";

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

const useChoice = () => useSyncExternalStore(listenToChoice, () => chosen, (): Choice => "test");

/**
 * The thin band across the very top of a page: one line that says that no
 * money here is real. It opens on which network this is, and on the switch to
 * the one that is not connected yet: choosing that says so and changes nothing
 * else. Nothing where the money is real.
 */
export function TestBand() {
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
    <div data-testid="network-bar" className="border-b border-test-line bg-test text-note font-medium leading-[1.35] text-on-test">
      <details>
        {/* It can be pressed a little under its edge too, where nothing else is. */}
        <summary className="relative flex min-h-8 cursor-pointer list-none items-center justify-center gap-2 px-4 outline-offset-[-3px] after:absolute after:inset-x-0 after:-bottom-3 after:h-3 [&::-webkit-details-marker]:hidden" data-testid="network-open">
          <span aria-hidden="true" className="size-1.5 shrink-0 bg-on-test" />
          <span data-testid="test-mark">{copy.header.note[mode]}</span>
          <Chevron />
        </summary>
        <div className="mx-auto flex max-w-[440px] flex-col items-center gap-2 px-4 pb-3 pt-1 text-center">
          <div role="group" aria-label={t.label} className="inline-flex border border-on-test">
            {options.map(({ value, label, testId }) => (
              <button key={value} type="button" aria-pressed={choice === value} data-testid={testId} className={`h-11 px-4 ${choice === value ? "bg-on-test text-test" : ""}`} onClick={() => choose(value)}>
                {label}
              </button>
            ))}
          </div>
          <p role="status" className="font-normal" data-testid={choice === "mainnet" ? "network-soon" : undefined}>
            {choice === "mainnet" ? t.soon : null}
          </p>
        </div>
      </details>
    </div>
  );
}
