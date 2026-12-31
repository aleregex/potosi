"use client";

import { useSyncExternalStore } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { BUTTON, BUTTON_SHAPE } from "./action-button";
import { Lead, Screen, Title, Waiting } from "./parts";
import { useCopied } from "./use-copied";

const never = () => () => {};

/** The address of the account, whole, to give to whoever sends dollars. */
export function ReceiveSheet() {
  const { account } = usePotosi();
  return account === null ? <Waiting /> : <Address address={account} />;
}

function Address({ address }: { address: string }) {
  const { copy } = useCopy();
  const { mode } = usePotosi();
  const { state, copyIt, whole } = useCopied<HTMLParagraphElement>(address);
  // Phones have it, and most desks do not.
  const shares = useSyncExternalStore(never, () => typeof navigator.share === "function", () => false);
  const t = copy.receive;
  return (
    <Screen
      intro={
        <>
          <Title>{t.title}</Title>
          <Lead>{t.text}</Lead>
        </>
      }
      actions={
        <>
          <button type="button" data-testid="receive-copy" onClick={() => void copyIt()} className={`${BUTTON_SHAPE} ${BUTTON.primary}`}>
            <span aria-live="polite">{state === "copied" ? t.copied : t.copy}</span>
          </button>
          {shares ? (
            // Closing the phone's own sheet is not a failure.
            <button type="button" data-testid="receive-share" onClick={() => void navigator.share({ text: address }).catch(() => {})} className={`${BUTTON_SHAPE} ${BUTTON.outlined}`}>
              {t.share}
            </button>
          ) : null}
          {state === "byHand" ? (
            <p role="status" className="text-small text-muted">
              {t.byHand}
            </p>
          ) : null}
        </>
      }
    >
      <div className="flex flex-col gap-2">
        <p ref={whole} data-testid="receive-address" className="code select-text break-all border border-edge bg-field p-4 text-lead leading-[1.5]">
          {address}
        </p>
        {mode === "mainnet" ? null : (
          <p className="text-small text-muted" data-testid="receive-network">
            {mode === "mock" ? t.simulated : t.network}
          </p>
        )}
      </div>
    </Screen>
  );
}
