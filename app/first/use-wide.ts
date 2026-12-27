"use client";

import { useSyncExternalStore } from "react";

/** The width from which the seven screens are a desk: Tailwind's `lg`. */
const WIDE = "(min-width: 64rem)";

const query = () => (typeof window.matchMedia === "function" ? window.matchMedia(WIDE) : null);

/**
 * Whether the window is wide enough for a desk. Only for what should not even
 * be read on a phone: what is merely not shown there is left to the styles.
 */
export function useWide(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const list = query();
      list?.addEventListener("change", changed);
      return () => list?.removeEventListener("change", changed);
    },
    () => query()?.matches ?? false,
    () => false,
  );
}
