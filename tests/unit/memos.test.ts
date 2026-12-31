// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Activity } from "../../lib/potosi/activity";
import { MEMO_MAX, memoIn, memosText, parseMemos, saveMemo } from "../../lib/potosi/memos";
import { keepMemo, type Pending } from "../../lib/potosi/pending";
import { memoryStore, type KeyValueStore } from "../../lib/potosi/storage";
import { SCALE } from "../../lib/potosi/units";

const ME = "visitor-1";
const OTHER = "visitor-2";
const KEY = "potosi.memos";

const read = (store: KeyValueStore, account: string, hash: string) => memoIn(parseMemos(memosText(store)), account, hash);

describe("what an account writes about dollars it sent", () => {
  it("is kept by the hash of its operation, and read back as it was written", () => {
    const store = memoryStore();
    saveMemo(store, ME, "abc", "Rent for March");
    saveMemo(store, ME, "def", "Lunch");
    expect([read(store, ME, "abc"), read(store, ME, "def"), read(store, ME, "other")]).toEqual(["Rent for March", "Lunch", null]);
    expect(JSON.parse(store.getItem(KEY)!)).toEqual({ [`${ME}:abc`]: "Rent for March", [`${ME}:def`]: "Lunch" });
  });

  it("loses the spaces around it", () => {
    const store = memoryStore();
    saveMemo(store, ME, "abc", "   two  words \n");
    expect(read(store, ME, "abc")).toBe("two  words");
  });

  it("is as long as a text memo of Stellar at most: 28 characters, counted after the spaces are gone", () => {
    expect(MEMO_MAX).toBe(28);
    const store = memoryStore();
    saveMemo(store, ME, "abc", `  ${"x".repeat(27)}yz`);
    expect(read(store, ME, "abc")).toBe(`${"x".repeat(27)}y`);
    saveMemo(store, ME, "def", "y".repeat(28));
    expect(read(store, ME, "def")).toBe("y".repeat(28));
  });

  it("writes nothing for nothing, and an empty one forgets what an earlier operation of that name had", () => {
    const store = memoryStore();
    saveMemo(store, ME, "abc", "");
    saveMemo(store, ME, "abc", "   ");
    expect(store.getItem(KEY)).toBeNull();
    saveMemo(store, ME, "abc", "first");
    saveMemo(store, ME, "def", "kept");
    saveMemo(store, ME, "abc", "  ");
    expect([read(store, ME, "abc"), read(store, ME, "def")]).toEqual([null, "kept"]);
    expect(JSON.parse(store.getItem(KEY)!)).toEqual({ [`${ME}:def`]: "kept" });
  });

  it.each(["{", "null", "[]", '"text"', "7", ""])("reads a store that holds %j as an empty one, and writes over it", (corrupt) => {
    const store = memoryStore();
    if (corrupt !== "") store.setItem(KEY, corrupt);
    expect(parseMemos(memosText(store))).toEqual({});
    expect(read(store, ME, "abc")).toBeNull();
    saveMemo(store, ME, "abc", "after");
    expect(read(store, ME, "abc")).toBe("after");
  });

  it("takes only text for a memo, whatever else is stored under its name", () => {
    const store = memoryStore();
    store.setItem(KEY, JSON.stringify({ [`${ME}:number`]: 5, [`${ME}:empty`]: "", [`${ME}:list`]: ["a"], [`${ME}:good`]: "yes" }));
    expect(["number", "empty", "list", "good", "toString", "constructor"].map((hash) => read(store, ME, hash))).toEqual([null, null, null, "yes", null, null]);
  });

  it("keeps two accounts of one browser apart", () => {
    const store = memoryStore();
    saveMemo(store, ME, "abc", "mine");
    expect(read(store, OTHER, "abc")).toBeNull();
    saveMemo(store, OTHER, "abc", "theirs");
    expect([read(store, ME, "abc"), read(store, OTHER, "abc")]).toEqual(["mine", "theirs"]);
    saveMemo(store, OTHER, "abc", "");
    expect([read(store, ME, "abc"), read(store, OTHER, "abc")]).toEqual(["mine", null]);
  });

  it("costs the memo and not the operation when the browser refuses to store", () => {
    const refusing: KeyValueStore = {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {},
    };
    expect(() => saveMemo(refusing, ME, "abc", "lost")).not.toThrow();
  });
});

describe("the memo of dollars that were sent before a reload", () => {
  const NOW = 1_800_000_000;
  const sent = (over: Partial<Activity> = {}): Activity => ({ id: "1", kind: "send", account: ME, amount: 5n * SCALE, other: null, party: OTHER, time: NOW, hash: "abc", explorerUrl: null, ...over }) as Activity;
  const pending = (over: Partial<Pending> = {}): Pending => ({ account: ME, kind: "send", amount: 5n * SCALE, before: 9n * SCALE, sentAt: Date.now(), to: OTHER, memo: "Rent", ...over });
  const listing = (items: Activity[]) => ({ activityOf: async () => ({ items, now: NOW, windowStart: null }) }) as unknown as Parameters<typeof keepMemo>[1];

  it("is kept with the operation once the network lists it", async () => {
    const store = memoryStore();
    await keepMemo(store, listing([sent()]), pending());
    expect(read(store, ME, "abc")).toBe("Rent");
  });

  it("is not given to another operation: another amount, another address, or one from before", async () => {
    const store = memoryStore();
    await keepMemo(store, listing([sent({ amount: 6n * SCALE }), sent({ party: "somebody-else", hash: "def" }), sent({ time: NOW - 3_600, hash: "old" }), sent({ kind: "receive", hash: "in" })]), pending());
    expect(store.getItem(KEY)).toBeNull();
  });

  it("is nothing where nothing was written, or for another kind of operation", async () => {
    const store = memoryStore();
    await keepMemo(store, listing([sent()]), pending({ memo: "" }));
    await keepMemo(store, listing([sent()]), pending({ memo: undefined }));
    await keepMemo(store, listing([sent()]), pending({ kind: "repay" }));
    expect(store.getItem(KEY)).toBeNull();
  });
});
