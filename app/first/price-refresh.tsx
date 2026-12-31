"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { PRICE_REFRESH_PATH, RECORDED_LOAN_PATH, needsRefresh, oldestReading } from "@/lib/potosi/price-refresh";
import { BANNER, BANNER_BUTTON } from "./action-button";
import { Screen } from "./parts";

/** The route is cut at 60 seconds. */
const LONGEST_MS = 65_000;

let asking: Promise<boolean> | null = null;

/** Asks the site to refresh the price sources. Whoever asks meanwhile shares the answer. */
function ask(): Promise<boolean> {
  asking ??= fetch(PRICE_REFRESH_PATH, { method: "POST", signal: AbortSignal.timeout(LONGEST_MS) })
    .then(
      ({ ok }) => ok,
      () => false,
    )
    .finally(() => {
      asking = null;
    });
  return asking;
}

/**
 * On testnet, asks for new prices when a source's reading is over an hour old,
 * once for the same readings. `missing` says that they are so old that there
 * is no price to take dollars at.
 */
export function usePriceRefresh() {
  const { mode, snapshot, settle } = usePotosi();
  const price = snapshot?.price;
  const old = mode === "testnet" && price !== undefined && needsRefresh(price);
  const readings = old ? oldestReading(price) : null;
  const [state, setState] = useState<"idle" | "updating" | "failed">("idle");
  const askedFor = useRef<number | null>(null);

  const update = useCallback(async () => {
    setState("updating");
    const ok = await ask();
    // The figures on screen are read again before the notice goes away.
    if (ok) await settle();
    setState(ok ? "idle" : "failed");
  }, [settle]);

  useEffect(() => {
    if (readings === null || askedFor.current === readings) return;
    askedFor.current = readings;
    void Promise.resolve().then(update);
  }, [readings, update]);

  return {
    // New readings end it, whoever wrote them.
    state: old ? (state === "idle" ? "updating" : state) : ("idle" as const),
    missing: old && price.mintPrice === null,
    update,
  };
}

type Refresh = ReturnType<typeof usePriceRefresh>;

/**
 * Where the notice stands. While the refresh goes well it is never a box:
 * "first", a quiet line under the button of the first screen, which on a desk
 * takes no room of its own; "waits", a line where
 * there can be nothing else until there is a price; "room", only for a screen reader.
 */
const LINE = {
  first: "order-last h-[18px] text-center text-note leading-[18px] text-muted lg:-mb-7 lg:text-left",
  waits: "text-small text-muted",
  room: "sr-only",
} as const;

export function PriceMessage({ state, missing, update, at }: Refresh & { at: keyof typeof LINE }) {
  const { copy } = useCopy();
  const t = copy.prices;
  if (state === "idle") return null;
  if (state === "updating") {
    return (
      <p role="status" data-testid="prices-updating" className={LINE[at]}>
        {t.updating}
      </p>
    );
  }
  return (
    <div role="alert" data-testid="prices-late" className={BANNER}>
      <p>{missing ? t.failed : t.late}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" data-testid="prices-retry" onClick={() => void update()} className={BANNER_BUTTON}>
          {copy.common.retry}
        </button>
        <a href={RECORDED_LOAN_PATH} data-testid="prices-recorded" className={BANNER_BUTTON}>
          {t.recorded}
        </a>
      </div>
    </div>
  );
}

/** Says that prices are late, and quietly that they are being updated. Nothing while they are new. In a form it can be seen only when the form waits for them. */
export function PriceNotice({ at }: { at: "first" | "form" | "room" }) {
  const refresh = usePriceRefresh();
  return <PriceMessage {...refresh} at={at === "form" ? (refresh.missing ? "waits" : "room") : at} />;
}

/** Holds back a screen that needs a price until there is one. */
export function PriceGate({ children }: { children: ReactNode }) {
  const refresh = usePriceRefresh();
  return refresh.missing ? <Screen back="room" intro={<PriceMessage {...refresh} at="waits" />} /> : children;
}
