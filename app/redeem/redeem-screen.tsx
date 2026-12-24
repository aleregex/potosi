"use client";

import type { AccountSnapshot, Snapshot } from "@/app/potosi-provider";
import { AccountGate } from "@/app/ui/account-gate";
import { ActionPanel } from "@/app/ui/action-panel";
import { Card, Notice, PageHeader, Stat } from "@/app/ui/primitives";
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

const LEAD = "Swap PTSI for bonds at the official price.";

function RedeemContent({ account, snapshot }: { account: AccountSnapshot; snapshot: Snapshot }) {
  const { address, balances, position } = account;
  const { price, health } = snapshot;

  const frozen = position.state === "frozen";
  const example = redeemQuote(EXAMPLE_PTSI, price.navAccrued, DEFAULT_PARAMS);

  return (
    <div className="space-y-5">
      <PageHeader title="Swap for bonds" lead={LEAD} />
      <PtsiNote />

      {frozen ? (
        <Notice tone="danger" title="Your account in the vault is frozen" testId="frozen-notice">
          {ERROR_MESSAGES.PositionFrozen} If the issuer froze this account, it cannot receive bonds by swapping either.
        </Notice>
      ) : null}
      {health.frozen ? (
        <Notice tone="danger" title="The vault is frozen" testId="vault-frozen-notice">
          {ERROR_MESSAGES.VaultFrozen}
        </Notice>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Stat label="Dollars you have" value={formatAmount(balances.ptsi)} unit={PTSI_SYMBOL} testId="stat-ptsi-balance" />
        <Stat label="Your bonds" value={formatAmount(balances.bond)} unit={BOND_SYMBOL} testId="stat-bond-balance" />
      </div>

      <Card data-testid="redeem-rate">
        <h2 className="text-lg font-semibold">1 {PTSI_SYMBOL} = 1 dollar of bond</h2>
        <p className="mt-1 text-sm">
          Official price per bond, with interest added:{" "}
          <span className="numeric font-semibold">${formatAmount(price.navAccrued, { minDecimals: 7 })}</span>
        </p>
        <p className="text-sm">Fee {formatBps(DEFAULT_PARAMS.redeemFeeBps)}, paid in bonds.</p>
        <p className="mt-2 text-sm text-muted" data-testid="redeem-example">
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
        </p>
      </Card>

      {!frozen && !health.frozen ? (
        <Notice testId="redeem-available">
          Swapping does not depend on fresh prices: it works even when getting new dollars is paused. It is paid from the
          vault&apos;s own bonds.
        </Notice>
      ) : null}

      <Card>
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
      </Card>
    </div>
  );
}

export function RedeemScreen() {
  return (
    <AccountGate
      intro={
        <>
          <PageHeader title="Swap for bonds" lead={LEAD} />
          <div className="mb-5">
            <PtsiNote />
          </div>
        </>
      }
    >
      {(account, snapshot) => <RedeemContent account={account} snapshot={snapshot} />}
    </AccountGate>
  );
}
