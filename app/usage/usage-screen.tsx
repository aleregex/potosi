"use client";

import { useState, type ReactNode } from "react";
import { usePotosi } from "@/app/potosi-provider";
import { ActivitySkeleton, ActivityTable } from "@/app/ui/activity-table";
import { Button, Notice, SECTION, SECTION_TITLE, Skeleton } from "@/app/ui/primitives";
import { useReading } from "@/app/ui/use-reading";
import { formatAmount, type Usage } from "@/lib/potosi";

/** Rows of the table shown at first, and added each time. */
const PAGE = 25;

function since(time: number): string {
  return `${new Date(time * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" })} UTC`;
}

/** The history that was searched, in words. */
function windowName({ windowStart, now }: Usage): string {
  return windowStart === null ? "since the simulation started" : `in the last ${Math.round((now - windowStart) / 86_400)} days`;
}

function Figure({ label, value, source, testId }: { label: string; value: ReactNode; source: string; testId: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 border-b border-line/70 py-2.5 last:border-b-0">
      <dt className="text-[15px]">
        {label}
        <span className="block text-[13px] text-muted">{source}</span>
      </dt>
      <dd className="display numeric text-right text-[20px]" data-testid={testId}>
        {value}
      </dd>
    </div>
  );
}

function Figures({ usage }: { usage: Usage }) {
  const { current, counted, simulated } = usage;
  const window = windowName(usage);
  const vault = simulated ? "Read from the simulated vault now" : "Read from the vault now";
  const token = simulated ? "Read from the simulated token now" : "Read from the PTSI token now";
  const events = simulated ? `From the simulation's history, ${window}` : `From the vault's events ${window}`;

  return (
    <div className="grid gap-x-12 gap-y-6 lg:grid-cols-2">
      <section className={SECTION} aria-labelledby="now-heading">
        <h2 id="now-heading" className={SECTION_TITLE}>
          Right now
        </h2>
        <dl className="mt-1">
          <Figure label="Bonds locked" value={formatAmount(current.bondsLocked)} source={vault} testId="usage-bonds-locked" />
          <Figure label="Dollars in circulation" value={formatAmount(current.dollarsOutstanding)} source={token} testId="usage-outstanding" />
          <Figure label="Dollars owed by vault accounts" value={formatAmount(current.owed)} source={vault} testId="usage-owed" />
          <Figure label="Bonds held to pay for swaps" value={formatAmount(current.reserve)} source={vault} testId="usage-reserve" />
        </dl>
      </section>

      <section className={SECTION} aria-labelledby="window-heading">
        <h2 id="window-heading" className={SECTION_TITLE}>
          Counted {window}
        </h2>
        {usage.windowStart === null ? null : (
          <p className="mt-1 text-[13px] text-muted" data-testid="usage-window">
            The public network keeps events for a few days only, so these start on {since(usage.windowStart)}. They are not all-time totals.
          </p>
        )}
        <dl className="mt-1">
          <Figure label="Accounts that locked bonds" value={counted.accounts} source={events} testId="usage-accounts" />
          <Figure label="Dollars issued" value={formatAmount(counted.issued)} source={events} testId="usage-issued" />
          <Figure label="Dollars paid back" value={formatAmount(counted.paidBack)} source={events} testId="usage-paid-back" />
          <Figure label={`Sales of bonds to the vault (${formatAmount(counted.bondsSold)} bonds)`} value={counted.sales} source={events} testId="usage-sales" />
          <Figure label={`Swaps of dollars for bonds (${formatAmount(counted.dollarsSwapped)} dollars)`} value={counted.swaps} source={events} testId="usage-swaps" />
          <Figure label="Accounts closed" value={counted.closes} source={events} testId="usage-closes" />
        </dl>
      </section>
    </div>
  );
}

export function UsageScreen() {
  const { mode } = usePotosi();
  const { data, failed, busy, refresh } = useReading((client) => client.usage());
  const [shown, setShown] = useState(PAGE);
  const simulated = mode === "mock";

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="display max-w-[30ch] text-pretty text-[26px] lg:text-[34px]" data-testid="usage-headline">
            {data === null ? (
              "Usage"
            ) : (
              <>
                {formatAmount(data.current.bondsLocked)} bonds are locked in the vault and {formatAmount(data.current.dollarsOutstanding)} dollars are in
                circulation.
              </>
            )}
          </h1>
          <p className="mt-2 max-w-2xl text-[15px] text-muted">
            {simulated
              ? "These figures are from the simulation in this tab. Nothing here is on a network."
              : "Everything on this page is read from Stellar testnet when you open it. Test tokens with no value. Much of this activity comes from our own tests and demos: the network cannot tell them from visitors."}
          </p>
        </div>
        <Button variant="secondary" onClick={refresh} pending={busy} disabled={busy} data-testid="usage-refresh">
          Refresh
        </Button>
      </header>

      {failed ? (
        <Notice tone="warning" title="Could not read the network" testId="usage-failed">
          {data === null ? "Press Refresh to try again." : "The figures below are from the last time it answered."}
        </Notice>
      ) : null}

      {data === null ? (
        failed ? null : (
          <div className="space-y-6" data-testid="usage-loading">
            <Skeleton className="h-64" />
            <ActivitySkeleton rows={6} />
          </div>
        )
      ) : (
        <>
          <Figures usage={data} />
          {simulated ? null : (
            <p className="max-w-2xl text-[13px] text-muted">
              Refused attempts are not counted: a refused call leaves no event, and the network has no way to list the failed transactions of a program.
            </p>
          )}
          <section aria-labelledby="all-activity-heading">
            <h2 id="all-activity-heading" className={`mb-2 ${SECTION_TITLE}`}>
              Activity {windowName(data)}
            </h2>
            {data.items.length === 0 ? (
              <p className="text-sm text-muted" data-testid="activity-empty">
                {simulated ? "No activity yet. What you do in the demo shows up here." : "No activity in the last days."}
              </p>
            ) : (
              <ActivityTable items={data.items.slice(0, shown)} now={data.now} />
            )}
            {data.items.length > shown ? (
              <Button variant="secondary" className="mt-3" onClick={() => setShown(shown + PAGE)} data-testid="activity-more">
                Show more
              </Button>
            ) : null}
          </section>
        </>
      )}
    </div>
  );
}
