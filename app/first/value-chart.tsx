"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { SCALE, chartPoints, formatMoney, formatYearlyRate, growthOver, paceOf, spanOf, valueSeries } from "@/lib/potosi";

const WIDTH = 320;
const HEIGHT = 96;
const DAYS = 30;

/** What a day changes is far under a cent, so one bond is written with two decimals more. */
export const FINE = 4;

/** The value of one bond over the days the network can tell, up to thirty, and what it was then. */
export function ValueChart() {
  const { copy, locale } = useCopy();
  const { snapshot } = usePotosi();
  const { data, failed } = useFollowing((client) => client.officialValues());
  const t = copy.yield;
  const none = (
    <p className="text-[14px] text-muted" data-testid="chart-caption">
      {t.noHistory}
    </p>
  );
  if (failed && data === null) return none;
  if (data === null || snapshot === null) return <div className="h-[130px]" />;

  const series = valueSeries(data, snapshot.price.accrual, SCALE, DAYS);
  const span = spanOf(series);
  if (span === null) return none;
  const money = (value: bigint) => formatMoney(value, locale, FINE);
  const [first, last] = [series[0].value, series[series.length - 1].value];
  const words = span.unit === "days" ? (span.count === 1 ? t.then.day : t.then.days) : span.count === 1 ? t.then.hour : t.then.hours;
  const month = growthOver(first, snapshot.price.accrual, DAYS);
  const pace = paceOf(series);
  const paceWords = pace !== null && pace <= 0n ? t.paceNone : span.count === 1 ? t.paceDay : t.pace;
  const yearly = (perDay: bigint) => formatYearlyRate(perDay, locale);
  const line = chartPoints(series, WIDTH, HEIGHT, 8, month).map((point) => point.join(" "));
  return (
    <figure className="mt-1">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" className="block h-24 w-full text-positive" role="img" aria-label={fill(t.chart, { from: money(first), to: money(last) })} data-testid="value-chart">
        <polygon points={[`0 ${HEIGHT}`, ...line, `${WIDTH} ${HEIGHT}`].join(" ")} fill="currentColor" opacity="0.1" />
        <polyline points={line.join(" ")} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        <path d={`M0 ${HEIGHT - 0.5}H${WIDTH}`} className="stroke-line" />
      </svg>
      <figcaption className="mt-2 text-[15px]">
        <span data-testid="chart-caption">{fill(words, { count: span.count, amount: money(first) })}</span>
        {pace === null ? null : (
          <span className="mt-1 block text-[14px] leading-[1.4] text-muted" data-testid="chart-pace">
            {fill(paceWords, { count: span.count, pace: pace > 0n ? yearly(pace) : "", rate: yearly(snapshot.price.accrual.ratePerDay) })}
          </span>
        )}
      </figcaption>
    </figure>
  );
}
