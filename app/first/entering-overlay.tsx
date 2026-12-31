"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { useCopy } from "@/app/copy";
import { Striking } from "@/app/ui/icons";
import { BUTTON, BUTTON_SHAPE } from "./button-look";

/** What is happening while somebody enters. */
export interface Entering {
  /** In one short line. */
  text: string;
  /** The moment it is at, for whoever looks for it by name. */
  step?: string;
  /** Leaves it, where it can be left. */
  cancel?: () => void;
}

/**
 * Over the whole page while somebody enters: the page behind is dimmed and
 * blurred and cannot be reached, and one line says what is happening. It is the
 * browser's own `<dialog>`, so the keyboard stays in it, the bar of places
 * included. Esc cancels where the button does, and nothing where there is none.
 */
export function EnteringOverlay({ text, step, cancel }: Entering) {
  const { copy } = useCopy();
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  useEffect(() => panel.current?.focus({ preventScroll: true }), []);

  return (
    <dialog
      ref={dialog}
      aria-label={text}
      data-testid="entering"
      onCancel={(event) => {
        event.preventDefault();
        cancel?.();
      }}
      // A browser may close it without asking. While it is here, it is open.
      onClose={() => {
        if (dialog.current?.isConnected && !dialog.current.open) dialog.current.showModal();
      }}
      className="entering place-items-center p-5 text-ink open:grid"
    >
      <div ref={panel} tabIndex={-1} className="flex w-full max-w-[340px] flex-col items-center border border-edge bg-surface px-6 pb-6 pt-9 text-center !outline-none">
        <Striking className="h-16 w-[50px]" />
        <p role="status" aria-live="polite" data-testid="login-now" data-step={step} className="mt-6 flex min-h-[56px] items-center text-balance font-serif text-[22px] font-semibold leading-[1.2]">
          {text}
        </p>
        <span aria-hidden="true" data-testid="entering-bar" className="relative mt-5 block h-1 w-full overflow-hidden bg-line">
          <span className="absolute inset-y-0 left-0 w-1/3 animate-pass bg-ink" />
        </span>
        {cancel === undefined ? null : (
          <button type="button" data-testid="login-cancel" onClick={cancel} className={`${BUTTON_SHAPE} ${BUTTON.plain} -mb-2 mt-4`}>
            {copy.login.cancel}
          </button>
        )}
      </div>
    </dialog>
  );
}
