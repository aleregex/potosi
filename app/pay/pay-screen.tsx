"use client";

import { useId, useState } from "react";
import { usePotosi, type AccountSnapshot, type Snapshot } from "@/app/potosi-provider";
import { AccountGate } from "@/app/ui/account-gate";
import { ActionPanel } from "@/app/ui/action-panel";
import { Card, Notice, PageHeader, Stat } from "@/app/ui/primitives";
import { PtsiNote } from "@/app/ui/ptsi-note";
import { BOND_SYMBOL, ERROR_MESSAGES, PTSI_SYMBOL, formatAmount, weekdayName } from "@/lib/potosi";

const LEAD = "Pay an invoice in one step, straight from your locked bonds.";

function PayContent({ account, snapshot }: { account: AccountSnapshot; snapshot: Snapshot }) {
  const { mode, payee } = usePotosi();
  const recipientId = useId();
  const [recipient, setRecipient] = useState(payee?.screen ?? "");
  const { address, position, limit } = account;
  const { price, health } = snapshot;

  const frozen = position.state === "frozen";
  const paused = price.maxLtvBps === 0 || price.mintPrice === null;
  const pausedError = price.maxLtvBps === 0 ? "StalePrice" : (price.mintPriceError ?? "NotEnoughOracles");
  const day = weekdayName(price.now);
  const weekend = day === "Saturday" || day === "Sunday";
  const blocked = frozen || paused || health.frozen;

  return (
    <div className="space-y-4">
      <PageHeader title="Pay" lead={LEAD} />
      <PtsiNote />

      {frozen ? (
        <Notice tone="danger" title="Your account in the vault is frozen" testId="frozen-notice">
          {ERROR_MESSAGES.PositionFrozen} Other accounts in the vault are not affected.
        </Notice>
      ) : null}
      {health.frozen ? (
        <Notice tone="danger" title="The vault is frozen" testId="vault-frozen-notice">
          {ERROR_MESSAGES.VaultFrozen}
        </Notice>
      ) : null}
      {paused ? (
        <Notice tone="warning" title="New payments are paused" testId="paused-notice">
          {ERROR_MESSAGES[pausedError]}
        </Notice>
      ) : null}

      <Notice tone={weekend && !blocked ? "positive" : "neutral"} testId="pay-weekday">
        {weekend
          ? `It is ${day}. Banks are closed${
              blocked
                ? " and the bond issuer is not redeeming."
                : ", the bond issuer is not redeeming, and this payment still settles in one step."
            }`
          : `It is ${day}. A payment settles in one step, on any day of the week.`}
      </Notice>

      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-3 lg:items-start">
        <Card className="order-2 min-w-0 lg:order-1 lg:col-span-2 [overflow-wrap:anywhere]">
          <ActionPanel
            id="pay"
            title="Pay an invoice"
            description="Gets PTSI dollars against your locked bonds and sends them to the recipient."
            unit={PTSI_SYMBOL}
            max={limit.available}
            maxLabel="You can still get"
            confirmLabel="Confirm payment"
            build={(amount) => {
              const to = recipient.trim();
              if (to === "") return "Enter the recipient address.";
              return { kind: "pay", user: address, to, amount };
            }}
            previewNote={() => "Your bonds stay in the vault and keep earning."}
          >
            <div>
              <label htmlFor={recipientId} className="text-sm font-medium">
                Recipient address
              </label>
              <input
                id={recipientId}
                data-testid="pay-recipient"
                autoComplete="off"
                spellCheck={false}
                value={recipient}
                onChange={(event) => setRecipient(event.target.value)}
                className="mt-1 block h-11 w-full rounded-lg border border-ink/25 bg-field px-3 text-base lg:h-10 lg:text-[15px]"
              />
              {mode === "mock" ? null : (
                <p className="mt-1 text-xs text-muted">
                  A Stellar address. It starts with a test account of this project, standing in for a supplier.
                </p>
              )}
            </div>
          </ActionPanel>
        </Card>
        <div className="order-1 flex min-w-0 flex-col gap-3 lg:order-2">
          <div className="grid grid-cols-2 gap-3 [&>*:first-child]:col-span-2 sm:grid-cols-3 sm:[&>*:first-child]:col-span-1 lg:grid-cols-1">
            <Stat label="You can still get" value={formatAmount(limit.available)} unit={PTSI_SYMBOL} testId="stat-available" />
            <Stat label="Locked bonds" value={formatAmount(position.collateral)} unit={BOND_SYMBOL} testId="stat-collateral" />
            <Stat label="Dollars you owe" value={formatAmount(position.debt)} unit={PTSI_SYMBOL} testId="stat-debt" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function PayScreen() {
  return (
    <AccountGate
      intro={
        <>
          <PageHeader title="Pay" lead={LEAD} />
          <div className="mb-4">
            <PtsiNote />
          </div>
        </>
      }
    >
      {(account, snapshot) => <PayContent account={account} snapshot={snapshot} />}
    </AccountGate>
  );
}
