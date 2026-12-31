"use client";

import { useCopy } from "@/app/copy";
import type { AtPlaceNow } from "./place-screen";
import { useHelper } from "./use-helper";

/** One row of the loan: whether a helper looks after it, and the way to it. `onlyOn`: nothing is shown without one. */
export function HelperRow({ now: { visit, sheet }, onlyOn = false }: { now: AtPlaceNow; onlyOn?: boolean }) {
  const { copy } = useCopy();
  const { status } = useHelper();
  const t = copy.helper;
  if (onlyOn && !status) return null;
  const word = status === undefined ? null : status === null ? t.off : visit.price.now > status.limits.expiresAt ? t.ended : t.on;
  return (
    <div className="flex items-center justify-between gap-3 text-body" data-testid="row-helper">
      <span className="text-muted">{t.title}</span>
      <span className="flex items-center gap-3">
        <span className="font-medium" data-testid="helper-row-state">
          {word}
        </span>
        <button type="button" data-testid="go-helper" aria-haspopup="dialog" onClick={(event) => sheet.show("/helper", event.currentTarget)} className="min-h-11 border border-edge px-3 text-small font-medium hover:bg-desk">
          {status === null ? t.turnOn : t.see}
        </button>
      </span>
    </div>
  );
}
