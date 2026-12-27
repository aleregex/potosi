"use client";

import Link from "next/link";
import { useRef } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { fill } from "@/lib/i18n";
import { ACCOUNT_ACTIONS, TEST_WALLET_BONDS, bondsFromFaucet, formatMoney, formatWhole, testBondsLeft, type AccountAction, type Activity, type Missing, type Statement } from "@/lib/potosi";
import { ActionButton } from "./action-button";

const GO: Record<AccountAction, { href: string; testId: string }> = {
  deposit: { href: "/deposit", testId: "go-deposit" },
  get: { href: "/get", testId: "go-get" },
  giveBack: { href: "/give-back", testId: "go-give-back" },
  withdraw: { href: "/withdraw", testId: "go-withdraw" },
};

const ROW = "relative flex min-h-[50px] items-baseline gap-3 border border-ink px-3.5 py-1.5 lg:py-2 group-first:rounded-t-control group-last:rounded-b-control";

/**
 * The four things an account can do, always all of them and in the order in
 * which they make sense. One is ink: the next one. One that cannot be done yet
 * is flat, with no way to press it, and says what is needed first.
 */
export function AccountActions({ statement, missing, next }: { statement: Statement; missing: Record<AccountAction, Missing | null>; next: AccountAction | null }) {
  const { copy, locale } = useCopy();
  const t = copy.account;
  const figures = { available: formatMoney(statement.available, locale), owed: formatMoney(statement.owed, locale) };
  return (
    <ol aria-label={t.actions.label} data-testid="account-actions" className="flex flex-col">
      {ACCOUNT_ACTIONS.map((action, index) => {
        const { name, does } = t.actions[action];
        const lacks = missing[action];
        const primary = action === next;
        const quiet = primary ? "text-on-ink" : "text-muted";
        const words = (
          <>
            <span aria-hidden="true" className={`numeric text-[14px] ${quiet}`}>
              {index + 1}
            </span>
            <span className="flex-1">
              <span className={`block text-[16px] leading-[1.25] ${lacks === null ? "font-semibold underline-offset-2 group-hover:underline" : ""}`}>{name}</span>
              <span className={`block text-[13px] leading-[1.3] lg:text-pretty ${quiet}`} data-testid={lacks === null ? `does-${action}` : `needs-${action}`}>
                {fill(lacks === null ? does : t.missing[lacks], figures)}
              </span>
            </span>
          </>
        );
        return (
          <li key={action} data-testid={`action-${action}`} data-ready={lacks === null} className="group not-first:-mt-px">
            {lacks === null ? (
              <Link
                href={GO[action].href}
                data-testid={GO[action].testId}
                className={`${ROW} focus-visible:z-10 ${primary ? "bg-ink text-white hover:bg-ink-soft" : "bg-surface text-ink"}`}
              >
                {words}
                <span aria-hidden="true" className="self-center text-[17px]">
                  →
                </span>
              </Link>
            ) : (
              <div className={`${ROW} text-muted`}>{words}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Where bonds come from, apart from the four actions: test ones from a faucet,
 * a thousand at a time while it still has some for this account, or, where
 * there is none, that they are bought.
 */
export function BondSource({ statement, operations }: { statement: Statement; operations: readonly Activity[] | null }) {
  const { copy, locale } = useCopy();
  const { mode, takeTestBonds } = usePotosi();
  const t = copy.account.trial;
  // The faucet brings the wallet up to an amount. Trying again asks for the same one, so a lost answer gives nothing twice.
  const upTo = useRef<bigint | null>(null);
  const faucet = bondsFromFaucet(mode);
  if (!faucet && statement.bonds > 0n) return null;
  const left = faucet && testBondsLeft(operations ?? [], TEST_WALLET_BONDS);

  async function take(): Promise<void> {
    upTo.current ??= statement.wallet + TEST_WALLET_BONDS;
    await takeTestBonds(upTo.current);
    upTo.current = null;
  }

  return (
    <section data-testid="bond-source" className="mt-1.5 flex flex-col gap-2 lg:mt-4 lg:gap-2.5">
      <div className="text-[13px] leading-[1.4] text-muted lg:text-pretty">
        <h2 className="inline font-semibold text-ink">{faucet ? t.title : t.buyTitle}</h2>{" "}
        <p data-testid="where-bonds-come-from" className="inline">
          {!faucet ? t.buy : left ? t.test : t.used}
        </p>
      </div>
      {left ? (
        <ActionButton testId="get-bonds" look="outlined" action={take}>
          {fill(t.submit, { bonds: formatWhole(TEST_WALLET_BONDS, locale) })}
        </ActionButton>
      ) : null}
    </section>
  );
}
