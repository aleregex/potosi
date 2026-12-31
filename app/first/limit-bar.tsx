"use client";

import { useCopy } from "@/app/copy";
import { fill } from "@/lib/i18n";
import { closeTerms, closingValue, formatMoney, formatShare, formatWhen, limitUse } from "@/lib/potosi";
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

/**
 * How much of the limit is in use, and what that means for the bonds.
 * `explain` adds what else can happen near it. `brief` says it in a word while
 * all is well, for a card that has the sentence elsewhere.
 */
export function LimitBar({ visit, explain = false, brief = false }: { visit: Visit; explain?: boolean; brief?: boolean }) {
  const { copy, locale } = useCopy();
  const t = copy.account.limit;
  const { statement, price } = visit;
  const { state, percent, share, text, reported } = useLimit(visit);
  if (statement.kept === 0n && statement.owed === 0n) return null;
  const paused = state === "paused";
  return (
    <section data-testid="limit" data-state={state} className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-body font-medium" data-testid="limit-share">
          {paused ? t.paused : fill(t.title, { percent: share(percent) })}
        </h2>
        {brief && !paused ? (
          <span data-testid="limit-word" className={`text-small font-medium ${reported || state === "near" || state === "over" ? "text-danger" : "text-muted"}`}>
            {reported ? t.reported.word : t.words[state]}
          </span>
        ) : null}
      </div>
      {paused ? null : <Meter percent={percent} />}
      {/* What puts the bonds at stake is never behind a button. */}
      {brief && !reported && (state === "calm" || state === "none") ? null : (
        <p className="text-small leading-[1.4] text-muted lg:text-pretty" data-testid="limit-text">
          {text}
          {explain && (state === "near" || state === "over") ? ` ${t.swap}` : ""}
        </p>
      )}
      {explain && !paused && price.maxLtvBps > 0 ? (
        <p className="text-small leading-[1.4] text-muted lg:text-pretty" data-testid="limit-what">
          {fill(t.what, { share: formatShare(price.maxLtvBps, locale) })}
        </p>
      ) : null}
    </section>
  );
}
