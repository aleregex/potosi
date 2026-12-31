"use client";

import { useState, type PointerEvent } from "react";
import { useCopy } from "@/app/copy";
import { fill } from "@/lib/i18n";
import { SCALE, earningBars, earningsAt, formatBar, formatMoney, worthOf, type BarUnit, type EarningBar } from "@/lib/potosi";
import type { useEarning } from "./earning";
import { FINE } from "./figures";
import { Block } from "./parts";
import type { Visit } from "./use-statement";

/** The main thing to see on the account: a card whose height does not depend on what it says, in which the bars take what the words leave. On a phone it fills what the first view has left (`FIRST_VIEW` in account-screen.tsx). */
const CARD = "flex flex-col border border-edge bg-surface";
const HEIGHT = "max-lg:min-h-[216px] max-lg:flex-1 lg:h-[clamp(360px,48svh,560px)]";
const HEIGHT_EMPTY = "max-lg:min-h-[150px] max-lg:flex-1 lg:h-[clamp(320px,43svh,520px)]";
const PLACE = "relative min-h-0 flex-1";
/** Out of the flow, so that the shares of the bars are of the height that is really there. */
const FILL = "absolute inset-0";
const UNITS: BarUnit[] = ["day", "month", "year"];
const COLUMNS = "grid auto-cols-fr grid-flow-col gap-1.5 sm:gap-2.5";
/** What is not here yet: an outline with nothing in it. */
const GHOST = "border border-edge";
/** The outlines go away little by little: the further ahead, the less there is to say. */
const fading = (ahead: number) => 0.6 - 0.07 * ahead;
/** While nothing was earned there is nothing to compare the ghosts with, and they leave the most of the card empty. */
const LOW = 0.55;

interface Shown {
  visit: Visit;
  earning: ReturnType<typeof useEarning>;
}

/**
 * What the account's bonds earn, a bar for each day, month or year, with the
 * running one in the middle. A solid bar is what they really earned. What is
 * still to come is a ghost, an outline alone, and what was before the bonds is
 * empty. The one strong figure is what was earned in the running one; a quiet
 * line under it says what a whole one brings at today's rate. While the history
 * is read there are grey bars, and an account without bonds has a sentence over
 * bars that are only an outline.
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
        <Block className="h-14 w-1/2" />
        <div aria-hidden="true" className={PLACE}>
          <div className={`${COLUMNS} ${FILL} items-end`}>
            {[30, 45, 38, 60, 52, 70, 64, 80, 74, 88].map((height) => (
              <span key={height} className="bg-line motion-safe:animate-pulse" style={{ height: `${height}%` }} />
            ))}
          </div>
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
      <div aria-hidden="true" className={PLACE}>
        <div className={`${COLUMNS} ${FILL} items-end`}>
          {[18, 22, 27, 32, 38, 45, 53, 62, 72, 84].map((height) => (
            <span key={height} className="border border-b-0 border-dashed border-line" style={{ height: `${height}%` }} />
          ))}
        </div>
      </div>
    </div>
  );
}

function Drawn({ visit, read }: Pick<Shown, "visit"> & { read: Shown["earning"]["read"] }) {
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
  // Before the bonds came there is nothing to read.
  const first = bars.findIndex(({ when }) => when !== "before");
  const index = picked ?? running;
  // Until something is known of the bonds, the running one is only expected too.
  const isAhead = ({ when }: EarningBar) => when === "ahead" || known !== "all";
  // A day is often under a dollar: then two decimals more, or every bar would read the same.
  const money = (value: bigint) => {
    const size = value < 0n ? -value : value;
    const text = formatMoney(size, locale, size < SCALE ? FINE : 2);
    // "Less than $0.0001" takes no sign.
    return value < 0n ? `−${text}` : text.startsWith("$") ? `+${text}` : text;
  };
  /** What a whole day, month or year brings at today's rate: the projection of the unit that is shown. */
  const whole = { caption: fill(t.ahead, { when: copy.yield[unit] }), amount: money(earningsAt(single ? oneBond : statement.value, price.accrual)[unit]) };
  // With nothing earned yet, the running bar has only that to say.
  const isWhole = (bar: EarningBar) => bar.when === "now" && known !== "all";
  const captionOf = (bar: EarningBar) => isWhole(bar) ? whole.caption : fill(isAhead(bar) ? t.ahead : bar.when === "now" ? t.soFar : t.past, { when: bar.when === "now" ? t.now[unit] : formatBar(bar.from, unit, locale, true) });
  const amountOf = (bar: EarningBar) => isWhole(bar) ? whole.amount : money(isAhead(bar) ? bar.expected : bar.earned);
  const said = (bar: EarningBar) => fill(t.said, { caption: captionOf(bar), amount: amountOf(bar) });
  const shown = bars[index];

  function follow(event: PointerEvent<HTMLElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width === 0) return;
    const at = Math.floor(((event.clientX - box.left) / box.width) * bars.length);
    setPicked(Math.max(first, Math.min(bars.length - 1, at)));
  }

  return (
    <figure data-testid="growth" data-of={of} data-known={known} data-unit={unit} aria-label={t.title} className={`${CARD} ${HEIGHT} gap-3 p-4 lg:p-5`}>
      <figcaption className="flex flex-col">
        <span data-testid="growth-caption" className="text-note text-muted">
          {captionOf(shown)}
        </span>
        <span data-testid="growth-gained" className={`numeric text-[32px] font-semibold leading-[1.15] tracking-[-0.03em] lg:text-[40px] ${isAhead(shown) ? "text-muted" : "text-positive"}`}>
          {amountOf(shown)}
        </span>
        {/* Beside what is itself only expected the projection would say the same twice. Its line stays, so that nothing moves. */}
        {known !== "all" ? (
          <span className="text-note leading-[1.35] text-muted" data-testid={known === "new" ? "growth-empty" : "growth-unknown"}>
            {known === "new" ? t.fresh : copy.yield.noHistory}
          </span>
        ) : (
          <span className="min-h-[1.35em] text-note leading-[1.35] text-muted">
            {isAhead(shown) ? null : (
              <span data-testid="growth-whole">
                {whole.caption} <span className="numeric">{whole.amount}</span>
              </span>
            )}
          </span>
        )}
      </figcaption>
      <div
        className={`${PLACE} touch-pan-y border-b border-edge`}
        data-testid="growth-area"
        onPointerDown={follow}
        onPointerMove={follow}
        onPointerLeave={(event) => {
          // A finger that is lifted leaves what it read.
          if (event.pointerType === "mouse") setPicked(null);
        }}
      >
        <div role="img" aria-label={fill(single ? t.chartOne : t.chart, { read: said(bars[running]) })} data-testid="growth-bars" className={`${COLUMNS} ${FILL}`}>
          {bars.map((bar, at) => (
            <Bar key={bar.from} bar={bar} ahead={isAhead(bar)} read={at === index} further={at - running} tall={known === "all" ? 1 : LOW} />
          ))}
        </div>
        <input
          type="range"
          min={first}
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
      <div role="group" aria-label={t.label} className="-mb-2 -ml-2 -mt-2 flex">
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
    </figure>
  );
}

/** What is expected, hollow, with what was really earned solid inside it. A place from before the bonds has neither. */
function Bar({ bar, ahead, read, further, tall }: { bar: EarningBar; ahead: boolean; read: boolean; further: number; tall: number }) {
  const { earnedShare, expectedShare, when } = bar;
  const kind = when === "before" ? "none" : ahead ? "expected" : "earned";
  return (
    <span data-testid="growth-bar" data-when={when} data-kind={kind} className={`relative block h-full ${read ? "bg-desk" : ""}`}>
      {kind === "expected" || when === "now" ? <span data-testid="growth-ghost" className={`absolute inset-x-0 bottom-0 border-b-0 ${GHOST}`} style={{ height: `${expectedShare * tall * 100}%`, opacity: fading(further) }} /> : null}
      {kind === "earned" ? <span data-testid="growth-earned" className="absolute inset-x-0 bottom-0 min-h-[2px] bg-positive" style={{ height: `${earnedShare * 100}%` }} /> : null}
    </span>
  );
}

/** What the bars mean, and that nothing ahead is guaranteed: with what explains the figure of the place. */
export function GrowthLegend() {
  const t = useCopy().copy.account.growth;
  return (
    <ul className="flex flex-col gap-2" data-testid="growth-legend">
      <li className="flex items-center gap-2.5">
        <span aria-hidden="true" className="size-3 shrink-0 bg-positive" />
        {t.earned}
      </li>
      <li className="flex items-center gap-2.5">
        <span aria-hidden="true" className={`size-3 shrink-0 ${GHOST}`} />
        {t.expected}
      </li>
    </ul>
  );
}
