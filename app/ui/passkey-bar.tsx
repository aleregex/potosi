"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { usePotosi } from "@/app/potosi-provider";
import { shortAddress } from "@/lib/potosi";
import { Button, buttonClass } from "./primitives";

const CHIP = "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-xs font-semibold lg:min-h-9";

/** With the account gate already on screen, "Start" goes to it instead of leaving the page. */
function goToGate(event: MouseEvent) {
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('[data-testid="account-gate"] button')];
  const visible = buttons.find((button) => button.offsetParent !== null);
  if (visible === undefined) return;
  event.preventDefault();
  visible.focus();
}

function CopyButton({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <button
      type="button"
      aria-label={copied ? "Address copied" : "Copy account address"}
      title={copied ? "Copied" : "Copy account address"}
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-silver hover:text-ink lg:size-9"
      onClick={() => void navigator.clipboard?.writeText(address).then(() => setCopied(true), () => {})}
    >
      <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        {copied ? (
          <path d="M3 8.5 6.5 12 13 4.5" />
        ) : (
          <>
            <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
            <path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2" />
          </>
        )}
      </svg>
    </button>
  );
}

/**
 * The account chip, on every page: whose numbers these are, or the way to get
 * an account. A passkey account's chip opens a menu with the way out.
 * `up` opens that menu upwards, for a chip at the bottom of the screen.
 */
export function PasskeyBar({ up = false }: { up?: boolean }) {
  const { account, passkey } = usePotosi();
  const [leaving, setLeaving] = useState(false);
  const menu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const close = (event: Event) => {
      const details = menu.current;
      if (details === null || !details.open) return;
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !details.contains(event.target as Node)) details.open = false;
    };
    document.addEventListener("keydown", close);
    document.addEventListener("pointerdown", close);
    return () => {
      document.removeEventListener("keydown", close);
      document.removeEventListener("pointerdown", close);
    };
  }, []);

  if (account === null) {
    return (
      <Link href="/vault" onClick={goToGate} className={`${buttonClass("secondary")} !text-xs`} data-testid="account-start">
        Start
      </Link>
    );
  }

  async function signOut() {
    setLeaving(true);
    try {
      await passkey!.signOut();
    } finally {
      setLeaving(false);
    }
  }

  if (!passkey?.active) {
    return (
      <div className="flex items-center gap-1">
        <span className={`${CHIP} numeric min-w-0 flex-1`} title={account} data-testid="chip-address">
          {shortAddress(account)}
        </span>
        <CopyButton address={account} />
      </div>
    );
  }

  return (
    <div data-testid="passkey-account" className="flex items-center gap-1">
      <details ref={menu} className="relative min-w-0 flex-1">
        <summary className={`${CHIP} w-full list-none hover:border-ink/40 [&::-webkit-details-marker]:hidden`}>
          <span className="numeric" data-testid="passkey-address" title={account}>
            {shortAddress(account)}
          </span>
          <span aria-hidden="true" className="ml-auto text-muted">
            ▾
          </span>
          <span className="sr-only">Account menu</span>
        </summary>
        <div
          className={`absolute right-0 z-50 w-52 rounded-[10px] border border-line bg-surface p-2 shadow-float ${up ? "top-full mt-1 lg:bottom-full lg:left-0 lg:right-auto lg:top-auto lg:mb-1" : "top-full mt-1"}`}
        >
          <p className="px-2 pb-1 text-xs text-muted">Passkey account</p>
          <Button variant="ghost" className="w-full !justify-start !px-2" data-testid="passkey-sign-out" disabled={leaving} pending={leaving} onClick={() => void signOut()}>
            Sign out
          </Button>
        </div>
      </details>
      <CopyButton address={account} />
    </div>
  );
}
