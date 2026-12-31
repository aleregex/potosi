"use client";

import { useState, type PointerEvent } from "react";
import { useCopy } from "@/app/copy";
import { fill } from "@/lib/i18n";
import { SCALE, earningBars, formatBar, formatMoney, formatYearlyRate, worthOf, type BarUnit, type EarningBar } from "@/lib/potosi";
import type { useEarning } from "./earning";
import { FINE } from "./figures";
import { Info } from "./info";
import { Block } from "./parts";
import type { Visit } from "./use-statement";

/** The main thing to see on the account: a card whose height does not depend on what it says, in which the bars take what the words leave. */
const CARD = "flex flex-col border border-edge bg-surface";
const HEIGHT = "h-[clamp(320px,44svh,420px)] lg:h-[clamp(360px,48svh,560px)]";
/** Two buttons, one over the other, are under it, and are seen without scrolling. */
const HEIGHT_EMPTY = "h-[clamp(260px,40svh,400px)] lg:h-[clamp(320px,43svh,520px)]";
const PLACE = "min-h-0 flex-1";
const UNITS: BarUnit[] = ["day", "month", "year"];
const COLUMNS = "grid auto-cols-fr grid-flow-col gap-1.5 sm:gap-2.5";
/** What is not here yet: hardly there, slanted hairlines inside another one. */
const AHEAD = "border border-line bg-[repeating-linear-gradient(135deg,transparent_0_6px,color-mix(in_srgb,var(--line)_60%,transparent)_6px_7px)]";

interface Shown {
  visit: Visit;
  earning: ReturnType<typeof useEarning>;
}

/**
 * What the account's bonds earn, a bar for each day, month or year. A solid
 * bar is what they really earned. What is still to come is a faint outline,
 * and says that it is only expected. While the history is read there are grey
 * bars, and an account without bonds has a sentence over bars that are only an outline.
 */
export function GrowthChart({ visit, earning }: Shown) {
  const { copy } = useCopy();
  const { read, known } = earning;
  if (visit.statement.bonds === 0n) return <Empty />;
  if (read === null && !known) {
    return (
      <div data-testid="growth-loading" className={`${CARD} ${HEIGHT} gap-3 p-4 lg:p-5`}>
        <p role="status" className="sr-only">
          {copy.account.growth.loading}
        </p>
        <Block className="h-5 w-1/2" />
        <div aria-hidden="true" className={`${COLUMNS} ${PLACE} items-end`}>
          {[30, 45, 38, 60, 52, 70, 64, 80, 74, 88].map((height) => (
            <span key={height} className="bg-line motion-safe:animate-pulse" style={{ height: `${height}%` }} />
          ))}
        </div>
        <Block className="h-11 w-full" />
      </div>
    );
  }
  return <Drawn visit={visit} read={read} />;
}

/** In the chart's place, when there is nothing of the account to draw. */
function Empty() {
  const { copy } = useCopy();
  return (
    <div className={`${CARD} ${HEIGHT_EMPTY} px-4 pt-5 lg:px-5 lg:pt-6`}>
      <p data-testid="growth-empty" className="max-w-[300px] text-balance font-serif text-title font-semibold leading-[1.2] lg:max-w-[420px] lg:text-[30px]">
        {copy.account.growth.empty}
      </p>
      <div aria-hidden="true" className={`${COLUMNS} ${PLACE} items-end`}>
        {[18, 22, 27, 32, 38, 45, 53, 62, 72, 84].map((height) => (
          <span key={height} className="border border-b-0 border-dashed border-line" style={{ height: `${height}%` }} />
        ))}
      </div>
    </div>
  );
}

function Drawn({ visit, read }: { visit: Visit; read: Shown["earning"]["read"] }) {
  const { copy, locale } = useCopy();
  const [unit, setUnit] = useState<BarUnit>("day");
  /** The bar that is being read. null: the one that is running. */
  const [picked, setPicked] = useState<number | null>(null);
  const { statement, price } = visit;
  const t = copy.account.growth;

  const oneBond = worthOf(SCALE, price);
  const account = { operations: read?.items ?? [], bonds: statement.bonds, value: statement.value };
  const { of, known, bars } = earningBars(unit, account, read?.history ?? null, price.accrual, read?.history.now ?? price.now, oneBond);

  const single = of === "one";
  const running = bars.findIndex(({ when }) => when === "now");
  const index = picked ?? running;
  // Until something is known of the bonds, the running one is only expected too.
  const isAhead = ({ when }: EarningBar) => when === "ahead" || known !== "all";
  // A day is often under a dollar: then two decimals more, or every bar would read the same.
  const money = (value: bigint) => {
    const size = value < 0n ? -value : value;
    const text = formatMoney(size, locale, size < SCALE ? FINE : 2);
    return value < 0n ? `−${text}` : `+${text}`;
  };
  const captionOf = (bar: EarningBar) => fill(isAhead(bar) ? t.ahead : bar.when === "now" ? t.soFar : t.past, { when: bar.when === "now" ? t.now[unit] : formatBar(bar.from, unit, locale, true) });
  const amountOf = (bar: EarningBar) => money(isAhead(bar) ? bar.expected : bar.earned);
  const said = (bar: EarningBar) => fill(t.said, { caption: captionOf(bar), amount: amountOf(bar) });
  const shown = bars[index];

  function follow(event: PointerEvent<HTMLElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width === 0) return;
    const at = Math.floor(((event.clientX - box.left) / box.width) * bars.length);
    setPicked(Math.max(0, Math.min(bars.length - 1, at)));
  }

  return (
    <figure data-testid="growth" data-of={of} data-known={known} data-unit={unit} className={`${CARD} ${HEIGHT} gap-3 p-4 lg:p-5`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-body font-semibold">{t.title}</h2>
        <Info about={t.title} testId="growth-info">
          <ul className="flex flex-col gap-2" data-testid="growth-legend">
            {known === "all" ? (
              <li className="flex items-center gap-2.5">
                <span aria-hidden="true" className="size-3 shrink-0 bg-positive" />
                {t.earned}
              </li>
            ) : null}
            <li className="flex items-center gap-2.5">
              <span aria-hidden="true" className={`size-3 shrink-0 ${AHEAD} border-muted`} />
              {t.expected}
            </li>
          </ul>
        </Info>
      </div>
      {known === "all" ? null : (
        <p className="text-small leading-[1.4]" data-testid={known === "new" ? "growth-empty" : "growth-unknown"}>
          {known === "new" ? t.fresh : copy.yield.noHistory}
        </p>
      )}
      <figcaption className="flex flex-col">
        <span data-testid="growth-caption" className="text-note text-muted">
          {captionOf(shown)}
        </span>
        <span className="flex flex-wrap items-baseline gap-x-2.5">
          <span data-testid="growth-gained" className={`numeric text-[32px] font-semibold leading-[1.15] tracking-[-0.03em] lg:text-[40px] ${isAhead(shown) ? "text-muted" : "text-positive"}`}>
            {amountOf(shown)}
          </span>
          {shown.when === "now" && known === "all" ? (
            <span className="numeric text-note text-muted" data-testid="growth-whole">
              {fill(t.whole, { amount: money(shown.expected) })}
            </span>
          ) : null}
        </span>
      </figcaption>
      <div
        className={`relative ${PLACE} touch-pan-y border-b border-edge`}
        data-testid="growth-area"
        onPointerDown={follow}
        onPointerMove={follow}
        onPointerLeave={(event) => {
          // A finger that is lifted leaves what it read.
          if (event.pointerType === "mouse") setPicked(null);
        }}
      >
        <div role="img" aria-label={fill(single ? t.chartOne : t.chart, { read: said(bars[running]) })} data-testid="growth-bars" className={`${COLUMNS} h-full`}>
          {bars.map((bar, at) => (
            <Bar key={bar.from} bar={bar} ahead={isAhead(bar)} read={at === index} />
          ))}
        </div>
        <input
          type="range"
          min={0}
          max={bars.length - 1}
          step={1}
          value={index}
          aria-label={t.pick}
          aria-valuetext={said(shown)}
          data-testid="growth-day"
          onChange={(event) => setPicked(Number(event.target.value))}
          onBlur={() => setPicked(null)}
          className="peer pointer-events-none absolute inset-0 m-0 size-full opacity-0"
        />
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-ink" />
      </div>
      <div aria-hidden="true" data-testid="growth-names" className={`${COLUMNS} numeric -mt-3 text-center text-caps`}>
        {bars.map((bar, at) => (
          <span key={bar.from} className={`border-t-2 pt-1 ${at === running ? "border-ink" : "border-transparent"} ${at === index || at === running ? "font-semibold text-ink" : "text-muted"}`}>
            {formatBar(bar.from, unit, locale)}
          </span>
        ))}
      </div>
      {single ? <p className="text-note text-muted">{t.one}</p> : null}
      <div className="-mb-2 flex items-center justify-between gap-3">
        <div role="group" aria-label={t.label} className="-ml-2 flex">
          {UNITS.map((one) => (
            <button
              key={one}
              type="button"
              data-testid={`growth-by-${one}`}
              aria-pressed={one === unit}
              onClick={() => {
                setUnit(one);
                setPicked(null);
              }}
              className="min-h-11 px-2 text-note text-muted hover:text-ink aria-pressed:font-semibold aria-pressed:text-ink [&>span]:aria-pressed:shadow-[0_2px_0_var(--ink)]"
            >
              <span className="pb-1">{t.units[one]}</span>
            </button>
          ))}
        </div>
        <p className="numeric text-note text-muted" data-testid="growth-rate">
          {fill(copy.account.rate, { rate: formatYearlyRate(price.accrual.ratePerDay, locale) })}
        </p>
      </div>
    </figure>
  );
}

/** What is expected, hollow, with what was really earned solid inside it. */
function Bar({ bar, ahead, read }: { bar: EarningBar; ahead: boolean; read: boolean }) {
  const { earnedShare, expectedShare, when } = bar;
  return (
    <span data-testid="growth-bar" data-when={when} data-kind={ahead ? "expected" : "earned"} className={`relative block h-full ${read ? "bg-desk" : ""}`}>
      {ahead || when === "now" ? <span className={`absolute inset-x-0 bottom-0 border-b-0 ${AHEAD}`} style={{ height: `${expectedShare * 100}%` }} /> : null}
      {ahead ? null : <span className="absolute inset-x-0 bottom-0 min-h-[2px] bg-positive" style={{ height: `${earnedShare * 100}%` }} />}
    </span>
  );
}
