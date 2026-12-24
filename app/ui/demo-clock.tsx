"use client";

import { usePathname } from "next/navigation";
import { usePotosi } from "@/app/potosi-provider";
import { formatAge, formatBps, formatClock } from "@/lib/potosi";

const DAYS = [
  { weekday: 5, label: "Friday" },
  { weekday: 6, label: "Saturday" },
  { weekday: 0, label: "Sunday" },
  { weekday: 1, label: "Monday" },
] as const;

/**
 * The demo clock. Mock mode only: it moves simulated time forward so the
 * price and the limit can be watched through a weekend.
 */
export function DemoClock() {
  const { demo, snapshot, resetDemo } = usePotosi();
  const pathname = usePathname();
  // The home page and the guided story move through the days themselves.
  if (pathname === "/" || pathname === "/demo") return null;
  if (demo === null || snapshot === null) return null;
  const { price } = snapshot;
  const today = new Date(price.now * 1000).getUTCDay();

  return (
    <div className="border-b border-line bg-silver/70" data-testid="demo-clock">
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-2 text-sm sm:flex-row sm:items-center sm:justify-between">
        <p>
          <span className="font-semibold" data-testid="clock-now">
            {formatClock(price.now)}
          </span>
          <span className="ml-2 text-muted">
            official price is <span data-testid="clock-age">{formatAge(price.stalenessSecs)}</span> old, limit{" "}
            <span className="font-semibold text-ink" data-testid="clock-limit">
              {price.maxLtvBps === 0 ? "paused" : formatBps(price.maxLtvBps)}
            </span>
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Move the demo clock forward">
          <span className="mr-1 text-xs text-muted">Jump to</span>
          {DAYS.map((day) => (
            <button
              key={day.weekday}
              type="button"
              data-testid={`clock-${day.label.toLowerCase()}`}
              aria-pressed={today === day.weekday}
              onClick={() => demo.advanceToWeekday(day.weekday)}
              className={`min-h-9 rounded-md border px-2.5 text-xs font-semibold ${
                today === day.weekday ? "border-ink bg-ink text-paper" : "border-ink/25 bg-surface hover:border-ink/60"
              }`}
            >
              {day.label}
            </button>
          ))}
          <button
            type="button"
            data-testid="clock-reset"
            onClick={resetDemo}
            className="ml-1 min-h-9 px-1 text-xs font-semibold text-accent underline-offset-2 hover:underline"
          >
            Reset demo
          </button>
        </div>
      </div>
    </div>
  );
}
