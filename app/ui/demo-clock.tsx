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
    <div className="border-b border-line bg-silver-light" data-testid="demo-clock">
      <div className="mx-auto flex w-full max-w-[1168px] flex-col gap-1 px-4 py-1.5 text-[13px] lg:px-6 xl:flex-row xl:items-center xl:justify-between">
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
          <span className="mr-1 hidden text-muted sm:inline">Jump to</span>
          {DAYS.map((day) => (
            <button
              key={day.weekday}
              type="button"
              data-testid={`clock-${day.label.toLowerCase()}`}
              aria-pressed={today === day.weekday}
              onClick={() => demo.advanceToWeekday(day.weekday)}
              className={`min-h-11 rounded-control border px-2.5 text-[13px] lg:min-h-8 ${
                today === day.weekday ? "border-accent bg-accent font-semibold text-white" : "border-muted/60 hover:bg-surface"
              }`}
            >
              {day.label}
            </button>
          ))}
          <button
            type="button"
            data-testid="clock-reset"
            onClick={resetDemo}
            className="min-h-11 px-2 text-[13px] text-accent underline underline-offset-4 lg:min-h-8"
          >
            Reset demo
          </button>
        </div>
      </div>
    </div>
  );
}
