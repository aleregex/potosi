"use client";

import Link from "next/link";
import { usePotosi } from "@/app/potosi-provider";
import { ActivitySkeleton, ActivityTable } from "@/app/ui/activity-table";
import { Button, Notice, SECTION_TITLE, TEXT_LINK } from "@/app/ui/primitives";
import { useReading } from "@/app/ui/use-reading";

const ROWS = 8;

/** The last things the deployed vault did, for anybody who doubts it does anything. */
export function RecentActivity() {
  const { mode } = usePotosi();
  const { data, failed, busy, refresh } = useReading((client) => client.recentActivity(ROWS));
  const simulated = mode === "mock";

  return (
    <section aria-labelledby="activity-heading" data-testid="activity-section">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id="activity-heading" className={SECTION_TITLE}>
          {simulated ? "Latest simulated operations" : "Latest transactions"}
        </h2>
        <Button variant="secondary" onClick={refresh} pending={busy} disabled={busy} data-testid="activity-refresh">
          Refresh
        </Button>
      </div>
      <p className="mt-1 text-small text-muted">
        {simulated
          ? "What the simulated vault did in this tab. Nothing here is on a network."
          : "What the vault did, for everybody who used it, read from Stellar testnet now."}
      </p>

      <div className="mt-3 space-y-3">
        {failed ? (
          <Notice tone="warning" title="Could not read the network" testId="activity-failed">
            {data === null ? "Press Refresh to try again." : "The list below is from the last time it answered."}
          </Notice>
        ) : null}
        {data === null ? (
          failed ? null : (
            <ActivitySkeleton rows={4} />
          )
        ) : data.items.length === 0 ? (
          <p className="text-small text-muted" data-testid="activity-empty">
            {simulated ? "No activity yet. What you do in the demo shows up here." : "No activity in the last days."}
          </p>
        ) : (
          <ActivityTable items={data.items} now={data.now} />
        )}
      </div>
      <Link href="/usage" className={`mt-1 ${TEXT_LINK}`} data-testid="usage-link">
        See all usage figures
      </Link>
    </section>
  );
}
