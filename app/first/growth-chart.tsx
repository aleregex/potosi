"use client";

import { useState } from "react";
import { useCopy } from "@/app/copy";
import { fill } from "@/lib/i18n";
import { SCALE, chartPoints, growthIn, growthOver, spanOf, type Growth, type Stretch } from "@/lib/potosi";
import type { useEarning } from "./earning";
import { useFigures } from "./figures";
import type { Visit } from "./use-statement";

const WIDTH = 320;
const HEIGHT = 120;

/** How the bonds grew, over the stretch the visitor picks. Without a history of its own, what one bond did, and it says so. */
export function GrowthChart({ visit: { statement, price }, earning }: { visit: Visit; earning: ReturnType<typeof useEarning> }) {
  const { copy } = useCopy();
  const { money, fineMoney } = useFigures();
  const [picked, setPicked] = useState<Stretch>("month");
  const t = copy.account.growth;
  const { read } = earning;
  if (read === null) return earning.known ? <p className="text-[14px] text-muted">{copy.yield.noHistory}</p> : <div className="h-[212px]" />;

  const account = { operations: read.items, bonds: statement.bonds, value: statement.value };
  const over = (stretch: Stretch) => growthIn(stretch, account, read.history, price.accrual);
  const mine = over("all").of === "yours";
  const stretches: Stretch[] = ["week", "month", ...(mine ? (["all"] as const) : []), ...(statement.bonds > 0n ? (["ahead"] as const) : [])];
  const stretch = stretches.includes(picked) ? picked : "month";
  const growth = over(stretch);
  const { of, series, gained } = growth;
  const span = spanOf(series);
  const figure = of === "one" ? fineMoney : money;
  const words = span === null ? null : span.unit === "days" ? (span.count === 1 ? "day" : "days") : span.count === 1 ? "hour" : "hours";
  const caption = of === "projection" ? t.projection : words === null ? null : fill(t[of][words], { count: span!.count });

  return (
    <figure data-testid="growth" data-of={of} data-stretch={stretch} className="flex flex-col gap-2">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-3 text-[14px] text-muted">
        <span data-testid="growth-caption">{caption ?? copy.yield.noHistory}</span>
        {caption === null ? null : (
          <span data-testid="growth-gained" className={`numeric text-[16px] font-medium ${gained > 0n ? "text-positive" : "text-ink"}`}>
            {gained < 0n ? `−${figure(-gained)}` : `+${figure(gained)}`}
          </span>
        )}
      </figcaption>
      {caption === null ? <div className="h-32" /> : <Line growth={growth} least={growthOver(of === "one" ? SCALE : statement.value, price.accrual, 7)} label={fill(copy.yield.chart, { from: figure(series[0].value), to: figure(series[series.length - 1].value) })} />}
      {caption === null ? null : (
        <p className="numeric flex justify-between text-[13px] text-muted">
          <span data-testid="growth-from">{figure(series[0].value)}</span>
          <span data-testid="growth-to">
            {of === "projection" ? t.year : t.now} {figure(series[series.length - 1].value)}
          </span>
        </p>
      )}
      <div role="group" aria-label={t.label} className="flex flex-wrap gap-1">
        {stretches.map((one) => (
          <button
            key={one}
            type="button"
            data-testid={`growth-${one}`}
            aria-pressed={one === stretch}
            onClick={() => setPicked(one)}
            className="min-h-11 rounded-full px-2.5 text-[14px] sm:px-3.5 font-medium text-muted hover:bg-line/40 aria-pressed:bg-line/60 aria-pressed:text-ink"
          >
            {t.ranges[one]}
          </button>
        ))}
      </div>
    </figure>
  );
}

/** The drawing. Its height stands for `least` or more, so a few hours do not look like a climb. */
function Line({ growth: { of, series }, least, label }: { growth: Growth; least: bigint; label: string }) {
  const points = chartPoints(series, WIDTH, HEIGHT, 10, least > SCALE / 1_000_000n ? least : 1n).map((point) => point.join(" "));
  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" className="block h-32 w-full text-positive lg:h-44" role="img" aria-label={label} data-testid="growth-line">
      <polygon points={[`0 ${HEIGHT}`, ...points, `${WIDTH} ${HEIGHT}`].join(" ")} fill="currentColor" opacity={of === "projection" ? 0.04 : 0.1} />
      <polyline points={points.join(" ")} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={of === "projection" ? "5 6" : undefined} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
