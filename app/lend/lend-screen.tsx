"use client";

import Link from "next/link";
import { useState } from "react";
import { usePotosi } from "@/app/potosi-provider";
import { AccountGate } from "@/app/ui/account-gate";
import { ActionForm, DoneNotice, type Done, type Review } from "@/app/ui/action-panel";
import { Figure } from "@/app/ui/figure";
import { Button, FORM_SURFACE, Notice, SECTION, SECTION_TITLE, Skeleton, TEXT_LINK } from "@/app/ui/primitives";
import { PtsiNote } from "@/app/ui/ptsi-note";
import { useFollowing } from "@/app/ui/use-reading";
import {
  INTEREST_XLM,
  PTSI_SYMBOL,
  formatAge,
  formatAmount,
  isPotosiError,
  type Lending,
  type LendingAccount,
  type LendingAction,
  type LendingChange,
  type LendingReceipt,
} from "@/lib/potosi";

const ACTIONS = ["supply", "borrow", "repay", "withdraw"] as const;
type Action = (typeof ACTIONS)[number];

const LABELS: Record<Action, string> = { supply: "Supply PTSI", borrow: "Borrow USDC", repay: "Pay back USDC", withdraw: "Take PTSI back" };

const FORMS: Record<Action, { description: string; unit: string; confirm: string; maxLabel: string; max: (account: LendingAccount) => bigint }> = {
  supply: {
    description: "Puts PTSI from your wallet in the pool, where it can back a loan.",
    unit: "PTSI",
    confirm: "Confirm supplying",
    maxLabel: "Wallet",
    max: (account) => account.ptsiWallet,
  },
  borrow: {
    description: "Takes USDC from the pool against the PTSI you supplied. You owe it back, with interest.",
    unit: "USDC",
    confirm: "Confirm borrowing",
    maxLabel: "You may borrow",
    max: (account) => account.canBorrow,
  },
  repay: {
    description: "Returns USDC to the pool. It never takes more than you owe.",
    unit: "USDC",
    confirm: "Confirm paying back",
    maxLabel: "You can pay back",
    max: (account) => account.canRepay,
  },
  withdraw: {
    description: "Brings PTSI back to your wallet, as long as what stays still covers what you owe.",
    unit: "PTSI",
    confirm: "Confirm taking it back",
    maxLabel: "You can take",
    max: (account) => account.canWithdraw,
  },
};

const amount = (value: bigint) => formatAmount(value);
/** Debts grow by the second, so they are shown to the last digit. */
const exact = (value: bigint) => formatAmount(value, { maxDecimals: 7 });

function lines(changes: LendingChange[]) {
  return changes.map(({ label, delta, unit }) => ({ label, value: `${delta < 0n ? "-" : "+"}${exact(delta < 0n ? -delta : delta)} ${unit}` }));
}

const done = (receipt: LendingReceipt): Done => ({ ...receipt, lines: lines(receipt.changes) });

type Available = Extract<Lending, { available: true }>;

function Header({ pool }: { pool: Available | null }) {
  return (
    <header>
      <h1 className="display max-w-[30ch] text-pretty text-[26px] lg:text-[34px]" data-testid="lend-headline">
        {pool === null ? (
          "Lending"
        ) : (
          <>
            The lending pool holds {amount(pool.totals.ptsiSupplied)} {PTSI_SYMBOL} and has lent out {amount(pool.totals.usdcBorrowed)} USDC.
          </>
        )}
      </h1>
      <p className="mt-2 max-w-2xl text-[15px] text-muted">
        {pool?.simulated
          ? "A simulated lending pool: supply PTSI and borrow a test USDC against it. Nothing here is on a network, and no interest is added."
          : "A test pool on Blend, on Stellar testnet: supply PTSI and borrow Blend's test USDC against it. The pool is told that each is worth 1 dollar. That is assumed, not measured."}
      </p>
    </header>
  );
}

function PoolFigures({ pool }: { pool: Available }) {
  const source = pool.simulated ? "Read from the simulated pool" : "Read from the pool's reserves on testnet";
  return (
    <section className={SECTION} aria-labelledby="pool-heading">
      <h2 id="pool-heading" className={SECTION_TITLE}>
        The pool
      </h2>
      <dl className="mt-1">
        <Figure label={`${PTSI_SYMBOL} supplied`} value={amount(pool.totals.ptsiSupplied)} source={source} testId="lend-pool-ptsi" />
        <Figure label="USDC supplied" value={amount(pool.totals.usdcSupplied)} source={source} testId="lend-pool-usdc" />
        <Figure label="USDC borrowed" value={amount(pool.totals.usdcBorrowed)} source={source} testId="lend-pool-borrowed" />
      </dl>
    </section>
  );
}

function AccountFigures({ account, simulated }: { account: LendingAccount; simulated: boolean }) {
  const pool = simulated ? "Read from the simulated pool" : "Read from your positions in the pool";
  const wallet = simulated ? "Read from the simulated wallet" : "Read from the token on testnet";
  return (
    <section className={SECTION} aria-labelledby="yours-heading">
      <h2 id="yours-heading" className={SECTION_TITLE}>
        Yours
      </h2>
      <dl className="mt-1">
        <Figure label={`${PTSI_SYMBOL} in your wallet`} value={amount(account.ptsiWallet)} source={wallet} testId="lend-wallet-ptsi" />
        <Figure label="USDC in your wallet" value={exact(account.usdcWallet ?? 0n)} source={wallet} testId="lend-wallet-usdc" />
        <Figure label={`${PTSI_SYMBOL} you supplied`} value={amount(account.supplied)} source={pool} testId="lend-supplied" />
        <Figure label="USDC you owe" value={exact(account.owed)} source={pool} testId="lend-owed" />
        <Figure
          label="USDC you may still borrow"
          value={amount(account.canBorrow)}
          source={simulated ? "Worked out from the simulated pool's factors" : "Worked out from the pool's factors and prices"}
          testId="lend-can-borrow"
        />
      </dl>
    </section>
  );
}

/** The one extra step a repayment can need: interest leaves the wallet a little short. */
function Interest({ user }: { user: string }) {
  const { client } = usePotosi();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Done | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function get() {
    if (client === null) return;
    setBusy(true);
    setProblem(null);
    try {
      setResult(done(await client.lend({ kind: "interest", user, amount: INTEREST_XLM })));
    } catch (error) {
      setProblem(isPotosiError(error) ? error.message : "Something went wrong. Nothing was changed.");
    }
    setBusy(false);
  }

  return (
    <div className="mt-4 max-w-lg space-y-3 border-t border-line pt-4" data-testid="lend-interest">
      <p className="text-sm">
        Interest is added all the time, so paying all of it takes a little more USDC than you borrowed. Your test account can swap{" "}
        {formatAmount(INTEREST_XLM)} of its test XLM for some on Soroswap.
      </p>
      {problem !== null ? (
        <Notice tone="danger" title="That did not work" testId="lend-interest-problem">
          {problem}
        </Notice>
      ) : null}
      {result !== null ? <DoneNotice done={result} /> : null}
      <Button variant="secondary" pending={busy} disabled={busy} onClick={() => void get()} data-testid="lend-interest-get">
        {busy ? "Swapping…" : "Get USDC for the interest"}
      </Button>
    </div>
  );
}

function Actions({ user, account }: { user: string; account: LendingAccount }) {
  const { client, mode, passkey } = usePotosi();
  const [action, setAction] = useState<Action>(account.supplied === 0n ? "supply" : account.owed === 0n ? "borrow" : "repay");
  const form = FORMS[action];

  if (passkey?.active) {
    return (
      <Notice tone="warning" title="Not with a passkey account" testId="lend-passkey">
        The service that pays a passkey account&apos;s fees only pays for calls to Potosí, not to the lending pool. Sign out and use a test
        account in this tab.
      </Notice>
    );
  }

  async function prepare(value: bigint): Promise<Review> {
    const operation: LendingAction = { kind: action, user, amount: value };
    const changes = await client!.simulateLending(operation);
    return {
      lines: lines(changes),
      note:
        mode !== "mock" && action === "borrow" && account.usdcWallet === null
          ? "Your account will first be set to accept this USDC, which is one more transaction."
          : null,
      call: `pool.submit: ${LABELS[action].toLowerCase()}, ${exact(value)}`,
      send: async () => done(await client!.lend(operation)),
    };
  }

  const short = account.owed > (account.usdcWallet ?? 0n);
  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="Lending actions" className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {ACTIONS.map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={action === name}
            data-testid={`lend-tab-${name}`}
            onClick={() => setAction(name)}
            className={`min-h-12 rounded-control border border-accent px-2 text-[15px] font-semibold ${
              action === name ? "bg-accent text-white" : "text-accent hover:bg-mint-light"
            }`}
          >
            {LABELS[name]}
          </button>
        ))}
      </div>
      <div className={FORM_SURFACE}>
        <ActionForm
          wide
          key={action}
          id={`lend-${action}`}
          title={LABELS[action]}
          description={form.description}
          unit={form.unit}
          max={form.max(account)}
          maxLabel={form.maxLabel}
          confirmLabel={form.confirm}
          prepare={prepare}
        />
        {action === "repay" && short && mode !== "mock" ? <Interest user={user} /> : null}
      </div>
    </div>
  );
}

export function LendScreen() {
  const { data, failed, refresh } = useFollowing((client, account) => client.lending(account));
  const pool = data?.available ? data : null;

  const problem = failed ? (
    <Notice tone="warning" title="Could not read the pool" testId="lend-failed">
      <p>{pool === null ? "Nothing to show until it answers." : "The figures below are from the last time it answered."}</p>
      <Button variant="secondary" className="mt-2" onClick={refresh} data-testid="lend-retry">
        Try again
      </Button>
    </Notice>
  ) : null;

  const top = (
    <div className="mb-6 space-y-5">
      <Header pool={pool} />
      {problem}
      {data?.available === false ? (
        <Notice testId="lend-none">No lending pool is recorded for this deployment.</Notice>
      ) : null}
      {data === null && !failed ? (
        <div data-testid="lend-loading">
          <p className="mb-2 text-sm text-muted" role="status">
            Reading the pool…
          </p>
          <Skeleton className="h-40" />
        </div>
      ) : null}
      {pool !== null && !pool.lends ? (
        <Notice tone="warning" title="The pool is not lending right now" testId="lend-closed">
          {pool.priceAgeSecs === null
            ? "It has no test price."
            : `Its test price is ${formatAge(pool.priceAgeSecs)} old, and it refuses one older than a day. Only whoever set the pool up can renew it.`}
        </Notice>
      ) : null}
    </div>
  );

  return (
    <AccountGate
      intro={
        <>
          {top}
          {pool !== null ? (
            <div className="mb-6 max-w-xl">
              <PoolFigures pool={pool} />
            </div>
          ) : null}
        </>
      }
    >
      {(account) => {
        const yours = pool?.account ?? null;
        return (
          <div>
            {top}
            {pool !== null && yours !== null ? (
              <div className="space-y-6">
                {yours.ptsiWallet === 0n && yours.supplied === 0n && yours.owed === 0n ? (
                  <div data-testid="lend-empty">
                    <p className="text-[15px]">You have no PTSI yet, and the pool takes nothing else from you.</p>
                    <Link href="/vault" className={TEXT_LINK}>
                      Get dollars on the Overview first
                    </Link>
                  </div>
                ) : (
                  <Actions key={account.address} user={account.address} account={yours} />
                )}
                <div className="grid gap-x-12 gap-y-6 lg:grid-cols-2">
                  <AccountFigures account={yours} simulated={pool.simulated} />
                  <PoolFigures pool={pool} />
                </div>
              </div>
            ) : null}
            <div className="mt-6">
              <PtsiNote />
            </div>
          </div>
        );
      }}
    </AccountGate>
  );
}
