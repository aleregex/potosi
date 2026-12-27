/** How much one account, one caller and everybody together may ask for. Kept in memory. */
import type { Limits } from "./config.ts";
import { Refusal } from "./refusal.ts";

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

export class Meter {
  private readonly limits: Limits;
  private readonly now: () => number;
  private readonly recent = new Map<string, number[]>();
  private day = 0;
  private readonly perAccount = new Map<string, number>();
  private total = 0;

  constructor(limits: Limits, now: () => number = Date.now) {
    this.limits = limits;
    this.now = now;
  }

  /** Throws if one of these callers has had its requests of the last minute. */
  check(...keys: string[]): void {
    const now = this.now();
    for (const [key, times] of this.recent) {
      const kept = times.filter((time) => now - time < MINUTE_MS);
      if (kept.length === 0) this.recent.delete(key);
      else this.recent.set(key, kept);
    }
    if (keys.some((key) => (this.recent.get(key)?.length ?? 0) >= this.limits.perMinute)) {
      throw new Refusal(429, "Too many requests in a minute. Wait a moment and try again.");
    }
  }

  /** Counts a request against each of these callers, whatever becomes of it. */
  request(...keys: string[]): void {
    this.check(...keys);
    const now = this.now();
    for (const key of keys) this.recent.set(key, [...(this.recent.get(key) ?? []), now]);
  }

  /**
   * Takes one sponsored call from today's allowance. Call what it returns if
   * nothing ends up being sent.
   */
  reserve(account: string): () => void {
    const day = Math.floor(this.now() / DAY_MS);
    if (day !== this.day) {
      this.day = day;
      this.total = 0;
      this.perAccount.clear();
    }
    const used = this.perAccount.get(account) ?? 0;
    if (used >= this.limits.dailyPerAccount) {
      throw new Refusal(429, "This account has used all the free calls of today. More tomorrow (UTC).");
    }
    if (this.total >= this.limits.dailyTotal) {
      throw new Refusal(429, "The sponsor has paid all it will today. More tomorrow (UTC).");
    }
    this.perAccount.set(account, used + 1);
    this.total += 1;
    return () => {
      if (day !== this.day) return;
      this.perAccount.set(account, (this.perAccount.get(account) ?? 1) - 1);
      this.total -= 1;
    };
  }
}
