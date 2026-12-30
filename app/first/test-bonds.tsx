"use client";

import { useRef, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { fill } from "@/lib/i18n";
import { TEST_WALLET_BONDS, bondsFromFaucet, formatWhole, testBondsLeft, type Activity, type Statement } from "@/lib/potosi";
import { ActionButton, type BUTTON } from "./action-button";
import { useFigures } from "./figures";

/**
 * Where bonds come from on this network, in a sentence, and whether its faucet
 * still has test ones for an account whose operations are these.
 */
export function useBondSource(operations: readonly Activity[] | null) {
  const { copy } = useCopy();
  const { mode } = usePotosi();
  const t = copy.account.trial;
  const faucet = bondsFromFaucet(mode);
  const left = faucet && testBondsLeft(operations ?? [], TEST_WALLET_BONDS);
  return { faucet, left, text: !faucet ? t.buy : left ? t.test : t.used };
}

/** The desk takes test USDC: only where the bonds are test ones too. */
export const sellsHere = (client: { sellsBonds: boolean } | null, faucet: boolean) => faucet && client?.sellsBonds === true;

/** Asks the faucet for a thousand test bonds. `tell` says at the end that they arrived, where nothing on the screen would. */
export function TestBondsButton({ statement, look, onAsk, disabled, tell = false, children }: { statement: Statement; look: keyof typeof BUTTON; onAsk?: () => void; disabled?: boolean; tell?: boolean; children?: (name: string) => ReactNode }) {
  const { copy, locale } = useCopy();
  const { takeTestBonds } = usePotosi();
  const { bonds } = useFigures();
  // The faucet brings the wallet up to an amount. Trying again asks for the same one, so a lost answer gives nothing twice.
  const upTo = useRef<bigint | null>(null);

  async function take(): Promise<void> {
    onAsk?.();
    upTo.current ??= statement.wallet + TEST_WALLET_BONDS;
    await takeTestBonds(upTo.current);
    upTo.current = null;
  }

  const name = fill(copy.account.trial.submit, { bonds: formatWhole(TEST_WALLET_BONDS, locale) });
  const given = { bonds: bonds(TEST_WALLET_BONDS) };
  const { doing, gotBonds } = copy.progress;
  return (
    <ActionButton testId="get-bonds" look={look} action={take} disabled={disabled} doing={{ title: fill(doing.testBonds, given), steps: ["network"], done: tell ? fill(gotBonds, given) : undefined }}>
      {children === undefined ? name : children(name)}
    </ActionButton>
  );
}
