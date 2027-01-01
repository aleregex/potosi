"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { Glyph, Mark, type MarkName } from "@/app/ui/icons";

/** The way out in globals.css is over by then. */
const GONE_MS = 180;
/** Whether the browser goes on drawing a dialog that has just closed. */
const leavesSlowly = () => typeof CSS !== "undefined" && CSS.supports?.("transition-behavior", "allow-discrete") === true && !matchMedia("(prefers-reduced-motion: reduce)").matches;

/** One step back, at the top left of whatever goes in steps. */
export function StepBack({ onBack }: { onBack: () => void }) {
  const { copy } = useCopy();
  return (
    <button type="button" data-testid="step-back" aria-label={copy.progress.back} onClick={onBack} className="grid size-11 shrink-0 place-items-center hover:bg-desk">
      <Glyph name="back" />
    </button>
  );
}

/**
 * The top of every sheet: the way back at the left while there is a step to go
 * back to, the title in the middle, and room for the button that closes at the
 * right. It stays while the rest scrolls.
 */
export function SheetHead({ children, onBack, testId = "sheet-title" }: { children: ReactNode; onBack?: () => void; testId?: string }) {
  return (
    <div data-head className="sticky top-0 z-[6] -mx-(--sheet-side) grid grid-cols-[44px_1fr_44px] items-start gap-1 border-b border-line bg-surface px-2.5 pb-2 pt-2.5">
      {onBack === undefined ? null : <StepBack onBack={onBack} />}
      <h2 data-testid={testId} className="col-start-2 min-w-0 text-balance py-2.5 text-center font-serif text-head font-semibold leading-[1.2]">
        {children}
      </h2>
    </div>
  );
}

/** How something ended and what there is to say of it, the words at the left and the sign at the right. */
export const Outcome = ({ mark, children }: { mark: MarkName; children: ReactNode }) => (
  <div className="flex items-center justify-between gap-4">
    <div className="min-w-0">{children}</div>
    <Mark name={mark} className="size-10" />
  </div>
);

interface Shown {
  open: boolean;
  /** Tells two contents apart: a new one is read from its beginning. */
  turn: number | undefined;
  label: string;
  testId: string;
  onClose: () => void;
  /** Puts the keyboard back where it was. The browser does it by itself for whatever is still there. */
  giveBackFocus?: () => void;
  /** What it holds opens windows of its own over the page (Pollar's). Over a modal dialog nothing else of the page can be seen or pressed, so this one is not modal: it holds the rest of the page back by itself. */
  under?: boolean;
  children: ReactNode;
}

/** Everything around the sheet inside the page, out of reach until it is given back. Not what hangs from the body, where such windows are. */
function holdBack(sheet: HTMLElement): () => void {
  const held: HTMLElement[] = [];
  for (let here = sheet; here.parentElement !== null && here.parentElement !== document.body; here = here.parentElement) {
    for (const other of here.parentElement.children) if (other !== here && other instanceof HTMLElement && !other.inert) held.push(other);
  }
  for (const other of held) other.inert = true;
  return () => held.forEach((other) => (other.inert = false));
}

/**
 * The one sheet of the app: from the bottom on a phone, in the middle on a
 * desk. How it comes and goes is in globals.css. The browser's own `<dialog>` keeps the keyboard inside and closes with
 * Esc or the phone's back gesture; the focus then goes back to the button that opened it.
 * It is as tall as its content, up to a limit. Over that the content scrolls, under the
 * button that closes it and over the foot with the main button (SheetFoot in parts.tsx).
 */
export function Shell({ open, turn, label, testId, onClose, giveBackFocus, under = false, children }: Shown) {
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
    if (under) element.show();
    else element.showModal();
    const release = under ? holdBack(element) : () => {};
    return () => {
      release();
      element.close();
      // With nowhere to go back to, the focus would stay in what is on its way out.
      if (element.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
      giveBackFocus?.();
    };
  }, [open, under, giveBackFocus]);

  // The browser does this for a modal one. A window over it closes first.
  useEffect(() => {
    if (!open || !under) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && document.querySelector(".pollar-overlay") === null) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, under, onClose]);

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
      aria-modal={under || undefined}
      data-under={under || undefined}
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
      className="sheet mx-auto mb-0 mt-auto max-h-[92dvh] w-full max-w-[520px] flex-col sm:max-w-[420px] overflow-hidden border border-b-0 border-ink bg-surface p-0 leading-[1.3] text-ink open:flex sm:my-auto sm:border-b"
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
