"use client";

import type { ReactNode } from "react";
import { Working } from "@/app/ui/icons";

/** One thin line about an operation that goes on elsewhere: a drawing and a few words, and a press opens it. It never moves what is around it. */
export function StatusLine({ children, onPress, testId, pressId, still = false, ...data }: { children: ReactNode; onPress: (from: HTMLElement) => void; testId: string; pressId?: string; still?: boolean; "data-state"?: string }) {
  return (
    <div role="status" data-testid={testId} {...data} className="flex min-w-0 motion-safe:animate-appear">
      <button type="button" data-testid={pressId} onClick={(event) => onPress(event.currentTarget)} className="inline-flex min-h-11 min-w-0 items-center gap-2 border border-edge bg-surface px-3 text-note font-medium leading-tight hover:bg-desk">
        {still ? <span aria-hidden="true" className="size-2 shrink-0 bg-danger" /> : <Working className="h-3" />}
        <span className="truncate">{children}</span>
      </button>
    </div>
  );
}
