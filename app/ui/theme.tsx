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

/** The two lights by their names, for the page of settings. */
export function ThemeRow() {
  const { copy } = useCopy();
  const now = useSyncExternalStore(listen, current, () => null);
  return (
    <div role="group" aria-label={copy.profile.theme} className="flex divide-x divide-line border border-edge">
      {(["light", "dark"] as const).map((one) => (
        <button
          key={one}
          type="button"
          data-testid={`theme-${one}`}
          aria-pressed={now === one}
          onClick={() => choose(one)}
          className="min-h-11 flex-1 px-3 text-small text-muted outline-offset-[-3px] hover:bg-desk aria-pressed:bg-desk aria-pressed:font-semibold aria-pressed:text-ink"
        >
          {copy.profile.themes[one]}
        </button>
      ))}
    </div>
  );
}

/** Day or night, one press. It is kept in this browser. */
export function ThemeSwitch() {
  const { copy } = useCopy();
  const dark = useSyncExternalStore(listen, () => current() === "dark", () => false);
  // In development React clears what the script in the head has set.
  useLayoutEffect(() => {
    const kept = chosen();
    if (kept !== null) document.documentElement.dataset.theme = kept;
  }, []);
  return (
    <button
      type="button"
      aria-label={copy.header.dark}
      aria-pressed={dark}
      title={copy.header.dark}
      data-testid="theme"
      onClick={() => choose(dark ? "light" : "dark")}
      className="grid size-11 shrink-0 place-items-center border border-edge bg-surface text-ink hover:bg-desk"
    >
      <Light />
    </button>
  );
}
