"use client";

import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { usePotosi, type AccountSnapshot, type Snapshot } from "@/app/potosi-provider";
import { BOND_SYMBOL, FAUCET_AMOUNT, bondsFromFaucet, formatAmount, isPotosiError, moneyMap } from "@/lib/potosi";
import { Button, Notice, SECTION, SECTION_TITLE } from "./primitives";
import { Bars } from "./money-map";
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
      <Button data-testid="enter-demo" pending={creating} disabled={creating || client === null} onClick={() => void enter()}>
        {creating ? "Creating your test account…" : problem !== null ? "Try again" : label}
      </Button>
      {creating && mode !== "mock" ? (
        <p className="text-small text-muted" role="status" data-testid="enter-demo-waiting">
          Creating an account on Stellar testnet and asking for test bonds. This takes up to half a minute.
        </p>
      ) : null}
    </div>
  );
}

/** The test bonds an account starts with, as the money map draws them. */
const GIFT = moneyMap({ bond: FAUCET_AMOUNT, ptsi: 0n, collateral: 0n, debt: 0n }, null).walletBars;

/** The first screen's accounts start empty, and these do not. */
const APART =
  "It is not the account that the first screen makes: that one starts with no bonds. If you already have one, these pages use it as it is.";

/** The two passkey buttons: make an account, or come back to one. */
function PasskeyButtons() {
  const { passkey } = usePotosi();
  const [status, setStatus] = useState<"idle" | "create" | "signIn">("idle");
  const [problem, setProblem] = useState<{ title: string; text: string } | null>(null);
  const running = useRef(false);

  if (passkey === null) return null;

  async function run(action: "create" | "signIn") {
    if (running.current) return;
    running.current = true;
    setStatus(action);
    setProblem(null);
    try {
      await passkey![action](FAUCET_AMOUNT);
    } catch (error) {
      const cancelled = isPotosiError(error) && error.errorName === "PasskeyCancelled";
      setProblem({
        title: cancelled ? "Cancelled" : action === "create" ? "No account yet" : "Not signed in",
        text: isPotosiError(error) ? error.message : "Something went wrong with the passkey. Try again.",
      });
    }
    running.current = false;
    setStatus("idle");
  }

  const busy = status !== "idle";
  return (
    <div className="space-y-3">
      {problem !== null ? (
        <Notice tone="danger" title={problem.title} testId="passkey-problem">
          {problem.text}
        </Notice>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button data-testid="passkey-create" pending={status === "create"} disabled={busy} onClick={() => void run("create")}>
          {status === "create" ? "Creating your account…" : "Create an account with a passkey"}
        </Button>
        <Button variant="ghost" data-testid="passkey-sign-in" pending={status === "signIn"} disabled={busy} onClick={() => void run("signIn")}>
          {status === "signIn" ? "Signing in…" : "Sign in with a passkey I already have"}
        </Button>
      </div>
      {busy ? (
        <p className="text-small text-muted" role="status" data-testid="passkey-waiting">
          {status === "create"
            ? "Follow your device's passkey prompts: one makes the passkey, one accepts the test bonds. Creating the account on Stellar testnet takes up to a minute."
            : "Follow your device's passkey prompt."}
        </p>
      ) : null}
    </div>
  );
}

/** For an account that came in through the first screen and holds nothing yet: where its test bonds are. */
export function NoBondsNotice() {
  const { mode, snapshot } = usePotosi();
  const account = snapshot?.account;
  if (!account || !bondsFromFaucet(mode)) return null;
  const { balances, position } = account;
  if ([balances.bond, balances.ptsi, position.collateral, position.debt].some((amount) => amount > 0n)) return null;
  return (
    <div className="mb-5">
      <Notice title="No bonds yet" testId="no-bonds-notice">
        This account holds no bonds, and these pages need some.{" "}
        <Link href="/account" className="underline underline-offset-2">
          Get test bonds on your account page
        </Link>
      </Notice>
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
  const { account, snapshot, passkey, withPollar } = usePotosi();

  if (account === null && passkey !== null) {
    const bonds = `${formatAmount(FAUCET_AMOUNT, { maxDecimals: 0, minDecimals: 0 })} ${BOND_SYMBOL} test bonds`;
    return (
      <>
        {intro}
        <section className="max-w-xl" data-testid="account-gate">
          <Bars here={GIFT} total={GIFT.count} />
          <h2 className="display mt-4 text-head">Start with an account</h2>
          <p className="mt-1 text-body text-muted">
            Both are on Stellar testnet and get {bonds}. No wallet and nothing to install. {APART}
          </p>
          <h3 className={`mt-6 ${SECTION} ${SECTION_TITLE}`}>With a passkey</h3>
          <p className="mb-3 mt-0.5 text-small text-muted">
            Your fingerprint, face or screen lock signs for you. No seed phrase, and the network fee is paid for you.
          </p>
          <PasskeyButtons />
          <h3 className={`mt-6 ${SECTION} ${SECTION_TITLE}`}>Without one</h3>
          <p className="mb-3 mt-0.5 text-small text-muted">A throwaway account, kept in this browser until you leave it.</p>
          <EnterDemoButton label="Use a test account in this browser" />
        </section>
      </>
    );
  }

  if (account === null) {
    return (
      <>
        {intro}
        <section className="max-w-xl" data-testid="account-gate">
          <Bars here={GIFT} total={GIFT.count} />
          <h2 className="display mt-4 text-head">Start with a test account</h2>
          <p className="mt-1 text-body text-muted">
            One click creates an account and gives it {formatAmount(FAUCET_AMOUNT, { maxDecimals: 0, minDecimals: 0 })}{" "}
            {BOND_SYMBOL} test bonds. No wallet and nothing to install. {APART}
          </p>
          <div className="mt-4">
            <EnterDemoButton />
          </div>
          {withPollar ? (
            <p className="mt-4 text-small text-muted">
              <Link href="/login" className="underline underline-offset-2" data-testid="gate-login">
                Or sign in with Google, your wallet or a passkey
              </Link>
            </p>
          ) : null}
        </section>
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

  return (
    <>
      <NoBondsNotice />
      {children(snapshot.account, snapshot)}
    </>
  );
}
