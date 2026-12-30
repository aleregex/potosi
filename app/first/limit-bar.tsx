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

/**
 * How much of the limit is in use, and what that means for the bonds.
 * `explain` adds what else can happen near it. `brief` says it in a word while
 * all is well, for a card that has the sentence elsewhere.
 */
export function LimitBar({ visit, explain = false, brief = false }: { visit: Visit; explain?: boolean; brief?: boolean }) {
  const { copy, locale } = useCopy();
  const t = copy.account.limit;
  const { statement, price } = visit;
  const { state, percent, share, text } = useLimit(visit);
  if (statement.kept === 0n && statement.owed === 0n) return null;
  const paused = state === "paused";
  return (
    <section data-testid="limit" data-state={state} className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-body font-medium" data-testid="limit-share">
          {paused ? t.paused : fill(t.title, { percent: share(percent) })}
        </h2>
        {brief && !paused ? (
          <span data-testid="limit-word" className={`text-small font-medium ${state === "near" || state === "over" ? "text-danger" : "text-muted"}`}>
            {t.words[state]}
          </span>
        ) : null}
      </div>
      {paused ? null : <Meter percent={percent} />}
      {/* What puts the bonds at stake is never behind a button. */}
      {brief && (state === "calm" || state === "none") ? null : (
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
