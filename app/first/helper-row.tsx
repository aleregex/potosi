"use client";

import { useCopy } from "@/app/copy";
import { PlaceRow, type AtPlaceNow } from "./place-screen";
import { useHelper } from "./use-helper";

/** Whether the loan is protected by a helper, drawn like a switch. Pressing it opens the helper's sheet and turns nothing on: that takes two transactions. `onlyOn`: nothing is shown without one. */
export function HelperRow({ now: { visit, sheet }, onlyOn = false }: { now: AtPlaceNow; onlyOn?: boolean }) {
  const { copy } = useCopy();
  const { status } = useHelper();
  const t = copy.helper;
  if (onlyOn && !status) return null;
  const ended = status ? visit.price.now > status.limits.expiresAt : false;
  const on = Boolean(status) && !ended;
  return (
    <section className="flex flex-col gap-2" data-testid="row-helper">
      <PlaceRow
        sheet={sheet}
        path="/helper"
        testId="go-helper"
        end={
          <span className="flex items-center gap-3">
            <span className="text-small text-muted" data-testid="helper-row-state">
              {status === undefined ? null : ended ? t.ended : on ? t.on : t.off}
            </span>
            {/* The switch of the settings, which here only shows. */}
            <span aria-hidden="true" data-testid="helper-switch" data-on={on} className={`flex h-7 w-[52px] shrink-0 items-center border border-edge p-[3px] ${on ? "bg-ink" : "bg-line"}`}>
              <span className={`size-5 border border-edge ${on ? "translate-x-6 bg-paper" : "bg-surface"}`} />
            </span>
          </span>
        }
      >
        {t.title}
      </PlaceRow>
      <p className="text-small leading-[1.4] text-muted">{t.short}</p>
    </section>
  );
}
