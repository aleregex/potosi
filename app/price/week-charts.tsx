import type { ReactNode } from "react";
import { formatAmount, weekdayName, type WeekPoint } from "@/lib/potosi";

// A narrow viewBox keeps the labels readable when the chart scales down to a phone.
const WIDTH = 360;
const HEIGHT = 220;
const LEFT = 46;
const RIGHT = 8;
const TOP = 28;
const BOTTOM = 34;
const PLOT_WIDTH = WIDTH - LEFT - RIGHT;
const PLOT_HEIGHT = HEIGHT - TOP - BOTTOM;
const DAY_SECS = 86_400;

interface Scales {
  x: (time: number) => number;
  y: (value: number) => number;
}

function scalesFor(points: WeekPoint[], min: number, max: number): Scales {
  const start = points[0].time;
  const span = points[points.length - 1].time - start;
  return {
    x: (time) => LEFT + (Math.min(Math.max(time - start, 0), span) / span) * PLOT_WIDTH,
    y: (value) => TOP + ((max - value) / (max - min)) * PLOT_HEIGHT,
  };
}

/** A line that holds each value until the next one. */
function stepPath(points: WeekPoint[], value: (point: WeekPoint) => number | null, { x, y }: Scales): string {
  let path = "";
  let drawing = false;
  for (const point of points) {
    const current = value(point);
    if (current === null) {
      drawing = false;
      continue;
    }
    const px = x(point.time).toFixed(2);
    const py = y(current).toFixed(2);
    path += drawing ? `H${px}V${py}` : `M${px} ${py}`;
    drawing = true;
  }
  return path;
}

/** UTC days that fall inside the week, clipped to it. */
function daysOf(points: WeekPoint[]) {
  const start = points[0].time;
  const end = points[points.length - 1].time;
  const days = [];
  for (let midnight = Math.floor(start / DAY_SECS) * DAY_SECS; midnight < end; midnight += DAY_SECS) {
    const name = weekdayName(midnight);
    days.push({
      from: Math.max(midnight, start),
      to: Math.min(midnight + DAY_SECS, end),
      name: name.slice(0, 3),
      weekend: name === "Saturday" || name === "Sunday",
    });
  }
  return days;
}

interface FrameProps {
  points: WeekPoint[];
  scales: Scales;
  ticks: Array<{ value: number; label: string }>;
  /** null leaves the marker out. */
  now: number | null;
  label: string;
  axisTitle: string;
  testId: string;
  markerTestId: string;
  children: ReactNode;
}

/** Axes, weekend shading and the marker for the demo clock, shared by both charts. */
function Frame({ points, scales, ticks, now, label, axisTitle, testId, markerTestId, children }: FrameProps) {
  const { x, y } = scales;
  const marker = now === null ? null : x(now);
  const bottom = TOP + PLOT_HEIGHT;
  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="mx-auto h-auto w-full max-w-xl" role="img" aria-label={label} data-testid={testId}>
      <text x={2} y={10} fontSize={10} className="fill-muted">
        {axisTitle}
      </text>
      {daysOf(points).map((day) => {
        const from = x(day.from);
        const width = x(day.to) - from;
        return (
          <g key={day.from}>
            {day.weekend ? <rect x={from} y={TOP} width={width} height={PLOT_HEIGHT} className="fill-silver-light" /> : null}
            {width > 20 ? (
              <text x={from + width / 2} y={bottom + 13} textAnchor="middle" fontSize={10} className={day.weekend ? "fill-ink font-semibold" : "fill-muted"}>
                {day.name}
              </text>
            ) : null}
          </g>
        );
      })}
      <text x={LEFT + PLOT_WIDTH / 2} y={HEIGHT - 4} textAnchor="middle" fontSize={10} className="fill-muted">
        Day (UTC), weekend shaded
      </text>
      {ticks.map((tick) => (
        <g key={tick.label}>
          <line x1={LEFT} x2={WIDTH - RIGHT} y1={y(tick.value)} y2={y(tick.value)} className="stroke-line" />
          <text x={LEFT - 4} y={y(tick.value) + 3} textAnchor="end" fontSize={10} className="fill-muted">
            {tick.label}
          </text>
        </g>
      ))}
      <line x1={LEFT} x2={WIDTH - RIGHT} y1={bottom} y2={bottom} className="stroke-muted" />
      {children}
      {marker === null ? null : (
        <>
          <line x1={marker} x2={marker} y1={TOP} y2={bottom} className="stroke-ink" strokeWidth={1} strokeDasharray="2 2" data-testid={markerTestId} />
          <text x={Math.min(Math.max(marker, LEFT + 10), WIDTH - RIGHT - 10)} y={TOP - 4} textAnchor="middle" fontSize={10} className="fill-ink font-semibold">
            now
          </text>
        </>
      )}
    </svg>
  );
}

const SERIES = [
  { name: "Official price, without interest", className: "stroke-silver", width: 6, dash: undefined, value: (point: WeekPoint) => point.nav },
  { name: "Official price, with interest added", className: "stroke-mint", width: 2.5, dash: undefined, value: (point: WeekPoint) => point.navAccrued },
  { name: "Market price (middle of 3 sources)", className: "stroke-ink", width: 1.5, dash: "5 3", value: (point: WeekPoint) => point.oracleMedian },
];

export function PriceChart({ points, now }: { points: WeekPoint[]; now: number | null }) {
  const values = points.flatMap((point) => SERIES.map((series) => series.value(point))).filter((value) => value !== null);
  const numbers = values.map(Number);
  const low = Math.min(...numbers);
  const high = Math.max(...numbers);
  const pad = (high - low) * 0.08 || 1;
  const scales = scalesFor(points, low - pad, high + pad);
  const ticks = [0, 1, 2, 3].map((step) => {
    const value = Math.round(low + ((high - low) * step) / 3);
    return { value, label: formatAmount(BigInt(value), { minDecimals: 4, maxDecimals: 4 }) };
  });

  return (
    <>
      <Frame
        points={points}
        scales={scales}
        ticks={ticks}
        now={now}
        label="Official price without interest, official price with interest added and market price over a simulated week. The official price without interest steps up on business days and stays flat over the weekend while the one with interest added keeps rising slowly."
        axisTitle="Dollars per bond"
        testId="price-chart"
        markerTestId="chart-now-marker"
      >
        {SERIES.map((series) => (
          <path
            key={series.name}
            d={stepPath(points, (point) => {
              const value = series.value(point);
              return value === null ? null : Number(value);
            }, scales)}
            fill="none"
            className={series.className}
            strokeWidth={series.width}
            strokeDasharray={series.dash}
          />
        ))}
      </Frame>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
        {SERIES.map((series) => (
          <li key={series.name} className="flex items-center gap-1.5">
            <svg width="24" height="8" aria-hidden="true">
              <line x1="0" x2="24" y1="4" y2="4" className={series.className} strokeWidth={series.width} strokeDasharray={series.dash} />
            </svg>
            {series.name}
          </li>
        ))}
      </ul>
    </>
  );
}

export function LimitChart({ points, now }: { points: WeekPoint[]; now: number | null }) {
  const scales = scalesFor(points, 7800, 9200);
  return (
    <Frame
      points={points}
      scales={scales}
      ticks={[8000, 8500, 9000].map((value) => ({ value, label: `${value / 100}%` }))}
      now={now}
      label="Borrowing limit over a simulated week. It starts at 90%, falls over the weekend to about 80% and returns to 90% with Monday's official price."
      axisTitle="Borrowing limit, share of the bond's value"
      testId="limit-chart"
      markerTestId="limit-now-marker"
    >
      <path d={stepPath(points, (point) => point.maxLtvBps, scales)} fill="none" className="stroke-mint" strokeWidth={2.5} />
    </Frame>
  );
}
