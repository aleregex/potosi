"use client";

import { useRef, useState, type ReactNode } from "react";
import { usePotosi, type AccountSnapshot, type Snapshot } from "@/app/potosi-provider";
import { BOND_SYMBOL, FAUCET_AMOUNT, formatAmount, isPotosiError } from "@/lib/potosi";
import { Button, Card, Notice } from "./primitives";
import { Loading } from "./read-problem";

/** Button that creates the test account. Shared by the home page and the gate. */
export function EnterDemoButton({ label = "Enter the demo", onEntered }: { label?: string; onEntered?: () => void }) {
  const { client, mode, enterDemo } = usePotosi();
  const [status, setStatus] = useState<"idle" | "creating">("idle");
  const [problem, setProblem] = useState<string | null>(null);
  const running = useRef(false);

  async function enter() {
    if (running.current) return;
    running.current = true;
    setStatus("creating");
    setProblem(null);
    try {
      await enterDemo();
      onEntered?.();
    } catch (error) {
      setProblem(isPotosiError(error) ? error.message : "The test account could not be created. Try again.");
    }
    running.current = false;
    setStatus("idle");
  }

  const creating = status === "creating";
  return (
    <div className="space-y-3">
      {problem !== null ? (
        <Notice tone="danger" title="No account yet" testId="enter-demo-problem">
          {problem}
        </Notice>
      ) : null}
      <Button data-testid="enter-demo" disabled={creating || client === null} onClick={() => void enter()}>
        {creating ? "Creating your test account…" : problem !== null ? "Try again" : label}
      </Button>
      {creating && mode !== "mock" ? (
        <p className="text-sm text-muted" role="status" data-testid="enter-demo-waiting">
          Creating an account on Stellar testnet and asking for test bonds. This takes up to half a minute.
        </p>
      ) : null}
    </div>
  );
}

/**
 * Renders its children once there is a demo account, handing them the
 * account's data. Before that it offers to create one: no wallet, no install.
 */
export function AccountGate({
  intro,
  children,
}: {
  /** The screen's title and purpose, shown while there is no account to show the screen for. */
  intro: ReactNode;
  children: (account: AccountSnapshot, snapshot: Snapshot) => ReactNode;
}) {
  const { account, snapshot } = usePotosi();

  if (account === null) {
    return (
      <>
        {intro}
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
      </>
    );
  }

  if (snapshot === null || snapshot.account === null) {
    return (
      <>
        {intro}
        <Loading>Loading your account…</Loading>
      </>
    );
  }

  return <>{children(snapshot.account, snapshot)}</>;
}
