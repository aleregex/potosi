"use client";

import type { AccountSnapshot, Snapshot } from "@/app/potosi-provider";
import { AccountGate } from "@/app/ui/account-gate";
import { ActionPanel } from "@/app/ui/action-panel";
import { FORM_SURFACE, Notice, PageHeader, SECTION, SECTION_TITLE, Stat } from "@/app/ui/primitives";
import { PtsiNote } from "@/app/ui/ptsi-note";
import {
  BOND_SYMBOL,
  DEFAULT_PARAMS,
  ERROR_MESSAGES,
  PTSI_SYMBOL,
  SCALE,
  formatAmount,
  formatBps,
  sellQuote,
} from "@/lib/potosi";

const EXAMPLE_BONDS = 1_000n * SCALE;

const LEAD = "Sell the bond to the vault and receive PTSI instantly.";

function SellContent({ account, snapshot }: { account: AccountSnapshot; snapshot: Snapshot }) {
  const { address, balances, position } = account;
  const { price, health } = snapshot;

  const frozen = position.state === "frozen";
  const pausedError = price.maxLtvBps === 0 ? "StalePrice" : (price.mintPriceError ?? "NotEnoughOracles");
  // A sale needs healthy data, like a mint, and is priced at the accrual price, like a redemption.
  const sellPrice = price.maxLtvBps === 0 || price.mintPrice === null ? null : price.navAccrued;
  const example = sellPrice === null ? null : sellQuote(EXAMPLE_BONDS, sellPrice, DEFAULT_PARAMS);

  return (
    <div className="space-y-4">
      <PageHeader title="Sell" lead={LEAD} />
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

      {sellPrice === null ? (
        <Notice tone="warning" title="Selling is paused" testId="paused-notice">
          {ERROR_MESSAGES[pausedError]}
        </Notice>
      ) : null}

      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start lg:gap-10">
        <div className={`order-2 min-w-0 lg:order-1 ${FORM_SURFACE}`}>
          <ActionPanel
            id="sell"
            title="Sell bonds"
            description="Moves bonds from your wallet to the vault and pays you PTSI at once."
            unit={BOND_SYMBOL}
            max={balances.bond}
            maxLabel="Wallet"
            confirmLabel="Confirm sale"
            build={(amount) => ({ kind: "sell", user: address, bondAmount: amount })}
          />
        </div>
        <div className="order-1 flex min-w-0 flex-col gap-5 lg:order-2">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-1">
            <Stat label="Your bonds" value={formatAmount(balances.bond)} unit={BOND_SYMBOL} testId="stat-bond-balance" />
            <Stat label="Dollars you have" value={formatAmount(balances.ptsi)} unit={PTSI_SYMBOL} testId="stat-ptsi-balance" />
          </div>
          <section data-testid="sell-fee" className={SECTION}>
            <h2 className={SECTION_TITLE}>Fee {formatBps(DEFAULT_PARAMS.sellFeeBps)}</h2>
            <p className="mt-1 text-sm">
              {sellPrice === null ? (
                "The price per bond is not available right now."
              ) : (
                <>
                  Price per bond:{" "}
                  <span className="numeric font-semibold">${formatAmount(sellPrice, { minDecimals: 7 })}</span>
                </>
              )}
            </p>
            {example === null ? null : (
              <p className="mt-2 text-sm text-muted" data-testid="sell-example">
                Example: selling{" "}
                <span className="numeric">
                  {formatAmount(EXAMPLE_BONDS)} {BOND_SYMBOL}
                </span>{" "}
                pays{" "}
                <span className="numeric font-semibold">
                  {formatAmount(example.out)} {PTSI_SYMBOL}
                </span>
                , after a fee of{" "}
                <span className="numeric">
                  {formatAmount(example.fee)} {PTSI_SYMBOL}
                </span>
                .
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

export function SellScreen() {
  return (
    <AccountGate
      intro={
        <>
          <PageHeader title="Sell" lead={LEAD} />
          <div className="mb-4">
            <PtsiNote />
          </div>
        </>
      }
    >
      {(account, snapshot) => <SellContent account={account} snapshot={snapshot} />}
    </AccountGate>
  );
}
