import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cachedAccounts } from "./accounts";
import { cachedLoan } from "./proof";
import { OLDEST_SHOWN_SECONDS, notTooOld, readingLife } from "./reading";

const { cacheLife } = vi.hoisted(() => ({ cacheLife: vi.fn() }));
vi.mock("next/cache", () => ({ cacheLife }));

const NOW = Date.UTC(2026, 11, 30, 18, 0) / 1000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW * 1000);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("how long a reading is kept", () => {
  it("is two minutes, and never past the oldest that may be shown", () => {
    expect(OLDEST_SHOWN_SECONDS).toBe(600);
    for (const recorded of [null, "none", "simulated"]) expect(readingLife(recorded)).toEqual({ stale: 30, revalidate: 120, expire: 600 });
  });

  it("is half a minute when the network did not answer", () => {
    expect(readingLife("unread")).toEqual({ stale: 30, revalidate: 30, expire: 600 });
  });

  it("is what the loan and the accounts are kept for", async () => {
    vi.stubEnv("NEXT_PUBLIC_POTOSI_MODE", "mock");
    for (const cached of [cachedLoan, cachedAccounts]) {
      cacheLife.mockClear();
      await cached();
      expect(cacheLife).toHaveBeenCalledExactlyOnceWith(readingLife("simulated"));
    }
  });
});

describe("a kept reading", () => {
  const again = { recorded: null, time: NOW };

  it("is shown while it is ten minutes old or less", async () => {
    const read = vi.fn(async () => again);
    const kept = { recorded: null, time: NOW - OLDEST_SHOWN_SECONDS };
    expect(await notTooOld(kept, read)).toBe(kept);
    expect(read).not.toHaveBeenCalled();
  });

  it("is read again when it is older, whatever the cache thinks", async () => {
    expect(await notTooOld({ recorded: null, time: NOW - OLDEST_SHOWN_SECONDS - 1 }, async () => again)).toBe(again);
  });

  it("is left alone when it is a recorded one, which is old and says so", async () => {
    const read = vi.fn();
    const kept = { recorded: "unread", time: NOW - 86_400 };
    expect(await notTooOld(kept, read)).toBe(kept);
    expect(read).not.toHaveBeenCalled();
  });
});
