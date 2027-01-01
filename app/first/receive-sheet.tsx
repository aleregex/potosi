"use client";

import { useSyncExternalStore } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { Glyph } from "@/app/ui/icons";
import { QrCode } from "@/app/ui/qr-code";
import { BUTTON, BUTTON_SHAPE } from "./action-button";
import { Lead, Screen, Title, Waiting } from "./parts";
import { useGo } from "./sheet";
import { useCopied } from "./use-copied";

const never = () => () => {};

/** The address of the account, whole and as a code for a camera, to give to whoever sends dollars. */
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
  const go = useGo();
  const t = copy.receive;
  const code = mode === "mock" ? t.qrSimulated : t.qr;
  return (
    <Screen
      intro={
        <>
          <Title onBack={() => go("/receive")}>{t.title}</Title>
          <Lead>{t.text}</Lead>
        </>
      }
      actions={
        <>
          <button type="button" data-testid="receive-copy" onClick={() => void copyIt()} className={`${BUTTON_SHAPE} ${BUTTON.primary}`}>
            <Glyph name={state === "copied" ? "check" : "copy"} />
            <span aria-live="polite">{state === "copied" ? t.copied : t.copy}</span>
          </button>
          {shares ? (
            // Closing the phone's own sheet is not a failure.
            <button type="button" data-testid="receive-share" onClick={() => void navigator.share({ text: address }).catch(() => {})} className={`${BUTTON_SHAPE} ${BUTTON.plain}`}>
              <Glyph name="share" className="size-[18px]" />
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
      <div className="flex flex-col gap-4">
        {/* An account of the simulation is no address: its code says so right under it. */}
        <figure className="flex flex-col items-center gap-2">
          <QrCode text={address} label={code} testId="receive-qr" className="w-full max-w-[184px]" />
          {mode === "mock" ? (
            <figcaption data-testid="receive-qr-simulated" className="text-small font-medium">
              {t.qrSimulated}
            </figcaption>
          ) : null}
        </figure>
        <p ref={whole} data-testid="receive-address" className="code select-text break-all border border-edge bg-field p-3 text-center text-body leading-[1.5]">
          {address}
        </p>
        <p className="text-center text-small text-muted" data-testid="receive-network">
          {mode === "mock" ? t.simulated : t.network}
        </p>
      </div>
    </Screen>
  );
}
