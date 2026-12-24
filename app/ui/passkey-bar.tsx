"use client";

import { useState } from "react";
import { usePotosi } from "@/app/potosi-provider";
import { Button } from "./primitives";

/** `CABC…WXYZ`: enough of an address to recognise it. */
export function shortAddress(address: string): string {
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

/** Shown on every page while a passkey account is signed in. */
export function PasskeyBar() {
  const { account, passkey } = usePotosi();
  const [leaving, setLeaving] = useState(false);

  if (account === null || !passkey?.active) return null;

  async function signOut() {
    setLeaving(true);
    try {
      await passkey!.signOut();
    } finally {
      setLeaving(false);
    }
  }

  return (
    <div data-testid="passkey-account" className="border-b border-line bg-silver/60">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-end gap-x-3 px-4 py-1 text-sm">
        <span className="text-muted">
          Passkey account{" "}
          <span className="numeric font-semibold text-ink" data-testid="passkey-address" title={account}>
            {shortAddress(account)}
          </span>
        </span>
        <Button variant="ghost" data-testid="passkey-sign-out" disabled={leaving} onClick={() => void signOut()}>
          Sign out
        </Button>
      </div>
    </div>
  );
}
