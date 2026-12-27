"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { chartPoints, formatMoney, growthOver, spanOf, valueSeries } from "@/lib/potosi";

const WIDTH = 320;
const HEIGHT = 36;
const DAYS = 30;

/** The value of the visitor's bonds over the days the network can tell, up to thirty. */
export function ValueChart({ bonds }: { bonds: bigint }) {
  const { copy, locale } = useCopy();
  const { snapshot } = usePotosi();
  const { data, failed } = useFollowing((client) => client.officialValues());
  const t = copy.account;
  if (failed && data === null) return <p className="text-[12px] text-muted">{t.chartNone}</p>;
  if (data === null || snapshot === null) return <div className="h-[56px] lg:h-[60px]" />;

  const series = valueSeries(data, snapshot.price.accrual, bonds, DAYS);
  const span = spanOf(series);
  if (span === null) {
    return (
      <p className="text-[12px] text-muted" data-testid="chart-caption">
        {t.chartNone}
      </p>
    );
  }
  const text = span.unit === "days" ? (span.count === 1 ? t.chartDay : t.chartDays) : span.count === 1 ? t.chartHour : t.chartHours;
  const caption = fill(text, { count: span.count });
  const ends = fill(t.chartEnds, { from: formatMoney(series[0].value, locale), to: formatMoney(series[series.length - 1].value, locale) });
  const month = growthOver(series[0].value, snapshot.price.accrual, DAYS);
  const line = chartPoints(series, WIDTH, HEIGHT, 6, month).map((point) => point.join(" "));
  return (
    <figure className="mt-1">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" className="block h-9 w-full lg:h-10 text-positive" role="img" aria-label={`${caption}. ${ends}`} data-testid="value-chart">
        <polygon points={[`0 ${HEIGHT}`, ...line, `${WIDTH} ${HEIGHT}`].join(" ")} fill="currentColor" opacity="0.1" />
        <polyline points={line.join(" ")} fill="none" stroke="currentColor" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
        <path d={`M0 35.5H${WIDTH}`} className="stroke-line" />
      </svg>
      <figcaption className="mt-1 text-[12px] text-muted" data-testid="chart-caption">
        {caption}
      </figcaption>
    </figure>
  );
}
