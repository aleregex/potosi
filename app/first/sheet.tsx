"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ProgressContext, ProgressView, useProgress, type Progress } from "./progress";
import { Shell } from "./shell";

interface InSheet {
  /** Shows what lives at `path` without leaving. False when it is not something a sheet shows. */
  go: (path: string) => boolean;
  /** Told when an operation starts and when it ends. */
  working: (on: boolean) => void;
}

const SheetContext = createContext<InSheet | null>(null);

/** The sheet around a component, or null on a screen with an address of its own. */
export const useInSheet = (): InSheet | null => useContext(SheetContext);

/** Goes to an address. Inside a sheet, what the sheet can show opens there and the page stays. */
export function useGo(): (path: string, replace?: boolean) => void {
  const router = useRouter();
  const sheet = useInSheet();
  return (path, replace = false) => {
    if (sheet?.go(path)) return;
    router[replace ? "replace" : "push"](path);
  };
}

/** What a sheet shows. `turn` tells two visits to the same thing apart. */
interface View {
  path: string;
  turn: number;
}

export interface SheetState {
  view: View | null;
  /** Whether it is in front. It can be put away while an operation runs, and comes back with the result. */
  open: boolean;
  /** An operation runs in a sheet that was put away. */
  away: boolean;
  show: (path: string, opener?: HTMLElement) => void;
  close: () => void;
  inside: InSheet;
  /** The operation that a button of the sheet sent. */
  progress: Progress;
  /** Puts the keyboard back on the button that opened it. */
  giveBackFocus: () => void;
}

/** The one sheet of a screen. `shows` says which addresses it can hold; going to the screen itself, or to the account, only closes it. */
export function useSheet(shows: (path: string) => boolean, home: string): SheetState {
  const progress = useProgress();
  const { clear } = progress;
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const [putAway, setPutAway] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const turns = useRef(0);

  const to = useCallback((path: string | null) => {
    turns.current += 1;
    setPutAway(false);
    clear();
    setView(path === null ? null : { path, turn: turns.current });
  }, [clear]);

  const giveBackFocus = useCallback(() => opener.current?.focus({ preventScroll: true }), []);

  // Next.js keeps a screen that was left: it comes back without the sheet.
  useLayoutEffect(
    () => () => {
      setView(null);
      setBusy(false);
      setPutAway(false);
      clear();
    },
    [clear],
  );

  const inside = useMemo<InSheet>(
    () => ({
      go: (path) => {
        const shown = shows(path);
        to(shown ? path : null);
        return shown || path === home || path === "/account";
      },
      working: (on) => {
        setBusy(on);
        if (on) setPutAway(false);
      },
    }),
    [shows, home, to],
  );

  const away = view !== null && busy && putAway;
  return {
    view,
    open: view !== null && !away,
    away,
    show: (path, from) => {
      if (from) opener.current = from;
      // One operation at a time: while one runs, any button leads back to it.
      if (away) return setPutAway(false);
      to(path);
    },
    close: () => (busy ? setPutAway(true) : to(null)),
    inside,
    progress,
    giveBackFocus,
  };
}

/** The sheet itself. While a button of it sends something, that operation is all it shows; the form waits under it with what was typed, out of reach. */
export function Sheet({ state, label, under, children }: { state: SheetState; label: string; under?: boolean; children: ReactNode }) {
  const { view, open, close, inside, progress, giveBackFocus } = state;
  const { run, clear } = progress;
  return (
    <Shell open={open} turn={view?.turn} label={run?.doing.title ?? label} testId="sheet" under={under} onClose={close} giveBackFocus={giveBackFocus}>
      {view === null ? null : (
        <SheetContext.Provider value={inside}>
          <ProgressContext.Provider value={progress}>
            <div key={view.turn} hidden={run !== null}>
              {children}
            </div>
            {run === null ? null : <ProgressView key={`run-${run.id}`} run={run} clear={clear} />}
          </ProgressContext.Provider>
        </SheetContext.Provider>
      )}
    </Shell>
  );
}
