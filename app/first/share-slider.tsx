"use client";

import { useCopy } from "@/app/copy";
import { fill } from "@/lib/i18n";
import { formatShare } from "@/lib/potosi";
import type { AmountInput } from "./amount-field";

const TICKS = [25, 50, 75, 100];
/** Where the middle of the thumb is. Half a thumb is left free at both ends, as the browser does. */
const at = (percent: number) => `calc(14px + (100% - 28px) * ${percent / 100})`;

export interface Track {
  /** Whole percent of the bar that is taken before anything is chosen. */
  before: number;
  /** The result is near a line that matters. */
  near: boolean;
}

/**
 * The amount as a share of the most there is. The browser's own range control
 * lies over the drawing, so a finger, a mouse and the arrow keys all work. It
 * proposes an amount to the field, which is what counts.
 */
export function ShareSlider({ id, label, input, said, disabled, track = { before: 0, near: false } }: { id: string; label: string; input: AmountInput; said: string; disabled: boolean; track?: Track }) {
  const { copy, locale } = useCopy();
  const { percent } = input;
  const share = (whole: number) => formatShare(whole * 100, locale);
  // What is taken already is drawn to scale up to half of the bar: the rest has to stay wide enough for a finger.
  const before = Math.min(track.before, 50);
  const tone = track.near ? "bg-danger" : "bg-ink";
  return (
    <div className="flex" data-testid={`${id}-track`} data-near={track.near || undefined}>
      {before === 0 ? null : <div aria-hidden="true" className={`mt-[17px] h-2.5 shrink-0 rounded-l-full opacity-40 ${tone}`} style={{ width: `${before}%` }} data-testid={`${id}-before`} />}
      <div className="relative h-[60px] min-w-0 flex-1">
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={percent}
          disabled={disabled}
          data-testid={`${id}-slider`}
          aria-label={label}
          aria-valuetext={fill(copy.amount.share, { amount: said, share: share(percent) })}
          onChange={(event) => input.share(Number(event.target.value))}
          className="peer absolute inset-0 z-10 m-0 size-full cursor-pointer touch-pan-y opacity-0 disabled:cursor-default"
        />
        <div aria-hidden="true" className={`absolute inset-x-0 top-[17px] h-2.5 overflow-hidden bg-line ${before === 0 ? "rounded-full" : "rounded-r-full"}`}>
          <div className={`h-full ${tone}`} style={{ width: percent === 0 ? 0 : at(percent) }} />
        </div>
        <div aria-hidden="true" className="pointer-events-none absolute top-2 size-7 -translate-x-1/2 rounded-full border-2 border-ink bg-surface shadow-sm peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink peer-disabled:border-line" style={{ left: at(percent) }} />
        {TICKS.map((tick) => (
          <span
            key={tick}
            aria-hidden="true"
            className={`numeric pointer-events-none absolute top-[40px] text-[13px] leading-none ${tick === 100 ? "right-0" : "-translate-x-1/2"} ${tick === percent ? "font-medium text-ink" : "text-muted"}`}
            style={tick === 100 ? undefined : { left: at(tick) }}
          >
            {tick === 100 ? copy.amount.max : share(tick)}
          </span>
        ))}
      </div>
    </div>
  );
}
