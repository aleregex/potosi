"use client";

import { useCopy } from "@/app/copy";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { earnedSinceArrival, formatYearlyRate, gainedInAll, growthOver, type Activity } from "@/lib/potosi";
import { CENT, useFigures } from "./figures";
import type { Visit } from "./use-statement";

/**
 * What the bonds of the account earn. "Today" counts from 00:00 UTC, but never
 * more than they earned since they arrived: somebody who came in at noon did
 * not earn the morning. `since` is null when the arrival is not known.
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
  const today = since !== null && since >= 0n && since < statement.earnedToday ? since : statement.earnedToday;
  return {
    /** False while it is not known when the bonds arrived. */
    known: read.data !== null || read.failed,
    read: read.data,
    since,
    today,
    perDay: growthOver(statement.value, price.accrual, 1),
  };
}

/** "+$0,09 hoy · 2,92% anual", or what a day brings while today's is not a cent yet. */
export function useEarningText(): (visit: Visit, earning: ReturnType<typeof useEarning>) => string {
  const { copy, locale } = useCopy();
  const { money } = useFigures();
  const t = copy.account;
  return ({ price }, { known, today, perDay }) => {
    const rate = formatYearlyRate(price.accrual.ratePerDay, locale);
    if (known && today >= CENT) return fill(t.today, { amount: money(today), rate });
    return perDay >= CENT ? fill(t.perDay, { amount: money(perDay), rate }) : fill(t.rate, { rate });
  };
}
