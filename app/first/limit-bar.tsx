"use client";

import { useCopy } from "@/app/copy";
import { fill } from "@/lib/i18n";
import { closeTerms, closingValue, formatMoney, formatShare, formatWhen, limitUse } from "@/lib/potosi";
import { useCloseDelay } from "./figures";
import type { Visit } from "./use-statement";

/** The part of the limit in use, drawn. The figure is beside it, in words. */
export function Meter({ percent, tone = "bg-ink" }: { percent: number; tone?: string }) {
  return (
    <div aria-hidden="true" className="h-2.5 overflow-hidden bg-line">
      <div className={`h-full ${tone}`} style={{ width: `${percent}%` }} data-testid="used-bar" />
    </div>
  );
}

/**
 * What the use of the limit means for the bonds, in words. A loan that somebody
 * reported has less time than its state says, so the report is told instead.
 */
export function useLimit({ account, statement, price }: Visit) {
  const { copy, locale } = useCopy();
  const t = copy.account.limit;
  const delay = useCloseDelay();
  const { state, percent, fall } = limitUse(statement, account.limit);
  const share = (whole: number) => formatShare(whole * 100, locale);
  const usual = fill(t.states[state], { fall: share(fall), least: formatMoney(closingValue(statement.owed), locale), delay });
  const report = statement.owed === 0n ? null : closeTerms(account.clock, price.now);
  if (report === null) return { state, percent, share, text: usual, reported: false };
  const { since, until, due } = report;
  const when = (time: number) => formatWhen(time, price.now, locale);
  const which = state === "over" ? (due ? "overDue" : "overWaits") : due ? "due" : "waits";
  const told = fill(t.reported[which], { since: when(since), until: when(until), fall: share(fall) });
  return { state, percent, share, text: state === "paused" ? `${usual} ${told}` : told, reported: true };
}
