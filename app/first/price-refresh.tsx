"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import type { Place } from "@/app/ui/frame";
import { PRICE_REFRESH_PATH, RECORDED_LOAN_PATH, needsRefresh, oldestReading } from "@/lib/potosi/price-refresh";
import { INLINE_LINK, Screen } from "./parts";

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
function usePriceRefresh() {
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

function Message({ state, missing, update }: Refresh) {
  const { copy } = useCopy();
  const t = copy.prices;
  if (state === "idle") return null;
  if (state === "updating") {
    return (
      <p role="status" data-testid="prices-updating" className="flex items-center justify-center gap-2 text-[13px] text-muted lg:justify-start">
        <span aria-hidden="true" className="size-3 animate-spin border-2 border-current border-t-transparent [border-radius:50%]" />
        {t.updating}
      </p>
    );
  }
  return (
    <div role="alert" data-testid="prices-late" className="flex flex-col gap-1 border border-ink bg-surface px-3 py-2 text-[13px] leading-[1.4]">
      <p>{missing ? t.failed : t.late}</p>
      <p className="flex flex-wrap gap-x-4">
        <button type="button" data-testid="prices-retry" onClick={() => void update()} className={`min-h-11 ${INLINE_LINK}`}>
          {copy.common.retry}
        </button>
        <a href={RECORDED_LOAN_PATH} data-testid="prices-recorded" className={`inline-flex min-h-11 items-center ${INLINE_LINK}`}>
          {t.recorded}
        </a>
      </p>
    </div>
  );
}

/** Says that prices are being updated, or that they are late. Nothing while they are new. */
export function PriceNotice() {
  return <Message {...usePriceRefresh()} />;
}

/** Holds back a screen that needs a price until there is one. */
export function PriceGate({ place, children }: { place: Place; children: ReactNode }) {
  const refresh = usePriceRefresh();
  return refresh.missing ? <Screen place={place} back="/account" intro={<Message {...refresh} />} /> : children;
}
