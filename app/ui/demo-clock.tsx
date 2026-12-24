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
    <div className="border-b border-line bg-silver/60" data-testid="demo-clock">
      <div className="mx-auto flex w-full max-w-[1168px] flex-col gap-1 px-4 py-1.5 text-[13px] lg:flex-row lg:items-center lg:justify-between lg:px-6">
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
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Move the demo clock forward">
          <span className="mr-1 hidden text-xs text-muted sm:inline">Jump to</span>
          {DAYS.map((day) => (
            <button
              key={day.weekday}
              type="button"
              data-testid={`clock-${day.label.toLowerCase()}`}
              aria-pressed={today === day.weekday}
              onClick={() => demo.advanceToWeekday(day.weekday)}
              className={`min-h-11 rounded-md border px-2 text-xs lg:min-h-8 font-semibold ${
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
            className="min-h-11 px-1 lg:min-h-8 text-xs font-semibold text-accent underline-offset-2 hover:underline"
          >
            Reset demo
          </button>
        </div>
      </div>
    </div>
  );
}
