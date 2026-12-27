/**
 * How many settlements the facilitator sends, and so pays a fee for, in a day
 * (UTC): per payer and in all. A transaction that fails is charged too, so it
 * counts like any other. Kept in memory: a restart clears it.
 */
const DAY_MS = 86_400_000;

export const DEFAULT_DAILY_PER_PAYER = 50;
export const DEFAULT_DAILY_TOTAL = 500;

export class SendBudget {
  private readonly perPayerLimit: number;
  private readonly totalLimit: number;
  private readonly now: () => number;
  private day = 0;
  private readonly perPayer = new Map<string, number>();
  private total = 0;

  constructor(perPayer = DEFAULT_DAILY_PER_PAYER, total = DEFAULT_DAILY_TOTAL, now: () => number = Date.now) {
    this.perPayerLimit = perPayer;
    this.totalLimit = total;
    this.now = now;
  }

  /** Counts one send of this payer's, or says which limit is reached and counts nothing. */
  take(payer: string): "payer" | "total" | null {
    const day = Math.floor(this.now() / DAY_MS);
    if (day !== this.day) {
      this.day = day;
      this.total = 0;
      this.perPayer.clear();
    }
    const used = this.perPayer.get(payer) ?? 0;
    if (used >= this.perPayerLimit) return "payer";
    if (this.total >= this.totalLimit) return "total";
    this.perPayer.set(payer, used + 1);
    this.total += 1;
    return null;
  }
}
