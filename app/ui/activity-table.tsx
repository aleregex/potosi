import { activityText, shortAddress, timeAgo, type Activity } from "@/lib/potosi";
import { Skeleton } from "./primitives";

const CELL = "px-3 py-2 align-top sm:px-4";
const HEAD = `${CELL} text-left text-[13px] font-normal text-muted`;

/** The vault's events, newest first. On a phone the account moves under what happened. */
export function ActivityTable({ items, now }: { items: Activity[]; now: number }) {
  return (
    <div className="overflow-hidden rounded-form border border-silver bg-surface">
      <table className="w-full table-fixed text-sm">
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className={HEAD}>
              What happened
            </th>
            <th scope="col" className={`${HEAD} hidden w-36 sm:table-cell`}>
              Account
            </th>
            <th scope="col" className={`${HEAD} w-24 sm:w-28`}>
              When
            </th>
            <th scope="col" className={`${HEAD} w-24 sm:w-32`}>
              Proof
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const account = item.account === null ? "Whole vault" : shortAddress(item.account);
            return (
              <tr key={item.id} data-testid="activity-row" data-hash={item.hash} className="border-b border-line/70 last:border-b-0">
                <td className={CELL}>
                  <span className="numeric font-medium">{activityText(item)}</span>
                  <span className="code mt-0.5 block text-muted sm:hidden">{account}</span>
                </td>
                <td className={`${CELL} code hidden text-muted sm:table-cell`} title={item.account ?? undefined} data-testid="activity-account">
                  {account}
                </td>
                <td className={`${CELL} numeric text-muted`}>{timeAgo(item.time, now)}</td>
                <td className={CELL}>
                  {item.explorerUrl === null ? (
                    <span className="text-muted">Simulated</span>
                  ) : (
                    <a
                      className="code font-semibold text-accent underline decoration-muted decoration-2 underline-offset-4"
                      href={item.explorerUrl}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Transaction ${item.hash} on the explorer`}
                      data-testid="activity-link"
                    >
                      {item.hash.slice(0, 6)}…
                    </a>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function ActivitySkeleton({ rows }: { rows: number }) {
  return (
    <div data-testid="activity-loading">
      <p className="sr-only" role="status">
        Reading the latest activity…
      </p>
      <div className="space-y-2">
        {Array.from({ length: rows }, (_, row) => (
          <Skeleton key={row} className="h-9" />
        ))}
      </div>
    </div>
  );
}
