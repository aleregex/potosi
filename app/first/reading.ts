/** How old a reading of the network may be when a visitor is shown it, on /proof and /accounts. */

export const OLDEST_SHOWN_SECONDS = 600;

/** How long a reading is kept, so that visitors share it. A failure is tried again sooner. */
export const readingLife = (recorded: string | null) => ({ stale: 30, revalidate: recorded === "unread" ? 30 : 120, expire: OLDEST_SHOWN_SECONDS });

/**
 * The kept reading, unless it was read from the network longer ago than a visitor may be shown: then the
 * network is read again, whatever the cache that kept it thinks. A recorded one is old by nature and says so.
 */
export async function notTooOld<T extends { recorded: string | null; time: number }>(kept: T, read: () => Promise<T>): Promise<T> {
  return kept.recorded === null && Date.now() / 1000 - kept.time > OLDEST_SHOWN_SECONDS ? read() : kept;
}
