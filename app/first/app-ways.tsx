"use client";

import { useState } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { Chevron } from "@/app/ui/icons";
import { HOME } from "@/app/ui/places";
import { fill } from "@/lib/i18n";
import { bondsFromFaucet, capabilitiesOf, enterTwice, isPotosiError, type EntryProgress } from "@/lib/potosi";
import { ActionButton } from "./action-button";
import type { Entering } from "./entering-overlay";
import { Note } from "./parts";

/** The ways in of the app itself: a test account, and folded under it the visitor's own wallet and a passkey. */
export function AppWays({ onEntering }: { onEntering: (entering: Entering | null) => void }) {
  const { copy } = useCopy();
  const { mode } = usePotosi();
  const t = copy.enter;
  if (!bondsFromFaucet(mode)) return <OwnEntries first onEntering={onEntering} />;
  return (
    <>
      <TestEntry onEntering={onEntering} />
      <details
        className="text-body"
        data-testid="enter-own"
        onToggle={(event) => {
          if (event.currentTarget.open) event.currentTarget.scrollIntoView?.({ block: "nearest" });
        }}
      >
        <summary className="mx-auto flex min-h-11 w-fit cursor-pointer list-none items-center gap-1.5 px-3 text-small font-medium text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
          <span>{t.own}</span>
          <Chevron />
        </summary>
        <div className="flex flex-col gap-2.5 border border-edge bg-surface p-4" data-testid="enter-own-ways">
          <p className="font-serif text-lead font-semibold">{t.ownTitle}</p>
          <OwnEntries first={false} onEntering={onEntering} />
        </div>
      </details>
    </>
  );
}

const STEPS: readonly EntryProgress[] = ["creating", "confirming"];

/**
 * The way in for whoever has nothing: one press, no wallet, no fingerprint and
 * no dialog. The line under the button tells what is happening meanwhile.
 */
export function TestEntry({ onEntering, quiet = false }: { onEntering: (entering: Entering | null) => void; quiet?: boolean }) {
  const { copy } = useCopy();
  const { enterDemo } = usePotosi();
  const [progress, setProgress] = useState<EntryProgress | null>(null);
  const t = copy.enter;
  return (
    <>
      <ActionButton
        testId="enter-test"
        look={quiet ? "plain" : "primary"}
        explain={(error, text) => (isPotosiError(error) && error.errorName === "NetworkUnavailable" ? t.testFailed : text)}
        action={async () => {
          const tell = (at: EntryProgress) => {
            setProgress(at);
            onEntering({ text: t.now[at], step: at });
          };
          tell("creating");
          try {
            await enterTwice((onStep) => enterDemo(0n, onStep), tell);
            onEntering({ text: copy.login.now.entering, step: "entering" });
          } catch (error) {
            onEntering(null);
            throw error;
          } finally {
            setProgress(null);
          }
          return HOME;
        }}
      >
        {quiet ? <span className="underline decoration-line decoration-2 underline-offset-[6px]">{copy.login.without}</span> : t.start}
      </ActionButton>
      <div aria-live="polite" data-testid="enter-progress">
        {/* What the quiet one is, the page already says. */}
        {quiet && progress === null ? null : <Note className="lg:!text-center">{progress === null ? t.startNote : fill(t.progress[progress], { step: STEPS.indexOf(progress) + 1, total: STEPS.length })}</Note>}
      </div>
    </>
  );
}

/** The visitor's own wallet and a passkey. The simulation has nothing to sign, so there they are only shown. */
function OwnEntries({ first, onEntering }: { first: boolean; onEntering: (entering: Entering | null) => void }) {
  const { copy } = useCopy();
  const { mode, client, wallet, passkey } = usePotosi();
  const t = copy.enter;
  const why = mode === "mock" ? t.onlyTest : !capabilitiesOf(mode).ownPasskeys ? null : client !== null && passkey === null ? t.noPasskey : null;

  /** The buttons stay until the next screen is there, or come back when nobody got in. */
  const entering = (way: "wallet" | "passkey", enter: () => Promise<string>) => async () => {
    onEntering({ text: copy.login.now[way], step: way });
    try {
      const next = await enter();
      onEntering({ text: copy.login.now.entering, step: "entering" });
      return next;
    } catch (error) {
      onEntering(null);
      throw error;
    }
  };

  function explain(error: unknown, text: string): string {
    if (!isPotosiError(error)) return text;
    if (error.errorName === "WalletWrongNetwork") return fill(text, { network: wallet!.networkName });
    // Without a wallet there is still a way in, where it is switched on.
    return error.errorName === "WalletMissing" && passkey !== null ? `${text} ${t.withoutWallet}` : text;
  }

  return (
    <>
      <ActionButton
        testId="enter-wallet"
        look={first ? "primary" : "outlined"}
        disabled={wallet === null}
        explain={explain}
        action={entering("wallet", async () => {
          await wallet!.connect();
          return HOME;
        })}
      >
        {t.wallet}
      </ActionButton>
      <Note>{t.walletNote}</Note>
      {!capabilitiesOf(mode).ownPasskeys ? null : <ActionButton
        testId="enter-passkey"
        look="outlined"
        disabled={passkey === null}
        action={entering("passkey", async () => {
          if (passkey!.known()) {
            await passkey!.signIn();
            return HOME;
          }
          await passkey!.create();
          return "/start";
        })}
      >
        {t.passkey}
      </ActionButton>}
      {why === null ? null : (
        <Note>
          <span data-testid="enter-why">{why}</span>
        </Note>
      )}
    </>
  );
}
