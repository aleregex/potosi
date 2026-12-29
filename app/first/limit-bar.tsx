"use client";

import { useCopy } from "@/app/copy";
import { fill } from "@/lib/i18n";
import { closingValue, formatMoney, formatShare, limitUse } from "@/lib/potosi";
import { useCloseDelay } from "./figures";
import type { Visit } from "./use-statement";

/** The part of the limit in use, drawn. The figure is beside it, in words. */
export function Meter({ percent }: { percent: number }) {
  return (
    <div aria-hidden="true" className="h-2.5 overflow-hidden rounded-full bg-line">
      <div className="h-full rounded-full bg-ink" style={{ width: `${percent}%` }} data-testid="used-bar" />
    </div>
  );
}

/** How much of the limit is in use, and one sentence about what that means for the bonds. `explain` adds what else can happen near it. */
export function LimitBar({ visit: { account, statement, price }, explain = false }: { visit: Visit; explain?: boolean }) {
  const { copy, locale } = useCopy();
  const t = copy.account.limit;
  const delay = useCloseDelay();
  if (statement.kept === 0n && statement.owed === 0n) return null;
  const { state, percent, fall } = limitUse(statement, account.limit);
  const share = (whole: number) => formatShare(whole * 100, locale);
  const paused = state === "paused";
  return (
    <section data-testid="limit" data-state={state} className="flex flex-col gap-1.5">
      <h2 className="text-[15px] font-medium" data-testid="limit-share">
        {paused ? t.paused : fill(t.title, { percent: share(percent) })}
      </h2>
      {paused ? null : <Meter percent={percent} />}
      <p className="text-[14px] leading-[1.4] text-muted lg:text-pretty" data-testid="limit-text">
        {fill(t.states[state], { fall: share(fall), least: formatMoney(closingValue(statement.owed), locale), delay })}
        {explain && (state === "near" || state === "over") ? ` ${t.swap}` : ""}
      </p>
      {explain && !paused && price.maxLtvBps > 0 ? (
        <p className="text-[14px] leading-[1.4] text-muted lg:text-pretty" data-testid="limit-what">
          {fill(t.what, { share: formatShare(price.maxLtvBps, locale) })}
        </p>
      ) : null}
    </section>
  );
}
