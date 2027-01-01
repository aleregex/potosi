"use client";

import { useSelectedLayoutSegment } from "next/navigation";
import type { ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { MODE_NOTE, capabilitiesOf } from "@/lib/potosi";
import { DemoClock } from "./demo-clock";
import { Footer, Header } from "./frame";
import { SETTINGS } from "./places";
import { NetworkBand } from "./network-bar";
import { NETWORK_NOTE_ID, NetworkChip } from "./network-chip";
import { PasskeyBar } from "./passkey-bar";
import { ReadProblem } from "./read-problem";
import { NotOnMainnet } from "./testnet-only";

/** Pages written in both languages. The others are in English only. */
const TRANSLATED = ["advanced", "about", "builders"];

/** The ones that the settings lead to. The rest are reached from the index of tools. */
const FROM_SETTINGS = ["advanced", "about", "break-it"];

/** The ones that only explain, which are the same on any network. Every other one works with test money. */
const ONLY_READ = ["about", "builders"];

/** The plain frame of every page outside the first screens. */
export function AdvancedFrame({ children }: { children: ReactNode }) {
  const { copy, locale } = useCopy();
  const { mode } = usePotosi();
  // Not the pathname: on the server that one carries the language.
  const page = useSelectedLayoutSegment() ?? "";
  const translated = TRANSLATED.includes(page);
  const closed = !capabilitiesOf(mode).tools && !ONLY_READ.includes(page);
  // The translated pages stand on the same grid as the first screens.
  const width = translated ? "max-w-[1168px] lg:max-w-[1200px] lg:px-10" : "max-w-[1168px] lg:px-6";
  return (
    <div className="flex min-h-svh flex-col">
      <NetworkBand />
      <div className={`mx-auto w-full px-5 pt-5 ${width}`}>
        <Header back={FROM_SETTINGS.includes(page) ? { mine: SETTINGS, anyone: "/" } : "/advanced"} />
        {translated || closed ? null : (
          <div lang="en" className="flex min-h-11 items-center justify-between gap-3 border-b border-line py-1">
            <NetworkChip />
            <PasskeyBar />
          </div>
        )}
        {translated || closed || locale === "en" ? null : (
          <p className="pt-2 text-note text-muted" data-testid="english-only">
            {copy.advanced.languageHere}
          </p>
        )}
      </div>
      <div lang={translated || closed ? undefined : "en"} className="flex flex-1 flex-col">
        {/* The tour, and the page that opens it, move through the days themselves. */}
        {translated || closed || page === "demo" || page === "how-it-works" ? null : <DemoClock />}
        {translated || closed ? null : <ReadProblem />}
        <main className={`mx-auto w-full flex-1 px-5 py-5 ${translated ? "max-w-[688px] lg:max-w-[1200px] lg:px-10 lg:pb-16 lg:pt-10 lg:*:max-w-[648px]" : "max-w-[1168px] lg:px-6 lg:py-7"}`}>{closed ? <NotOnMainnet /> : children}</main>
      </div>
        <Footer width={width}>
          {translated ? null : (
            <p lang="en" id={NETWORK_NOTE_ID} className="pb-1">
              {MODE_NOTE[mode]}
            </p>
          )}
        </Footer>
    </div>
  );
}
