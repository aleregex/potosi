"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { Mark, type MarkName } from "@/app/ui/icons";

/** The way out in globals.css is over by then. */
const GONE_MS = 180;
/** Whether the browser goes on drawing a dialog that has just closed. */
const leavesSlowly = () => typeof CSS !== "undefined" && CSS.supports?.("transition-behavior", "allow-discrete") === true && !matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The title of every sheet. It stays at the top beside the button that closes it, with room for it. `mark` is how something ended. */
export function SheetHead({ children, mark, testId = "sheet-title" }: { children: ReactNode; mark?: MarkName; testId?: string }) {
  return (
    <div data-head className="sticky top-0 z-[6] -mx-(--sheet-side) flex items-center gap-3 bg-surface pb-1 pl-(--sheet-side) pr-16 pt-(--sheet-side)">
      {mark === undefined ? null : <Mark name={mark} className="size-9" />}
      <h2 data-testid={testId} className="font-serif text-title font-semibold leading-[1.15]">
        {children}
      </h2>
    </div>
  );
}

interface Shown {
  open: boolean;
  /** Tells two contents apart: a new one is read from its beginning. */
  turn: number | undefined;
  label: string;
  testId: string;
  onClose: () => void;
  /** Puts the keyboard back where it was. The browser does it by itself for whatever is still there. */
  giveBackFocus?: () => void;
  children: ReactNode;
}

/**
 * The one sheet of the app: from the bottom on a phone, in the middle on a
 * desk. How it comes and goes is in globals.css. The browser's own `<dialog>` keeps the keyboard inside and closes with
 * Esc or the phone's back gesture; the focus then goes back to the button that opened it.
 * It is as tall as its content, up to a limit. Over that the content scrolls, under the
 * button that closes it and over the foot with the main button (SheetFoot in parts.tsx).
 */
export function Shell({ open, turn, label, testId, onClose, giveBackFocus, children }: Shown) {
  const { copy } = useCopy();
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const pressedOutside = useRef(false);
  // What it showed is still there while it goes away.
  const [last, setLast] = useState<ReactNode>(children);
  if (children !== null && children !== last) setLast(children);
  const empty = children === null;
  useEffect(() => {
    if (!empty) return;
    const timer = setTimeout(() => setLast(null), leavesSlowly() ? GONE_MS : 0);
    return () => clearTimeout(timer);
  }, [empty]);
  const shown = children ?? last;

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!open || element === null) return;
    element.showModal();
    return () => {
      element.close();
      // With nowhere to go back to, the focus would stay in what is on its way out.
      if (element.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
      giveBackFocus?.();
    };
  }, [open, giveBackFocus]);

  // What is new is read from its beginning, and a phone's keyboard stays down until the field is touched.
  useEffect(() => {
    if (!open) return;
    content.current?.focus({ preventScroll: true });
    if (content.current) content.current.scrollTop = 0;
  }, [open, turn]);

  return (
    <dialog
      ref={dialog}
      aria-label={label}
      data-testid={testId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // A browser may close it without asking.
      onClose={() => {
        if (open && dialog.current?.open === false) onClose();
      }}
      onPointerDown={(event) => {
        pressedOutside.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (pressedOutside.current && event.target === event.currentTarget) onClose();
      }}
      className="sheet mx-auto mb-0 mt-auto max-h-[92dvh] w-full max-w-[520px] flex-col overflow-hidden border border-b-0 border-ink bg-surface p-0 leading-[1.3] text-ink open:flex sm:my-auto sm:border-b"
    >
      {shown === null ? null : (
        <>
          <div ref={content} tabIndex={-1} className="sheet-body min-h-0 overflow-y-auto overscroll-contain p-5 pb-(--sheet-foot) !outline-none [--sheet-foot:calc(24px+env(safe-area-inset-bottom))] [--sheet-side:20px] sm:px-6 sm:pt-6 sm:[--sheet-side:24px]">
            {shown}
          </div>
          <button type="button" data-testid={`${testId}-close`} aria-label={copy.common.close} onClick={onClose} className="absolute right-2.5 top-2.5 z-10 grid size-11 place-items-center bg-surface hover:bg-desk">
            <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="square">
              <path d="M3 3l10 10M13 3L3 13" />
            </svg>
          </button>
        </>
      )}
    </dialog>
  );
}
