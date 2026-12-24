"use client";

import type { ReactNode } from "react";
import { usePotosi, type AccountSnapshot, type Snapshot } from "@/app/potosi-provider";
import { BOND_SYMBOL, FAUCET_AMOUNT, formatAmount } from "@/lib/potosi";
import { Button, Card } from "./primitives";

/** Button that creates the test account. Shared by the home page and the gate. */
export function EnterDemoButton({ label = "Enter the demo", onEntered }: { label?: string; onEntered?: () => void }) {
  const { enterDemo } = usePotosi();
  return (
    <Button
      data-testid="enter-demo"
      onClick={() => {
        enterDemo();
        onEntered?.();
      }}
    >
      {label}
    </Button>
  );
}

/**
 * Renders its children once there is a demo account, handing them the
 * account's data. Before that it offers to create one: no wallet, no install.
 */
export function AccountGate({ children }: { children: (account: AccountSnapshot, snapshot: Snapshot) => ReactNode }) {
  const { account, snapshot } = usePotosi();

  if (account === null) {
    return (
      <Card className="max-w-xl" data-testid="account-gate">
        <h2 className="text-lg font-semibold">Start with a test account</h2>
        <p className="mt-1 text-sm text-muted">
          One click creates an account and gives it {formatAmount(FAUCET_AMOUNT, { maxDecimals: 0, minDecimals: 0 })}{" "}
          {BOND_SYMBOL} test bonds. No wallet and nothing to install.
        </p>
        <div className="mt-4">
          <EnterDemoButton />
        </div>
      </Card>
    );
  }

  if (snapshot === null || snapshot.account === null) {
    return (
      <p className="text-sm text-muted" role="status">
        Loading your account…
      </p>
    );
  }

  return <>{children(snapshot.account, snapshot)}</>;
}
