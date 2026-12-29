"use client";

import { useState, type PointerEvent } from "react";
import { useCopy } from "@/app/copy";
import { fill } from "@/lib/i18n";
import { DAY, SCALE, chartPoints, formatDay, formatHour, growthIn, growthOver, spanOf, stretchesOf, worthOf, type Growth, type Stretch } from "@/lib/potosi";
import type { useEarning } from "./earning";
import { useFigures } from "./figures";
import type { Visit } from "./use-statement";

const WIDTH = 320;
const HEIGHT = 120;
const PLACE = "h-32 lg:h-44";
const RANGES: Stretch[] = ["week", "month", "all", "ahead"];

interface Shown {
  visit: Visit;
  earning: ReturnType<typeof useEarning>;
}

/**
 * How the account's bonds grew, over the stretch the visitor picks. A line is
 * drawn only from what happened to them: while it is read there is a grey
 * block, and an account without bonds has a sentence.
 */
export function GrowthChart({ visit, earning }: Shown) {
  const { copy } = useCopy();
  const { read, known } = earning;
  if (visit.statement.bonds === 0n) return <Empty visit={visit} text={copy.account.growth.empty} />;
  if (read === null && !known) {
    return (
      <div data-testid="growth-loading" className="flex flex-col gap-3">
        <p role="status" className="sr-only">
          {copy.account.growth.loading}
        </p>
        <div aria-hidden="true" className={`${PLACE} rounded-2xl bg-line/60 motion-safe:animate-pulse`} />
        <div aria-hidden="true" className="h-11 w-3/4 rounded-full bg-line/60 motion-safe:animate-pulse" />
      </div>
    );
  }
  if (read === null) return <p className="text-[14px] text-muted">{copy.yield.noHistory}</p>;
  return <Drawn visit={visit} read={read} />;
}

/** In the chart's place, when there is nothing of the account to draw. */
function Empty({ visit, text }: { visit: Visit; text: string }) {
  const { copy } = useCopy();
  const { fineMoney } = useFigures();
  return (
    <div data-testid="growth-empty" className={`${PLACE} flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-line px-6 text-center`}>
      <p className="text-[16px] font-medium leading-[1.4]">{text}</p>
      <p className="text-[14px] text-muted" data-testid="growth-one-bond">
        {fill(copy.account.growth.oneBond, { amount: fineMoney(worthOf(SCALE, visit.price)) })}
      </p>
    </div>
  );
}

function Drawn({ visit, read }: { visit: Visit; read: NonNullable<Shown["earning"]["read"]> }) {
  const { copy, locale } = useCopy();
  const { money, fineMoney } = useFigures();
  const [picked, setPicked] = useState<Stretch | null>(null);
  /** The moment that is being read. null: the last one. */
  const [day, setDay] = useState<number | null>(null);
  const { statement, price } = visit;
  const t = copy.account.growth;

  const account = { operations: read.items, bonds: statement.bonds, value: statement.value };
  const possible = stretchesOf(account, read.history, price.accrual);
  const whole = growthIn("all", account, read.history, price.accrual);
  const usual: Stretch = possible.includes("month") ? "month" : "all";
  const stretch = picked !== null && possible.includes(picked) ? picked : usual;
  const growth = stretch === "all" ? whole : growthIn(stretch, account, read.history, price.accrual);
  const { of, series, gained, readings } = growth;
  const ahead = of === "projection";
  const figure = of === "one" ? fineMoney : money;
  const span = spanOf(series);
  const words = span === null ? null : span.unit === "days" ? (span.count === 1 ? "day" : "days") : span.count === 1 ? "hour" : "hours";
  const drawn = ahead || (words !== null && readings.length > 1);

  const last = readings.length - 1;
  const index = day === null ? last : Math.min(day, last);
  // Within a day the date would be the same at both ends.
  const hours = drawn && readings[last].time - readings[0].time < DAY;
  const when = (time: number) => (hours ? formatHour(time, locale) : formatDay(time, locale));
  const signed = (value: bigint) => (value < 0n ? `−${figure(-value)}` : `+${figure(value)}`);
  const drawing = ahead ? t.chartAhead : of === "one" ? t.chartOne : t.chart;
  const name = (at: number) => (ahead ? (at === last ? t.year : at === 0 ? t.now : when(readings[at].time)) : at === last ? t.now : when(readings[at].time));

  return (
    <figure data-testid="growth" data-of={of} data-stretch={stretch} className="flex flex-col gap-2">
      {!drawn ? (
        <Empty visit={visit} text={of === "new" ? t.fresh : copy.yield.noHistory} />
      ) : (
        <>
          <figcaption className="flex min-h-6 flex-wrap items-baseline justify-between gap-x-3 text-[14px] text-muted">
            <span data-testid="growth-caption">
              {day !== null ? fill(t.read, { day: name(index), value: figure(readings[index].value) }) : ahead ? t.projection : of === "one" ? fill(t.one[words!], { count: span!.count }) : fill(t.yours[words!], { count: span!.count })}
            </span>
            <span data-testid="growth-gained" className={`numeric text-[16px] font-medium ${(day === null ? gained : readings[index].gained) > 0n ? "text-positive" : "text-ink"}`}>
              {signed(day === null ? gained : readings[index].gained)}
            </span>
          </figcaption>
          <Line
            growth={growth}
            least={growthOver(of === "one" ? SCALE : statement.value, price.accrual, 7)}
            label={fill(drawing, { from: name(0), to: name(last), value: figure(readings[last].value), gained: signed(gained) })}
            reading={{
              label: t.pick,
              index,
              active: day !== null,
              said: fill(t.said, { day: name(index), value: figure(readings[index].value), gained: signed(readings[index].gained) }),
              read: setDay,
            }}
          />
          <p className="numeric flex justify-between text-[13px] text-muted">
            <span data-testid="growth-from">{ahead ? `${t.now}, ${when(readings[0].time)}` : when(readings[0].time)}</span>
            <span data-testid="growth-to">{ahead ? t.year : `${t.now}, ${when(readings[last].time)}`}</span>
          </p>
        </>
      )}
      <div role="group" aria-label={t.label} className="flex flex-wrap gap-1">
        {RANGES.map((one) => (
          <button
            key={one}
            type="button"
            data-testid={`growth-${one}`}
            aria-pressed={one === stretch}
            disabled={!possible.includes(one)}
            onClick={() => {
              setPicked(one);
              setDay(null);
            }}
            className="min-h-11 rounded-full px-2.5 text-[14px] font-medium text-muted hover:bg-line/40 disabled:text-muted/50 disabled:hover:bg-transparent aria-pressed:bg-line/60 aria-pressed:text-ink sm:px-3.5"
          >
            {t.ranges[one]}
          </button>
        ))}
      </div>
    </figure>
  );
}

interface Reading {
  label: string;
  index: number;
  active: boolean;
  said: string;
  read: (index: number | null) => void;
}

/**
 * The drawing, with a point for today. Its height stands for `least` or more,
 * so a few hours do not look like a climb. A finger or a mouse over it reads
 * the nearest day, and so do the arrow keys.
 */
function Line({ growth: { of, readings }, least, label, reading }: { growth: Growth; least: bigint; label: string; reading: Reading }) {
  const ahead = of === "projection";
  const drawn = readings.map(({ time, value, gained }) => ({ time, value: of === "yours" ? gained : value }));
  const points = chartPoints(drawn, WIDTH, HEIGHT, 10, least > SCALE / 1_000_000n ? least : 1n);
  const text = points.map((point) => point.join(" "));
  const place = ([x, y]: [number, number]) => ({ left: `${(x / WIDTH) * 100}%`, top: `${(y / HEIGHT) * 100}%` });
  const today = points[ahead ? 0 : points.length - 1];

  function follow(event: PointerEvent<HTMLElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width === 0) return;
    const x = ((event.clientX - box.left) / box.width) * WIDTH;
    reading.read(points.reduce((best, point, index) => (Math.abs(point[0] - x) < Math.abs(points[best][0] - x) ? index : best), 0));
  }

  return (
    <div
      className={`relative ${PLACE} touch-pan-y`}
      data-testid="growth-area"
      onPointerDown={follow}
      onPointerMove={follow}
      onPointerLeave={(event) => {
        // A finger that is lifted leaves what it read.
        if (event.pointerType === "mouse") reading.read(null);
      }}
    >
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" className="block size-full text-positive" role="img" aria-label={label} data-testid="growth-line">
        <polygon points={[`0 ${HEIGHT}`, ...text, `${WIDTH} ${HEIGHT}`].join(" ")} fill="currentColor" opacity={ahead ? 0.04 : 0.1} />
        <polyline points={text.join(" ")} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={ahead ? "5 6" : undefined} vectorEffect="non-scaling-stroke" />
      </svg>
      <input
        type="range"
        min={0}
        max={readings.length - 1}
        step={1}
        value={reading.index}
        aria-label={reading.label}
        aria-valuetext={reading.said}
        data-testid="growth-day"
        onChange={(event) => reading.read(Number(event.target.value))}
        onBlur={() => reading.read(null)}
        className="peer pointer-events-none absolute inset-0 m-0 size-full opacity-0"
      />
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-lg peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-ink" />
      {reading.active ? <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-px bg-ink/40" style={{ left: place(points[reading.index]).left }} /> : null}
      <span aria-hidden="true" data-testid="growth-today" className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-positive" style={place(today)} />
      {reading.active ? <span aria-hidden="true" className="pointer-events-none absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-ink" style={place(points[reading.index])} /> : null}
    </div>
  );
}
