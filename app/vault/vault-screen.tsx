"use client";

import { useState } from "react";
import type { AccountSnapshot, Snapshot } from "@/app/potosi-provider";
import { AccountGate } from "@/app/ui/account-gate";
import { ActionPanel } from "@/app/ui/action-panel";
import { Badge, Card, Notice, PageHeader, Stat } from "@/app/ui/primitives";
import { BOND_SYMBOL, ERROR_MESSAGES, PTSI_SYMBOL, formatAmount, formatBps, shortAddress } from "@/lib/potosi";

const ACTIONS = ["deposit", "mint", "repay", "withdraw"] as const;
type Action = (typeof ACTIONS)[number];

const ACTION_LABELS: Record<Action, string> = {
  deposit: "Deposit",
  mint: "Mint",
  repay: "Repay",
  withdraw: "Withdraw",
};

function LimitMeter({ account, snapshot }: { account: AccountSnapshot; snapshot: Snapshot }) {
  const { position, limit } = account;
  const { price } = snapshot;
  const used = limit.maxDebt > 0n ? Number((position.debt * 10_000n) / limit.maxDebt) / 100 : position.debt > 0n ? 100 : 0;
  const width = Math.min(100, used);
  const paused = price.maxLtvBps === 0 || price.mintPrice === null;

  return (
    <Card data-testid="limit-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Current limit</h2>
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
          <dt className="text-muted">Room left</dt>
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
  const { address, balances, position, limit } = account;
  const { price } = snapshot;
  const frozen = position.state === "frozen";
  const empty = position.collateral === 0n && position.debt === 0n;
  const repayMax = position.debt < balances.ptsi ? position.debt : balances.ptsi;

  return (
    <div className="space-y-5">
      <PageHeader
        title="My vault"
        lead="Deposit bonds as collateral, mint PTSI against them and get the bonds back when you repay."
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

      {frozen ? (
        <Notice tone="danger" title="This position is frozen" testId="frozen-notice">
          {ERROR_MESSAGES.PositionFrozen} Other positions are not affected.
        </Notice>
      ) : null}
      {snapshot.health.frozen ? (
        <Notice tone="danger" title="The vault is frozen" testId="vault-frozen-notice">
          {ERROR_MESSAGES.VaultFrozen}
        </Notice>
      ) : null}
      {!frozen && limit.overLimit ? (
        <Notice tone="warning" title="Above the current limit" testId="over-limit-notice">
          The official price got older and the limit fell below what you owe. Nothing is sold right away. You cannot mint
          more until you repay{" "}
          <span className="numeric font-semibold">
            {formatAmount(position.debt - limit.maxDebt)} {PTSI_SYMBOL}
          </span>{" "}
          or the next official price arrives. If the debt stays above the limit for more than 24 hours, the vault
          contract lets anyone repay it and take collateral worth the debt plus 2%.
        </Notice>
      ) : null}
      {price.maxLtvBps === 0 ? (
        <Notice tone="warning" title="New minting is paused" testId="stale-notice">
          {ERROR_MESSAGES.StalePrice}
        </Notice>
      ) : null}
      {empty && !frozen ? (
        <Notice testId="empty-notice">Your vault is empty. Deposit bonds to start minting PTSI.</Notice>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Your bonds" value={formatAmount(balances.bond)} unit={BOND_SYMBOL} testId="stat-bond-balance" />
        <Stat
          label="Locked as collateral"
          value={formatAmount(position.collateral)}
          unit={BOND_SYMBOL}
          hint={`Worth $${formatAmount(limit.collateralValue)} and still earning`}
          testId="stat-collateral"
        />
        <Stat label="Dollars you owe" value={formatAmount(position.debt)} unit={PTSI_SYMBOL} testId="stat-debt" />
        <Stat label="Dollars you have" value={formatAmount(balances.ptsi)} unit={PTSI_SYMBOL} testId="stat-ptsi-balance" />
      </div>

      <LimitMeter account={account} snapshot={snapshot} />

      <Card>
        <div role="tablist" aria-label="Vault actions" className="mb-4 flex flex-wrap gap-1.5">
          {ACTIONS.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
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
            title="Deposit bonds"
            description="Moves bonds from your wallet into the vault as collateral. They keep earning."
            unit={BOND_SYMBOL}
            max={balances.bond}
            maxLabel="Wallet"
            confirmLabel="Confirm deposit"
            build={(amount) => ({ kind: "deposit", user: address, amount })}
          />
        ) : null}
        {action === "mint" ? (
          <ActionPanel
            key="mint"
            id="mint"
            title="Mint PTSI"
            description="Mints PTSI to your wallet against your collateral, up to the current limit."
            unit={PTSI_SYMBOL}
            max={limit.available}
            maxLabel="Room left"
            confirmLabel="Confirm mint"
            build={(amount) => ({ kind: "mint", user: address, amount })}
          />
        ) : null}
        {action === "repay" ? (
          <ActionPanel
            key="repay"
            id="repay"
            title="Repay PTSI"
            description="Burns PTSI from your wallet and lowers what you owe. Always available."
            unit={PTSI_SYMBOL}
            max={repayMax}
            maxLabel="Can repay"
            confirmLabel="Confirm repayment"
            build={(amount) => ({ kind: "repay", user: address, amount })}
          />
        ) : null}
        {action === "withdraw" ? (
          <ActionPanel
            key="withdraw"
            id="withdraw"
            title="Withdraw bonds"
            description="Returns bonds to your wallet, as long as what stays still covers what you owe."
            unit={BOND_SYMBOL}
            max={position.debt === 0n ? position.collateral : undefined}
            maxLabel="Collateral"
            confirmLabel="Confirm withdrawal"
            build={(amount) => ({ kind: "withdraw", user: address, amount })}
          />
        ) : null}
      </Card>
    </div>
  );
}

export function VaultScreen() {
  return <AccountGate>{(account, snapshot) => <VaultContent account={account} snapshot={snapshot} />}</AccountGate>;
}
