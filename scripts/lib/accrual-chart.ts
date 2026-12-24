/** Draws docs/evidence/accrual-history.svg. Plain text in, plain text out. */
import { DAY, DEFAULT_PARAMS, HOUR } from "../../lib/potosi/params.ts";
import { navAccrued } from "../../lib/potosi/pricing.ts";
import { MILLI, silence, skipUpdates, toNav, type Analysis, type Comparison, type Point } from "./accrual.ts";

const WIDTH = 960;
const LEFT = 78;
const RIGHT = 24;

interface Scale {
  x: (secs: number) => number;
  y: (value: number) => number;
}

const f = (n: number) => n.toFixed(1);
const dollars = (nav: bigint) => Number(nav) / 1e7;

function scale(x0: number, x1: number, y0: number, y1: number, top: number, height: number): Scale {
  return {
    x: (secs) => LEFT + ((secs - x0) / (x1 - x0)) * (WIDTH - LEFT - RIGHT),
    y: (value) => top + height - ((value - y0) / (y1 - y0)) * height,
  };
}

/** Round steps that give about `count` lines between two values. */
function ticks(low: number, high: number, count: number): number[] {
  const rough = (high - low) / count;
  const unit = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * unit).find((s) => s >= rough)!;
  const first = Math.ceil(low / step - 1e-9);
  const last = Math.floor(high / step + 1e-9);
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
}

function days(from: number, to: number, keep: (date: Date) => boolean): number[] {
  const found: number[] = [];
  for (let t = Math.ceil(from / DAY) * DAY; t <= to; t += DAY) if (keep(new Date(t * 1000))) found.push(t);
  return found;
}

// Spelled out: Intl's short names change between versions of Node.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const month = (secs: number) => MONTHS[new Date(secs * 1000).getUTCMonth()];
const day = (secs: number) => {
  const date = new Date(secs * 1000);
  return `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${month(secs)}`;
};

function frame(
  s: Scale,
  top: number,
  height: number,
  title: string,
  note: string,
  yTicks: number[],
  yText: (value: number) => string,
  xTicks: number[],
  xText: (secs: number) => string,
): string {
  const lines = yTicks.map(
    (v) =>
      `<line class="grid" x1="${LEFT}" x2="${WIDTH - RIGHT}" y1="${f(s.y(v))}" y2="${f(s.y(v))}"/>` +
      `<text class="soft" x="${LEFT - 8}" y="${f(s.y(v) + 4)}" text-anchor="end">${yText(v)}</text>`,
  );
  const marks = xTicks.map(
    (t) => `<text class="soft" x="${f(s.x(t))}" y="${top + height + 18}" text-anchor="middle">${xText(t)}</text>`,
  );
  return [
    `<text class="title" x="24" y="${top - 34}">${title}</text>`,
    `<text class="soft" x="24" y="${top - 15}">${note}</text>`,
    ...lines,
    ...marks,
  ].join("\n");
}

/** The price a contract would have used: up from each value, then on to the next. */
function accrualPath(points: Point[], s: Scale): string {
  const commands = points.slice(0, -1).flatMap((from, i) => {
    const next = points[i + 1];
    const end = navAccrued(toNav(from.value), next.writtenAt - from.timestamp, DEFAULT_PARAMS);
    return [
      `${f(s.x(from.timestamp))},${f(s.y(dollars(toNav(from.value))))}`,
      `${f(s.x(next.timestamp))},${f(s.y(dollars(end)))}`,
    ];
  });
  return `<polyline class="path" points="${commands.join(" ")}"/>`;
}

const dots = (points: Point[], s: Scale, r: number) =>
  points
    .map((p) => `<circle class="dot" cx="${f(s.x(p.timestamp))}" cy="${f(s.y(dollars(toNav(p.value))))}" r="${r}"/>`)
    .join("");

export function renderChart(a: Analysis): string {
  const { points } = a;
  const [first, last] = [points[0], points[points.length - 1]];
  const range = (list: Point[]): [number, number] => {
    const values = list.map((p) => dollars(toNav(p.value)));
    const margin = (Math.max(...values) - Math.min(...values)) * 0.08;
    return [Math.min(...values) - margin, Math.max(...values) + margin];
  };

  const top1 = 116;
  const [low1, high1] = range(points);
  const s1 = scale(first.timestamp, last.timestamp, low1, high1, top1, 200);
  const months = days(first.timestamp, last.timestamp, (d) => d.getUTCDate() === 1);

  // The days around the largest overshoot, where the two can be told apart.
  const worst = a.single.worst ?? skipUpdates(points, 0)[0];
  const near = points.filter(
    (p) => p.timestamp >= worst.from.timestamp - 6 * DAY && p.timestamp <= worst.to.timestamp + 6 * DAY,
  );
  const top2 = 416;
  const [low2, high2] = range(near);
  const s2 = scale(near[0].timestamp, near[near.length - 1].timestamp, low2, high2, top2, 200);

  const top3 = 716;
  const short = skipUpdates(points, 0);
  const long = silence(points, 72 * HOUR);
  const gaps = [...short, ...long].map((c) => c.error / MILLI);
  const s3 = scale(first.timestamp, last.timestamp, Math.min(...gaps) - 0.1, Math.max(...gaps) + 0.1, top3, 160);
  const line = (list: Comparison[], name: string) =>
    `<polyline class="${name}" points="${list
      .map((c) => `${f(s3.x(c.to.timestamp))},${f(s3.y(c.error / MILLI))}`)
      .join(" ")}"/>`;
  const zero = s3.y(0);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} 920" role="img" aria-labelledby="t d">
<title id="t">Accrual price against the official value of USTRY</title>
<desc id="d">${points.length} official values. The accrual price is close to every one of them, and above the next one in ${a.single.overshoots} of ${a.single.count} updates. The numbers are in docs/accrual.md.</desc>
<style>
svg{--bg:#fff;--ink:#191919;--soft:#666;--grid:#e6e6e6;--one:#257de0;--two:#f47230}
@media (prefers-color-scheme:dark){svg{--bg:#191919;--ink:#efefef;--soft:#9c9c9c;--grid:#333;--one:#338ced;--two:#e76624}}
text{font:13px system-ui,-apple-system,"Segoe UI",sans-serif;fill:var(--ink)}
.title{font-size:16px;font-weight:600}.soft{fill:var(--soft)}
.grid{stroke:var(--grid)}.zero{stroke:var(--soft)}
.path,.long,.short{fill:none;stroke-width:2;stroke-linejoin:round}
.path,.long{stroke:var(--two)}.short{stroke:var(--one)}
.dot{fill:var(--one)}.big .dot{stroke:var(--bg);stroke-width:1.5}
</style>
<rect width="${WIDTH}" height="920" fill="var(--bg)"/>
<circle class="dot" cx="30" cy="28" r="4"/><text x="42" y="32">Official value</text>
<line class="path" x1="150" x2="174" y1="28" y2="28"/><text x="182" y="32">Accrual price between official values</text>
${frame(s1, top1, 200, "The whole history", "Dollars per bond. At this size the line hides behind the points.", ticks(low1, high1, 4), (v) => v.toFixed(3), months, month)}
${accrualPath(points, s1)}
${dots(points, s1, 1.6)}
${frame(s2, top2, 200, "The days around the largest overshoot", "Dollars per bond, days in UTC. The line climbs past the value that arrives next, then drops to it.", ticks(low2, high2, 4), (v) => v.toFixed(4), days(near[0].timestamp, near[near.length - 1].timestamp, (d) => (d.getTime() / 1000 / DAY) % 2 === 0), day)}
${accrualPath(near, s2)}
<g class="big">${dots(near, s2, 4)}</g>
${frame(s3, top3, 160, "How far the accrual price was from the official value", "Basis points, by the date of the official value. Above 0 the accrual price was too high.", ticks(Math.min(...gaps), Math.max(...gaps), 4), (v) => v.toFixed(1), months, month)}
<line class="zero" x1="${LEFT}" x2="${WIDTH - RIGHT}" y1="${f(zero)}" y2="${f(zero)}"/>
${line(long, "long")}
${line(short, "short")}
<line class="short" x1="560" x2="584" y1="${top3 - 38}" y2="${top3 - 38}"/><text x="592" y="${top3 - 34}">no update missed</text>
<line class="long" x1="722" x2="746" y1="${top3 - 38}" y2="${top3 - 38}"/><text x="754" y="${top3 - 34}">after 72 h of silence</text>
</svg>
`;
}
