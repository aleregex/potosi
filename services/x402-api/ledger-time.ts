/** Current estimate of the seconds between ledgers, from Horizon. 5 when it does not answer. */
export async function ledgerSeconds(horizonUrl: string): Promise<number> {
  try {
    const response = await fetch(`${horizonUrl}/ledgers?order=desc&limit=20`, {
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await response.json()) as { _embedded: { records: { closed_at: string }[] } };
    return averageSeconds(body._embedded.records.map((record) => Date.parse(record.closed_at)));
  } catch {
    return 5;
  }
}

/**
 * The average gap between close times given newest first, not rounded: rounding
 * it up would shorten the longest authorization a client may sign.
 */
export function averageSeconds(newestFirst: number[]): number {
  if (newestFirst.length < 2) return 5;
  const seconds = (newestFirst[0] - newestFirst[newestFirst.length - 1]) / 1_000 / (newestFirst.length - 1);
  return seconds > 0 ? seconds : 5;
}
