"use client";

import { useFollowing } from "@/app/ui/use-reading";
import { earnedSinceArrival, gainedInAll, type Activity } from "@/lib/potosi";
import type { Visit } from "./use-statement";

/**
 * What the bonds of the account earned, and what it is told from. `since` is
 * null when it is not known when they arrived.
 */
export function useEarning({ statement, price }: Visit) {
  const read = useFollowing(async (client, address) => {
    if (address === null) return null;
    const [{ items }, history] = await Promise.all([client.activityOf(address), client.officialValues()]);
    return { items, history };
  });
  const since =
    read.data === null
      ? null
      : (earnedSinceArrival(read.data.items as readonly Activity[], statement.bonds, read.data.history, price.accrual) ??
        // After a sale the lots are not told apart: the same rule over everything there was.
        gainedInAll(read.data.items as readonly Activity[], statement.bonds, read.data.history, price.accrual));
  return {
    /** False while it is not known when the bonds arrived. */
    known: read.data !== null || read.failed,
    read: read.data,
    since,
  };
}
