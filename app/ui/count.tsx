"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { amountBetween, formatAmount } from "@/lib/potosi";

const QUERY = "(prefers-reduced-motion: reduce)";

function watchMotion(changed: () => void) {
  if (typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(QUERY);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
}

/** True when nothing should move: the visitor asked for it, or the page cannot tell. */
export function useStill(): boolean {
  return useSyncExternalStore(
    watchMotion,
    () => typeof window.matchMedia !== "function" || window.matchMedia(QUERY).matches,
    () => true,
  );
}

const COUNT_MS = 400;

/** An amount that counts to its new value when it changes. */
export function Count({ value }: { value: bigint }) {
  const still = useStill();
  const [shown, setShown] = useState(value);
  // Where the next count starts, also when it interrupts one that is running.
  const at = useRef(value);

  useEffect(() => {
    const from = at.current;
    if (from === value) return;
    let frame = 0;
    let start: number | null = null;
    const tick = (now: number) => {
      start ??= now;
      const progress = still ? 1 : Math.min(1, (now - start) / COUNT_MS);
      at.current = amountBetween(from, value, 1 - (1 - progress) ** 3);
      setShown(at.current);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, still]);

  return <>{formatAmount(still ? value : shown)}</>;
}
