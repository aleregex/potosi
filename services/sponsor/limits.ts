/** How much one account, one address and everybody together may ask for. Kept in memory. */
import type { Limits } from "./config.ts";
import { Refusal } from "./refusal.ts";

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

/** The names of what is counted by the minute: an origin's sponsored calls, one address's, and anything else. */
export const originKey = (origin: string) => `origin ${origin}`;
export const paidKey = (address: string) => `paid ${address}`;

export class Meter {
  private readonly limits: Limits;
  private readonly now: () => number;
  private readonly recent = new Map<string, number[]>();
  private day = 0;
  private readonly perAccount = new Map<string, number>();
  private readonly perAddress = new Map<string, number>();
  private total = 0;

  constructor(limits: Limits, now: () => number = Date.now) {
    this.limits = limits;
    this.now = now;
  }

  /** How many a minute this key may have, and what to say when it has had them. */
  private minuteOf(key: string): { most: number; full: string } {
    const { perMinute, originPerMinute = perMinute, paidPerMinute = Infinity } = this.limits;
    if (key.startsWith("paid ")) return { most: paidPerMinute, full: "This network address has had its free calls of this minute. Wait a moment and try again." };
    return { most: key.startsWith("origin ") ? originPerMinute : perMinute, full: "Too many requests in a minute. Wait a moment and try again." };
  }

  /** Throws if one of these callers has had its requests of the last minute. */
  check(...keys: string[]): void {
    const now = this.now();
    for (const [key, times] of this.recent) {
      const kept = times.filter((time) => now - time < MINUTE_MS);
      if (kept.length === 0) this.recent.delete(key);
      else this.recent.set(key, kept);
    }
    for (const key of keys) {
      const { most, full } = this.minuteOf(key);
      if ((this.recent.get(key)?.length ?? 0) >= most) throw new Refusal(429, full);
    }
  }

  /** Counts a request against each of these callers, whatever becomes of it. Against all of them, or against none. */
  request(...keys: string[]): void {
    this.check(...keys);
    const now = this.now();
    for (const key of keys) this.recent.set(key, [...(this.recent.get(key) ?? []), now]);
  }

  /**
   * Takes one sponsored call from today's allowance: the account's, the one of the
   * address it came from when that is known, and everybody's. Call what it returns
   * if nothing ends up being sent.
   */
  reserve(account: string, address?: string): () => void {
    const day = Math.floor(this.now() / DAY_MS);
    if (day !== this.day) {
      this.day = day;
      this.total = 0;
      this.perAccount.clear();
      this.perAddress.clear();
    }
    const used = this.perAccount.get(account) ?? 0;
    if (used >= this.limits.dailyPerAccount) {
      throw new Refusal(429, "This account has used all the free calls of today. More tomorrow (UTC).");
    }
    const from = address === undefined ? 0 : (this.perAddress.get(address) ?? 0);
    if (from >= (this.limits.dailyPerAddress ?? Infinity)) {
      throw new Refusal(429, "This network address has used all its free calls of today. More tomorrow (UTC).");
    }
    if (this.total >= this.limits.dailyTotal) {
      throw new Refusal(429, "The sponsor has paid all it will today. More tomorrow (UTC).");
    }
    this.perAccount.set(account, used + 1);
    if (address !== undefined) this.perAddress.set(address, from + 1);
    this.total += 1;
    return () => {
      if (day !== this.day) return;
      this.perAccount.set(account, (this.perAccount.get(account) ?? 1) - 1);
      if (address !== undefined) this.perAddress.set(address, (this.perAddress.get(address) ?? 1) - 1);
      this.total -= 1;
    };
  }
}
