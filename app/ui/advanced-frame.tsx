"use client";

import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import type { ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { MODE_NOTE, resolveMode } from "@/lib/potosi";
import { DemoClock } from "./demo-clock";
import { Footer, Header } from "./frame";
import { NetworkBar } from "./network-bar";
import { NETWORK_NOTE_ID, NetworkChip } from "./network-chip";
import { PasskeyBar } from "./passkey-bar";
import { ReadProblem } from "./read-problem";

/** Pages written in both languages. The others are in English only. */
const TRANSLATED = ["advanced", "about", "builders"];
/** Pages linked from the main path, so Back leads there and not to the index. */
const FROM_THE_PATH = [...TRANSLATED, "break-it", "how-it-works"];

/** The plain frame of every page outside the first screens. */
export function AdvancedFrame({ children }: { children: ReactNode }) {
  const { copy, locale } = useCopy();
  // Not the pathname: on the server that one carries the language.
  const page = useSelectedLayoutSegment() ?? "";
  const translated = TRANSLATED.includes(page);
  // The translated pages stand on the same grid as the first screens.
  const width = translated ? "max-w-[1168px] lg:max-w-[1200px] lg:px-10" : "max-w-[1168px] lg:px-6";
  return (
    <div className="flex min-h-svh flex-col">
      <div className={`mx-auto w-full px-5 pt-5 ${width}`}>
        <Header>
          <Link
            href={FROM_THE_PATH.includes(page) ? "/" : "/advanced"}
            className="-my-2 inline-flex min-h-11 items-center text-[13px] text-ink underline underline-offset-4 hover:text-positive"
            data-testid="frame-back"
          >
            {copy.header.back}
          </Link>
        </Header>
        {/* The chip says it on the pages in English. */}
        {translated ? (
          <div className="pt-2.5">
            <NetworkBar />
          </div>
        ) : (
          <div lang="en" className="flex min-h-11 items-center justify-between gap-3 border-b border-line py-1">
            <NetworkChip />
            <PasskeyBar />
          </div>
        )}
        {translated || locale === "en" ? null : (
          <p className="pt-2 text-[13px] text-muted" data-testid="english-only">
            {copy.advanced.languageHere}
          </p>
        )}
      </div>
      <div lang={translated ? undefined : "en"} className="flex flex-1 flex-col">
        {/* The tour, and the page that opens it, move through the days themselves. */}
        {translated || page === "demo" || page === "how-it-works" ? null : <DemoClock />}
        {translated ? null : <ReadProblem />}
        <main className={`mx-auto w-full flex-1 px-5 py-5 ${translated ? "max-w-[688px] lg:max-w-[1200px] lg:px-10 lg:pb-16 lg:pt-10 lg:*:max-w-[648px]" : "max-w-[1168px] lg:px-6 lg:py-7"}`}>{children}</main>
      </div>
      <div className={`mx-auto w-full px-5 pb-5 ${width}`}>
        <Footer>
          {translated ? null : (
            <p lang="en" id={NETWORK_NOTE_ID} className="pb-1">
              {MODE_NOTE[resolveMode()]}
            </p>
          )}
        </Footer>
      </div>
    </div>
  );
}
