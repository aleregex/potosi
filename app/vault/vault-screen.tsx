"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type { AccountSnapshot, Snapshot } from "@/app/potosi-provider";
import { AccountGate } from "@/app/ui/account-gate";
import { ActionPanel } from "@/app/ui/action-panel";
import { MoneyMap } from "@/app/ui/money-map";
import { Badge, Button, FORM_SURFACE, LABEL, Notice, PageHeader, SECTION_TITLE, TEXT_LINK } from "@/app/ui/primitives";
import { PtsiNote } from "@/app/ui/ptsi-note";
import { MarketCard } from "./market-card";
import {
  BOND_SYMBOL,
  DEFAULT_PARAMS,
  ERROR_MESSAGES,
  PTSI_SYMBOL,
  closeLine,
  closeTerms,
  formatAge,
  formatAmount,
  formatBps,
  formatMoment,
  movements,
  shortAddress,
  type Money,
  type Move,
} from "@/lib/potosi";

const ACTIONS = ["deposit", "mint", "repay", "withdraw"] as const;
type Action = (typeof ACTIONS)[number];

const ACTION_LABELS: Record<Action, string> = {
  deposit: "Lock bonds",
  mint: "Get dollars",
  repay: "Pay back",
  withdraw: "Take bonds out",
};

/**
 * Where each action sits in the row: the two that move bonds first, then the
 * two that move dollars. The keyboard goes through them in the order a visitor
 * does, from locking bonds to taking them out.
 */
const ACTION_PLACE: Record<Action, string> = {
  deposit: "col-start-1 row-start-1",
  withdraw: "col-start-1 row-start-2 md:col-start-2 md:row-start-1",
  mint: "col-start-2 row-start-1 md:col-start-4",
  repay: "col-start-2 row-start-2 md:col-start-5 md:row-start-1",
};

const LEAD = "Lock bonds, get dollars against them, and pay to get them back.";

interface Suggestion {
  text: string;
  /** The tab that does it. */
  action?: Action;
  link?: { href: "/pay" | "/sell"; label: string };
}

/** The sensible next move for this position. Notices speak for the unusual states. */
function suggest({ balances, position }: AccountSnapshot, canGetDollars: boolean): Suggestion | null {
  if (position.debt === 0n) {
    if (position.collateral === 0n) return { text: "Lock some bonds to start", action: "deposit" };
    return canGetDollars ? { text: "Get dollars against your bonds", action: "mint" } : null;
  }
  if (balances.ptsi > 0n) {
    return { text: "Pay someone, or pay back to unlock your bonds", action: "repay", link: { href: "/pay", label: "Pay someone" } };
  }
  return {
    text: "You have spent your dollars. To unlock your bonds you need dollars to pay back.",
    link: balances.bond > 0n ? { href: "/sell", label: "Sell bonds for dollars" } : undefined,
  };
}

function NextStep({ suggestion, onSelect }: { suggestion: Suggestion; onSelect: (action: Action) => void }) {
  const { text, action, link } = suggestion;
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2" data-testid="next-step">
      <p className="text-body">
        <span className="text-muted">What you can do now: </span>
        <span className="font-semibold">{text}</span>
      </p>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {action ? (
          <Button data-testid="next-step-action" onClick={() => onSelect(action)}>
            {ACTION_LABELS[action]}
          </Button>
        ) : null}
        {link ? (
          <Link href={link.href} className={TEXT_LINK}>
            {link.label}
          </Link>
        ) : null}
      </div>
    </div>
  );
}

/** Where the account stands, in one sentence. */
function statusSentence({ balances, position, limit }: AccountSnapshot, closeable: boolean): string {
  const [bonds, dollars, locked, owed] = [balances.bond, balances.ptsi, position.collateral, position.debt].map((amount) => formatAmount(amount));
  if (closeable) return `You owe ${owed} dollars, more than ${formatBps(DEFAULT_PARAMS.closeLtvBps)} of what your locked bonds are worth.`;
  if (limit.overLimit) return `You owe ${owed} dollars, above today's limit of ${formatAmount(limit.maxDebt)}.`;
  if (position.debt > 0n) return `You have ${dollars} dollars to spend and owe ${owed}, backed by ${locked} locked bonds.`;
  if (position.collateral > 0n) return `You have ${locked} bonds locked and owe nothing.`;
  if (balances.ptsi > 0n) return `You have ${dollars} dollars to spend and ${bonds} bonds, with nothing locked yet.`;
  return `You have ${bonds} bonds in your wallet and nothing locked yet.`;
}

/** Today's price in two lines, with the way to the whole story. */
function PriceSummary({ snapshot }: { snapshot: Snapshot }) {
  const { price } = snapshot;
  return (
    <section>
      <h2 className={SECTION_TITLE}>Price today</h2>
      <dl className="mt-3 space-y-3">
        <div>
          <dt className={LABEL}>Price for getting dollars</dt>
          <dd className="display text-head">
            {price.mintPrice === null ? "unavailable" : `$${formatAmount(price.mintPrice, { minDecimals: 7 })}`}
          </dd>
        </div>
        <div>
          <dt className={LABEL}>Official price age</dt>
          <dd className="display text-head">{formatAge(price.stalenessSecs)}</dd>
        </div>
      </dl>
      <Link href="/price" className={`mt-1 ${TEXT_LINK}`}>
        Price details
      </Link>
    </section>
  );
}

/** What moved between the last two readings of the account, for the map to play once. */
function useMoves(money: Money): { moves: Move[]; turn: number } {
  const [seen, setSeen] = useState<{ money: Money; moves: Move[]; turn: number }>({ money, moves: [], turn: 0 });
  const moves = movements(seen.money, money);
  const changed = moves.length > 0 || seen.money.debt !== money.debt;
  if (changed) setSeen({ money, moves, turn: seen.turn + 1 });
  return seen;
}

function VaultContent({ account, snapshot }: { account: AccountSnapshot; snapshot: Snapshot }) {
  const { address, balances, position, limit } = account;
  const { price } = snapshot;
  const frozen = position.state === "frozen";
  const empty = position.collateral === 0n && position.debt === 0n;
  // The first thing to do is already open. After that the form waits to be asked for.
  const [action, setAction] = useState<Action | null>(empty ? "deposit" : null);
  const tabs = useRef<Partial<Record<Action, HTMLButtonElement | null>>>({});
  const money: Money = { bond: balances.bond, ptsi: balances.ptsi, collateral: position.collateral, debt: position.debt, paidOut: 0n };
  const { moves, turn } = useMoves(money);
  const repayMax = position.debt < balances.ptsi ? position.debt : balances.ptsi;
  const { unbooked } = snapshot.health;
  const lossOpen = unbooked > 0n;
  const closeable = closeLine(position, price.mintPrice).over;
  const report = position.debt === 0n ? null : closeTerms(account.clock, price.now);
  const unusual = report !== null || frozen || snapshot.health.frozen || lossOpen || limit.overLimit || closeable;
  const suggestion = unusual ? null : suggest(account, price.maxLtvBps > 0 && price.mintPrice !== null);

  function select(name: Action) {
    setAction(name);
    // Focusing the tab also scrolls the form into view.
    tabs.current[name]?.focus();
  }

  const notices = report !== null || frozen || snapshot.health.frozen || lossOpen || limit.overLimit || closeable || price.maxLtvBps === 0;

  return (
    <div className="space-y-5">
      <header>
        <div className="flex items-center gap-2 text-small text-muted">
          <span>My vault</span>
          <span className="code" data-testid="account-address" title={address}>
            {shortAddress(address)}
          </span>
          <Badge tone={frozen ? "danger" : "positive"} testId="position-state">
            {frozen ? "Frozen" : "Active"}
          </Badge>
        </div>
        <h1 className="display mt-2 max-w-[34ch] text-title lg:text-[32px]" data-testid="vault-status">
          {statusSentence(account, closeable)}
        </h1>
        {suggestion ? (
          <div className="mt-3">
            <NextStep suggestion={suggestion} onSelect={select} />
          </div>
        ) : null}
      </header>

      {notices ? (
        <div className="max-w-3xl space-y-3">
          {frozen ? (
            <Notice tone="danger" title="Your account in the vault is frozen" testId="frozen-notice">
              {ERROR_MESSAGES.PositionFrozen} Other accounts in the vault are not affected.
              <span className="mt-1 block">
                <strong>Stopped:</strong> locking bonds, getting dollars, paying, selling and taking bonds out.{" "}
                <strong>Still works:</strong> paying back.
              </span>
            </Notice>
          ) : null}
          {snapshot.health.frozen ? (
            <Notice tone="danger" title="The vault is frozen" testId="vault-frozen-notice">
              {ERROR_MESSAGES.VaultFrozen}
            </Notice>
          ) : null}
          {lossOpen ? (
            <Notice tone="danger" title="Bonds are missing from the vault" testId="unbooked-loss-notice">
              The vault holds{" "}
              <span className="numeric font-semibold">
                {formatAmount(unbooked, { maxDecimals: 7 })} {BOND_SYMBOL}
              </span>{" "}
              less than it should, and it is not settled who pays for them.
              <span className="mt-1 block">
                <strong>Stopped for everyone:</strong> taking bonds out, getting dollars, paying, selling and swapping PTSI for bonds.{" "}
                <strong>Still works:</strong> paying back.
              </span>
            </Notice>
          ) : null}
          {!frozen && (limit.overLimit || closeable) ? (
            <Notice tone="warning" title={closeable ? "Too close to your locked bonds' value" : "Above the current limit"} testId="over-limit-notice">
              {closeable ? (
                <span data-testid="over-close-line-text">
                  What you owe is above {formatBps(DEFAULT_PARAMS.closeLtvBps)} of your locked bonds&apos; value. Once 24
                  hours have passed since someone reported it, and while it is above that line, the vault lets anyone pay back
                  what you owe and take locked bonds worth that amount plus 2%. Pay back or lock more bonds to get under it.
                </span>
              ) : (
                <span data-testid="above-limit-text">
                  You are above today&apos;s limit, so you cannot get more dollars or take bonds out until you pay back or the
                  limit rises. Nothing is sold: the limit falls when the official price is old, and that alone never closes an
                  account.
                </span>
              )}
            </Notice>
          ) : null}
          {report ? (
            <Notice tone="warning" title="Your account was reported" testId="close-notice">
              <span data-testid="close-clock">
                Reported as above {formatBps(DEFAULT_PARAMS.closeLtvBps)} of its locked bonds&apos; value on {formatMoment(report.since, "en")}. That
                report still counts: {closeable ? "your account" : "if what you owe goes above that line again, your account"} can be closed{" "}
                {report.due ? "at once, with no new wait" : `from ${formatMoment(report.until, "en")}`}. Paying back everything ends it.
              </span>
            </Notice>
          ) : null}
          {price.maxLtvBps === 0 ? (
            <Notice tone="warning" title="Getting new dollars is paused" testId="stale-notice">
              {ERROR_MESSAGES.StalePrice}
            </Notice>
          ) : null}
        </div>
      ) : null}

      <MoneyMap
        money={money}
        price={price}
        moves={moves}
        turn={turn}
        quiet
        room={limit}
        worth={limit.collateralValue}
        testIds={{ bond: "stat-bond-balance", collateral: "stat-collateral", debt: "stat-debt", ptsi: "stat-ptsi-balance" }}
      />

      <div className="space-y-3">
        {/* Bonds on the left, dollars on the right, each pair under the way it moves things. */}
        <div role="tablist" aria-label="Vault actions" className="grid grid-cols-2 gap-2 md:grid-cols-[1fr_1fr_1.5rem_1fr_1fr]">
          {ACTIONS.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              ref={(node) => {
                tabs.current[name] = node;
              }}
              aria-selected={action === name}
              data-testid={`tab-${name}`}
              onClick={() => setAction(name)}
              className={`min-h-12 border border-edge px-2 text-body font-semibold ${ACTION_PLACE[name]} ${
                action === name ? "bg-accent text-paper" : "text-accent hover:bg-desk"
              }`}
            >
              {ACTION_LABELS[name]}
            </button>
          ))}
        </div>

        {action !== null ? (
          <div className={`relative ${FORM_SURFACE}`}>
            <button
              type="button"
              data-testid="action-close"
              aria-label="Close the form"
              onClick={() => {
                tabs.current[action]?.focus();
                setAction(null);
              }}
              className="absolute right-2 top-2 flex size-11 items-center justify-center text-muted hover:bg-desk hover:text-ink lg:size-9"
            >
              <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" aria-hidden="true">
                <path d="m3.5 3.5 9 9m0-9-9 9" />
              </svg>
            </button>
            {action === "deposit" ? (
              <ActionPanel
                wide
                key="deposit"
                id="deposit"
                title="Lock bonds"
                description="Moves bonds from your wallet into the vault. They stay yours and keep earning."
                unit={BOND_SYMBOL}
                max={balances.bond}
                maxLabel="Wallet"
                confirmLabel="Confirm locking bonds"
                build={(amount) => ({ kind: "deposit", user: address, amount })}
              />
            ) : null}
            {action === "mint" ? (
              <ActionPanel
                wide
                key="mint"
                id="mint"
                title="Get dollars"
                description="Puts PTSI dollars in your wallet against your locked bonds, up to the current limit."
                unit={PTSI_SYMBOL}
                max={limit.available}
                maxLabel="You can still get"
                confirmLabel="Confirm getting dollars"
                build={(amount) => ({ kind: "mint", user: address, amount })}
              />
            ) : null}
            {action === "repay" ? (
              <ActionPanel
                wide
                key="repay"
                id="repay"
                title="Pay back"
                description="Takes PTSI from your wallet and lowers what you owe. Always available."
                unit={PTSI_SYMBOL}
                max={repayMax}
                maxLabel="You can pay back"
                confirmLabel="Confirm paying back"
                build={(amount) => ({ kind: "repay", user: address, amount })}
              />
            ) : null}
            {action === "withdraw" ? (
              <ActionPanel
                wide
                key="withdraw"
                id="withdraw"
                title="Take bonds out"
                description="Returns bonds to your wallet, as long as what stays still covers what you owe."
                unit={BOND_SYMBOL}
                max={position.debt === 0n ? position.collateral : undefined}
                maxLabel="Locked bonds"
                confirmLabel="Confirm taking bonds out"
                build={(amount) => ({ kind: "withdraw", user: address, amount })}
              />
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="grid gap-6 border-t border-line pt-5 md:grid-cols-2 md:gap-0">
        <div className="md:pr-8">
          <PriceSummary snapshot={snapshot} />
        </div>
        <div className="border-t border-line pt-5 md:border-l md:border-t-0 md:pl-8 md:pt-0">
          <MarketCard />
        </div>
      </div>
      <PtsiNote />
    </div>
  );
}

export function VaultScreen() {
  return (
    <AccountGate intro={<PageHeader title="My vault" lead={LEAD} />}>
      {(account, snapshot) => <VaultContent account={account} snapshot={snapshot} />}
    </AccountGate>
  );
}
