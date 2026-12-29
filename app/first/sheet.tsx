"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useCopy } from "@/app/copy";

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
  /** Puts the keyboard back on the button that opened it. */
  giveBackFocus: () => void;
}

/** The one sheet of a screen. `shows` says which addresses it can hold; `home` is the screen's own, which closes it. */
export function useSheet(shows: (path: string) => boolean, home: string): SheetState {
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const [putAway, setPutAway] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const turns = useRef(0);

  const to = useCallback((path: string | null) => {
    turns.current += 1;
    setPutAway(false);
    setView(path === null ? null : { path, turn: turns.current });
  }, []);

  const giveBackFocus = useCallback(() => opener.current?.focus({ preventScroll: true }), []);

  // Next.js keeps a screen that was left: it comes back without the sheet.
  useLayoutEffect(
    () => () => {
      setView(null);
      setBusy(false);
      setPutAway(false);
    },
    [],
  );

  const inside = useMemo<InSheet>(
    () => ({
      go: (path) => {
        const shown = shows(path);
        to(shown ? path : null);
        return shown || path === home;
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
    giveBackFocus,
  };
}

/**
 * A dialog over the screen: from the bottom on a phone, in the middle on a
 * desk. The browser's own `<dialog>` keeps the keyboard inside and closes with
 * Esc or the phone's back gesture; the focus then goes back to the button that opened it.
 */
export function Sheet({ state, label, children }: { state: SheetState; label: string; children: ReactNode }) {
  const { copy } = useCopy();
  const { view, open, close, inside, giveBackFocus } = state;
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const pressedOutside = useRef(false);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!open || element === null) return;
    element.showModal();
    return () => {
      element.close();
      giveBackFocus();
    };
  }, [open, giveBackFocus]);

  // What is new is read from its beginning, and a phone's keyboard stays down until the field is touched.
  const turn = view?.turn;
  useEffect(() => {
    if (!open) return;
    content.current?.focus({ preventScroll: true });
    if (dialog.current) dialog.current.scrollTop = 0;
  }, [open, turn]);

  return (
    <dialog
      ref={dialog}
      aria-label={label}
      data-testid="sheet"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      // A browser may close it without asking.
      onClose={() => {
        if (open && dialog.current?.open === false) close();
      }}
      onPointerDown={(event) => {
        pressedOutside.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (pressedOutside.current && event.target === event.currentTarget) close();
      }}
      className="sheet mx-auto mb-0 mt-auto max-h-[92dvh] w-full max-w-[520px] overflow-y-auto overscroll-contain rounded-t-control border border-b-0 border-ink bg-surface p-0 leading-[1.3] text-ink sm:my-auto sm:rounded-control sm:border-b"
    >
      {view === null ? null : (
        <SheetContext.Provider value={inside}>
          <div ref={content} tabIndex={-1} className="relative p-5 pb-6 !outline-none sm:p-6">
            <button
              type="button"
              data-testid="sheet-close"
              aria-label={copy.common.close}
              onClick={close}
              className="absolute right-2.5 top-2.5 z-10 grid size-11 place-items-center rounded-control bg-surface hover:bg-desk"
            >
              <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
                <path d="M3 3l10 10M13 3L3 13" />
              </svg>
            </button>
            <div key={view.turn}>{children}</div>
          </div>
        </SheetContext.Provider>
      )}
    </dialog>
  );
}
