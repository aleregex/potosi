"use client";

import { useLayoutEffect, useSyncExternalStore } from "react";
import { useCopy } from "@/app/copy";
import { Light } from "./icons";
import { THEME_KEY } from "./theme-script";

type Theme = "light" | "dark";

const isTheme = (value: string | null | undefined): value is Theme => value === "light" || value === "dark";
const system = () => window.matchMedia?.("(prefers-color-scheme: dark)");

/** What was chosen here before, or null: then the page follows the system. A browser may refuse to keep anything. */
function chosen(): Theme | null {
  try {
    const kept = window.localStorage.getItem(THEME_KEY);
    return isTheme(kept) ? kept : null;
  } catch {
    return null;
  }
}

/** The light of the page now. */
function current(): Theme {
  const set = document.documentElement.dataset.theme;
  return isTheme(set) ? set : system()?.matches ? "dark" : "light";
}

const listeners = new Set<() => void>();

function choose(next: Theme): void {
  document.documentElement.dataset.theme = next;
  try {
    window.localStorage.setItem(THEME_KEY, next);
  } catch {
    // It lasts as long as the page.
  }
  for (const listener of listeners) listener();
}

function listen(listener: () => void): () => void {
  const media = system();
  listeners.add(listener);
  media?.addEventListener("change", listener);
  return () => {
    listeners.delete(listener);
    media?.removeEventListener("change", listener);
  };
}

/** The light of the page and the way to turn it. null until the page runs. */
export function useTheme(): { now: Theme | null; turn: () => void } {
  const now = useSyncExternalStore<Theme | null>(listen, current, () => null);
  return { now, turn: () => choose(current() === "dark" ? "light" : "dark") };
}

/** In development React clears what the script in the head has set. */
export function useKeptTheme(): void {
  useLayoutEffect(() => {
    const kept = chosen();
    if (kept !== null) document.documentElement.dataset.theme = kept;
  }, []);
}

/** Day or night, one press. It is kept in this browser. */
export function ThemeSwitch() {
  const { copy } = useCopy();
  const { now, turn } = useTheme();
  return (
    <button
      type="button"
      aria-label={copy.header.dark}
      aria-pressed={now === "dark"}
      title={copy.header.dark}
      data-testid="theme"
      onClick={turn}
      className="grid size-11 shrink-0 place-items-center border border-edge bg-surface text-ink hover:bg-desk"
    >
      <Light />
    </button>
  );
}
