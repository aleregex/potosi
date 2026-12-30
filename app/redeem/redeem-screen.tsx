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
  redeemQuote,
} from "@/lib/potosi";

const EXAMPLE_PTSI = 100n * SCALE;

const LEAD = "Swap PTSI for the vault's own bonds.";

function RedeemContent({ account, snapshot }: { account: AccountSnapshot; snapshot: Snapshot }) {
  const { address, balances, position } = account;
  const { price, health } = snapshot;

  const frozen = position.state === "frozen";
  const { redeemPrice, redeemPriceError } = price;
  const example = redeemPrice === null ? null : redeemQuote(EXAMPLE_PTSI, redeemPrice, DEFAULT_PARAMS);

  return (
    <div className="space-y-4">
      <PageHeader title="Swap for bonds" lead={LEAD} />
      <PtsiNote />

      {frozen ? (
        <Notice tone="danger" title="Your account in the vault is frozen" testId="frozen-notice">
          {ERROR_MESSAGES.PositionFrozen} If the issuer froze this wallet, it cannot receive bonds by swapping either.
        </Notice>
      ) : null}
      {health.frozen ? (
        <Notice tone="danger" title="The vault is frozen" testId="vault-frozen-notice">
          {ERROR_MESSAGES.VaultFrozen}
        </Notice>
      ) : null}

      {redeemPrice === null ? (
        <Notice tone="warning" title="Swapping is paused" testId="redeem-paused">
          {redeemPriceError === "PriceDeviation"
            ? "The official price and the price sources disagree by more than 0.50%, so no bonds are given for PTSI until they agree."
            : ERROR_MESSAGES.NotEnoughOracles}{" "}
          Paying back still works, and whoever owes nothing can take their bonds out.
        </Notice>
      ) : !frozen && !health.frozen ? (
        <Notice testId="redeem-available">
          Swapping does not depend on how old the official price is: it works even when that has paused new dollars. It is
          paid from the vault&apos;s own bonds.
        </Notice>
      ) : null}

      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start lg:gap-10">
        <div className={`order-2 min-w-0 lg:order-1 ${FORM_SURFACE}`}>
          <ActionPanel
            id="redeem"
            title="Swap PTSI for bonds"
            description="Takes PTSI out of your wallet and gives you bonds worth the same, minus the fee."
            unit={PTSI_SYMBOL}
            max={balances.ptsi}
            maxLabel="Wallet"
            confirmLabel="Confirm swap"
            build={(amount) => ({ kind: "redeem", caller: address, ptsiAmount: amount })}
          />
        </div>
        <div className="order-1 flex min-w-0 flex-col gap-5 lg:order-2">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-1">
            <Stat label="Dollars you have" value={formatAmount(balances.ptsi)} unit={PTSI_SYMBOL} testId="stat-ptsi-balance" />
            <Stat label="Your bonds" value={formatAmount(balances.bond)} unit={BOND_SYMBOL} testId="stat-bond-balance" />
          </div>
          <section data-testid="redeem-rate" className={SECTION}>
            <h2 className={SECTION_TITLE}>1 {PTSI_SYMBOL} = 1 dollar of bond</h2>
            {redeemPrice === null ? null : (
              <p className="mt-1 text-small">
                Price per bond:{" "}
                <span className="numeric font-semibold">${formatAmount(redeemPrice, { minDecimals: 7 })}</span>
              </p>
            )}
            <p className="text-small">Fee {formatBps(DEFAULT_PARAMS.redeemFeeBps)}, paid in bonds.</p>
            {example === null ? null : (<p className="mt-2 text-small text-muted" data-testid="redeem-example">
              Example: swapping{" "}
              <span className="numeric">
                {formatAmount(EXAMPLE_PTSI)} {PTSI_SYMBOL}
              </span>{" "}
              gives{" "}
              <span className="numeric font-semibold">
                {formatAmount(example.out)} {BOND_SYMBOL}
              </span>
              , after a fee of{" "}
              <span className="numeric">
                {formatAmount(example.fee)} {BOND_SYMBOL}
              </span>
              .
            </p>)}
          </section>
        </div>
      </div>
    </div>
  );
}

export function RedeemScreen() {
  return (
    <AccountGate
      intro={
        <>
          <PageHeader title="Swap for bonds" lead={LEAD} />
          <div className="mb-4">
            <PtsiNote />
          </div>
        </>
      }
    >
      {(account, snapshot) => <RedeemContent account={account} snapshot={snapshot} />}
    </AccountGate>
  );
}
