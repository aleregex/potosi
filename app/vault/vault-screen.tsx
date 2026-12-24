"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type { AccountSnapshot, Snapshot } from "@/app/potosi-provider";
import { AccountGate } from "@/app/ui/account-gate";
import { ActionPanel } from "@/app/ui/action-panel";
import { MoneyPicture } from "@/app/ui/money-picture";
import { Badge, Button, Card, Notice, PageHeader } from "@/app/ui/primitives";
import { PtsiNote } from "@/app/ui/ptsi-note";
import { MarketCard } from "./market-card";
import {
  BOND_SYMBOL,
  DEFAULT_PARAMS,
  ERROR_MESSAGES,
  PTSI_SYMBOL,
  closeLine,
  formatAmount,
  formatBps,
  shortAddress,
} from "@/lib/potosi";

const ACTIONS = ["deposit", "mint", "repay", "withdraw"] as const;
type Action = (typeof ACTIONS)[number];

const ACTION_LABELS: Record<Action, string> = {
  deposit: "Lock bonds",
  mint: "Get dollars",
  repay: "Pay back",
  withdraw: "Take bonds out",
};

const LEAD = "Lock bonds, get dollars against them, and pay to get them back.";

const STAT_IDS = {
  bond: "stat-bond-balance",
  collateral: "stat-collateral",
  debt: "stat-debt",
  ptsi: "stat-ptsi-balance",
};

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
    <div
      className="flex flex-col gap-3 rounded-lg border border-accent/40 bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
      data-testid="next-step"
    >
      <p>
        <span className="block text-xs font-semibold uppercase tracking-wide text-muted">What you can do now</span>
        <span className="mt-0.5 block font-semibold">{text}</span>
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {action ? (
          <Button data-testid="next-step-action" onClick={() => onSelect(action)}>
            {ACTION_LABELS[action]}
          </Button>
        ) : null}
        {link ? (
          <Link href={link.href} className="inline-flex min-h-11 items-center text-sm font-semibold text-accent underline underline-offset-4">
            {link.label}
          </Link>
        ) : null}
      </div>
    </div>
  );
}

function LimitMeter({ account, snapshot }: { account: AccountSnapshot; snapshot: Snapshot }) {
  const { position, limit } = account;
  const { price } = snapshot;
  const used = limit.maxDebt > 0n ? Number((position.debt * 10_000n) / limit.maxDebt) / 100 : position.debt > 0n ? 100 : 0;
  const width = Math.min(100, used);
  const paused = price.maxLtvBps === 0 || price.mintPrice === null;

  return (
    <Card data-testid="limit-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">How much you can get right now</h2>
        <p className="text-sm">
          <span className="numeric font-semibold" data-testid="limit-percent">
            {paused ? "paused" : formatBps(price.maxLtvBps)}
          </span>
          <span className="ml-1 text-muted">of the bond&apos;s value</span>
        </p>
      </div>
      <div
        className="mt-3 h-3 w-full overflow-hidden rounded-full bg-silver"
        role="meter"
        aria-label="Share of the limit in use"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(width)}
      >
        <div className={`h-full ${limit.overLimit ? "bg-danger" : "bg-accent"}`} style={{ width: `${width}%` }} />
      </div>
      <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-muted">Dollars you owe</dt>
          <dd className="numeric font-medium">
            {formatAmount(position.debt)} {PTSI_SYMBOL}
          </dd>
        </div>
        <div>
          <dt className="text-muted">Limit</dt>
          <dd className="numeric font-medium" data-testid="limit-max">
            {formatAmount(limit.maxDebt)} {PTSI_SYMBOL}
          </dd>
        </div>
        <div>
          <dt className="text-muted">You can still get</dt>
          <dd className="numeric font-medium" data-testid="limit-available">
            {formatAmount(limit.available)} {PTSI_SYMBOL}
          </dd>
        </div>
      </dl>
    </Card>
  );
}

function VaultContent({ account, snapshot }: { account: AccountSnapshot; snapshot: Snapshot }) {
  const [action, setAction] = useState<Action>("deposit");
  const tabs = useRef<Partial<Record<Action, HTMLButtonElement | null>>>({});
  const { address, balances, position, limit } = account;
  const { price } = snapshot;
  const frozen = position.state === "frozen";
  const empty = position.collateral === 0n && position.debt === 0n;
  const repayMax = position.debt < balances.ptsi ? position.debt : balances.ptsi;
  const { unbooked } = snapshot.health;
  const lossOpen = unbooked > 0n;
  const closeable = closeLine(position, price.mintPrice).over;
  const unusual = frozen || snapshot.health.frozen || lossOpen || limit.overLimit || closeable;
  const suggestion = unusual ? null : suggest(account, price.maxLtvBps > 0 && price.mintPrice !== null);

  function select(name: Action) {
    setAction(name);
    // Focusing the tab also scrolls the form into view.
    tabs.current[name]?.focus();
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="My vault"
        lead={LEAD}
        aside={
          <div className="flex items-center gap-2 text-sm">
            <span className="numeric text-muted" data-testid="account-address" title={address}>
              {shortAddress(address)}
            </span>
            <Badge tone={frozen ? "danger" : "positive"} testId="position-state">
              {frozen ? "Frozen" : "Active"}
            </Badge>
          </div>
        }
      />

      <PtsiNote />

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
              What you owe is above {formatBps(DEFAULT_PARAMS.closeLtvBps)} of your locked bonds&apos; value. If it stays
              there for more than 24 hours after someone reports it, the vault lets anyone pay back what you owe and take
              locked bonds worth that amount plus 2%. Pay back or lock more bonds to get under it.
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
      {price.maxLtvBps === 0 ? (
        <Notice tone="warning" title="Getting new dollars is paused" testId="stale-notice">
          {ERROR_MESSAGES.StalePrice}
        </Notice>
      ) : null}
      {empty && !frozen ? (
        <Notice testId="empty-notice">Your vault is empty.</Notice>
      ) : null}

      <MoneyPicture
        money={{ bond: balances.bond, ptsi: balances.ptsi, collateral: position.collateral, debt: position.debt, paidOut: 0n }}
        lockedHint={`Worth $${formatAmount(limit.collateralValue)} and still earning`}
        testIds={STAT_IDS}
        wide
      />

      {suggestion ? <NextStep suggestion={suggestion} onSelect={select} /> : null}

      <LimitMeter account={account} snapshot={snapshot} />

      <Card>
        <div role="tablist" aria-label="Vault actions" className="mb-4 flex flex-wrap gap-1.5">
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
              className={`min-h-10 rounded-md border px-3.5 text-sm font-semibold ${
                action === name ? "border-ink bg-ink text-paper" : "border-ink/20 bg-surface hover:border-ink/50"
              }`}
            >
              {ACTION_LABELS[name]}
            </button>
          ))}
        </div>

        {action === "deposit" ? (
          <ActionPanel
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
      </Card>

      <MarketCard />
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
