"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { NetworkSwitch, WasOff } from "./network-switch";

const MARK = "flex min-w-0 flex-1 items-center justify-center gap-2 px-3 text-note font-medium leading-[1.2]";

/**
 * The thin band across the very top of a page: one line that says that no money
 * here is real, or that it is, and the switch between the two networks. Where
 * the money is real it stays in sight while the page scrolls.
 */
export function NetworkBand() {
  const { copy } = useCopy();
  const { mode } = usePotosi();
  const real = mode === "mainnet";
  return (
    <>
      <div data-testid="network-band" className={`flex min-h-[33px] items-stretch border-b ${real ? "sticky top-0 z-30 border-edge bg-danger text-paper" : "border-test-line bg-test text-on-test"}`}>
        {mode === "mainnet" ? (
          <p data-testid="mainnet-mark" className={MARK}>
            <span aria-hidden="true" className="size-1.5 shrink-0 bg-paper" />
            {copy.network.mark}
          </p>
        ) : (
          <div data-testid="network-bar" className={MARK}>
            <span aria-hidden="true" className="size-1.5 shrink-0 bg-on-test" />
            <span data-testid="test-mark">{copy.header.note[mode]}</span>
          </div>
        )}
        <NetworkSwitch />
      </div>
      <WasOff />
    </>
  );
}
