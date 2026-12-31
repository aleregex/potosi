"use client";

import { useCopy } from "@/app/copy";
import { fill } from "@/lib/i18n";
import { closingValue, formatMoney, formatShare, limitUse } from "@/lib/potosi";
import { useCloseDelay } from "./figures";
import type { Visit } from "./use-statement";

/** The part of the limit in use, drawn. The figure is beside it, in words. */
export function Meter({ percent }: { percent: number }) {
  return (
    <div aria-hidden="true" className="h-2.5 overflow-hidden bg-line">
      <div className="h-full bg-ink" style={{ width: `${percent}%` }} data-testid="used-bar" />
    </div>
  );
}

/** What the use of the limit means for the bonds, in one sentence. */
export function useLimit({ account, statement }: Visit) {
  const { copy, locale } = useCopy();
  const delay = useCloseDelay();
  const { state, percent, fall } = limitUse(statement, account.limit);
  const share = (whole: number) => formatShare(whole * 100, locale);
  return { state, percent, share, text: fill(copy.account.limit.states[state], { fall: share(fall), least: formatMoney(closingValue(statement.owed), locale), delay }) };
}
