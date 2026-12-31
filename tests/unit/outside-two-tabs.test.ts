// @vitest-environment node
/** Finding 5 of the outside review of 30 December 2026: one account open in two tabs. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SorobanNetwork } from "@/lib/potosi/soroban/network";

/** The part of the Web Locks API that is used, shared by the tabs of one browser as the real one is. */
function browserLocks() {
  const held = new Set<string>();
  const request = vi.fn(async (name: string, options: { ifAvailable: true }, work: (lock: { name: string } | null) => Promise<unknown>) => {
    if (held.has(name)) return work(null);
    held.add(name);
    try {
      return await work({ name });
    } finally {
      held.delete(name);
    }
  });
  return { request, held };
}

/** An operation that ends when it is told to. */
function operation() {
  let end!: () => void;
  const ended = new Promise<void>((resolve) => (end = resolve));
  const work = vi.fn(async () => {
    await ended;
    return "sent";
  });
  return { work, end };
}

const ACCOUNT = "GACCOUNT";
/** Each tab has a network of its own, and so a memory of its own. */
const tab = () => new SorobanNetwork({ rpcUrl: "https://rpc.test" });

afterEach(() => void vi.unstubAllGlobals());

describe("two tabs of one browser", () => {
  let locks: ReturnType<typeof browserLocks>;
  beforeEach(() => {
    locks = browserLocks();
    vi.stubGlobal("navigator", { locks });
  });

  it("send one operation of an account at a time, and the second is told at once", async () => {
    const [one, two] = [tab(), tab()];
    const first = operation();
    const second = vi.fn(async () => "sent too");
    const sending = one.exclusively(ACCOUNT, first.work);
    await expect(two.exclusively(ACCOUNT, second)).rejects.toMatchObject({ errorName: "AlreadySending" });
    expect(second).not.toHaveBeenCalled();
    first.end();
    await expect(sending).resolves.toBe("sent");
    await expect(two.exclusively(ACCOUNT, second)).resolves.toBe("sent too");
  });

  it("do not wait for each other with two accounts", async () => {
    const first = operation();
    const sending = tab().exclusively(ACCOUNT, first.work);
    await expect(tab().exclusively("GOTHER", async () => "sent too")).resolves.toBe("sent too");
    first.end();
    await sending;
  });

  it("let the account go when the operation fails, with its own error", async () => {
    await expect(tab().exclusively(ACCOUNT, () => Promise.reject(new Error("refused")))).rejects.toThrow("refused");
    expect(locks.held.size).toBe(0);
    await expect(tab().exclusively(ACCOUNT, async () => "sent")).resolves.toBe("sent");
  });
});

describe("one tab", () => {
  const twice = async () => {
    const network = tab();
    const first = operation();
    const sending = network.exclusively(ACCOUNT, first.work);
    await expect(network.exclusively(ACCOUNT, async () => "sent too")).rejects.toMatchObject({ errorName: "AlreadySending" });
    first.end();
    await expect(sending).resolves.toBe("sent");
    expect(first.work).toHaveBeenCalledTimes(1);
  };

  it("keeps its own guard where there are no locks", async () => {
    vi.stubGlobal("navigator", {});
    await twice();
    vi.stubGlobal("navigator", undefined);
    await twice();
  });

  it("keeps it where the browser refuses to give one, as in a frame without an origin", async () => {
    vi.stubGlobal("navigator", { locks: { request: async () => Promise.reject(new DOMException("denied", "SecurityError")) } });
    await twice();
  });
});
