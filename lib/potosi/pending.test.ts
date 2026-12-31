import { describe, expect, it } from "vitest";
import { MockClient } from "./mock/client";
import { MockWorld } from "./mock/world";
import { clearPending, landed, readPending, receiptOf, savePending, type Pending, type PendingKind } from "./pending";
import { memoryStore } from "./storage";
import { SCALE } from "./units";

const ME = "visitor";
const units = (whole: number) => BigInt(whole) * SCALE;
const sent = (kind: Pending["kind"], amount: bigint, before: bigint): Pending => ({ account: ME, kind, amount, before, sentAt: 1_000 });

describe("an operation without an answer", () => {
  it("is kept for its own account until it is cleared", () => {
    const storage = memoryStore();
    expect(readPending(storage, ME)).toBeNull();
    savePending(storage, sent("deposit", units(400), 0n));
    expect(readPending(storage, ME)).toEqual(sent("deposit", units(400), 0n));
    expect(readPending(storage, "somebody else")).toBeNull();
    clearPending(storage);
    expect(readPending(storage, ME)).toBeNull();
  });

  it("is ignored when what is stored is not one", () => {
    const storage = memoryStore();
    for (const text of ["", "null", "7", "{", `{"account":"${ME}","kind":"deposit"}`, `{"account":"${ME}","kind":"pay","amount":{"$":"big","v":"1"},"before":{"$":"big","v":"1"},"sentAt":1}`]) {
      storage.setItem("potosi.pending", text);
      expect(readPending(storage, ME), text).toBeNull();
    }
  });

  it("does not stop the operation when the storage is full", () => {
    const full = { ...memoryStore(), setItem: () => { throw new Error("QuotaExceededError"); } };
    expect(() => savePending(full, sent("mint", 1n, 0n))).not.toThrow();
  });

  it("is found by the exact change it makes, and then its receipt", async () => {
    const world = new MockWorld();
    world.faucet(ME, units(1_000));
    const client = new MockClient(world, ME);
    const steps: Array<[Exclude<PendingKind, "buy" | "sell" | "exit">, bigint, bigint]> = [
      ["deposit", units(1_000), 0n],
      ["mint", units(300), 0n],
      ["repay", units(100), units(300)],
      ["withdraw", units(200), units(1_000)],
    ];
    for (const [kind, amount, before] of steps) {
      const pending = sent(kind, amount, before);
      expect(await landed(client, pending), `${kind} before`).toBe(false);
      expect(await receiptOf(client, pending)).toBe("/account");
      const { hash } = world.execute(ME, { kind, user: ME, amount });
      expect(await landed(client, pending), `${kind} after`).toBe(true);
      expect(await receiptOf(client, pending)).toBe(`/receipt/${hash}`);
    }
    expect(await landed(client, sent("deposit", units(799), 0n))).toBe(false);
  });

  it("finds a sale by all the bonds there were, wherever they are", async () => {
    const world = new MockWorld();
    world.faucet(ME, units(1_000));
    world.execute(ME, { kind: "deposit", user: ME, amount: units(400) });
    const client = new MockClient(world, ME);
    const pending = sent("sell", units(100), units(1_000));
    // Bonds that only moved to the wallet are not sold.
    world.execute(ME, { kind: "withdraw", user: ME, amount: units(100) });
    expect(await landed(client, pending)).toBe(false);
    const { hash } = world.execute(ME, { kind: "sell", user: ME, bondAmount: units(100) });
    expect(await landed(client, pending)).toBe(true);
    expect(await receiptOf(client, pending)).toBe(`/receipt/${hash}`);
  });

  it("finds an exit by the dollars that left the wallet, and its receipt among the swaps", async () => {
    const world = new MockWorld();
    world.faucet(ME, units(1_000));
    world.execute(ME, { kind: "deposit", user: ME, amount: units(1_000) });
    world.execute(ME, { kind: "mint", user: ME, amount: units(300) });
    const client = new MockClient(world, ME);
    const pending = sent("exit", units(100), units(300));
    const storage = memoryStore();
    savePending(storage, pending);
    expect(readPending(storage, ME)).toEqual(pending);
    expect(await landed(client, pending)).toBe(false);
    const { hash } = await client.exit(ME, units(100));
    expect(await landed(client, pending)).toBe(true);
    expect(await receiptOf(client, pending)).toBe(`/receipt/${hash}`);
  });

  it("is found by the USDC that left the wallet, when it is a purchase", async () => {
    const world = new MockWorld();
    const client = new MockClient(world, ME);
    await client.takeTestUsdc(ME, units(1_000));
    const pending = sent("buy", units(400), units(1_000));
    savePending(memoryStore(), pending);
    expect(await landed(client, pending)).toBe(false);
    const { hash } = await client.buyBonds(ME, units(400), 0n);
    expect(await landed(client, pending)).toBe(true);
    expect(await receiptOf(client, pending)).toBe(`/receipt/${hash}`);
    expect(await landed(client, sent("buy", units(399), units(1_000)))).toBe(false);
  });

  describe("when dollars were sent", () => {
    async function holding() {
      const world = new MockWorld();
      for (const who of [ME, "friend"]) {
        world.faucet(who, units(1_000));
        world.execute(who, { kind: "deposit", user: who, amount: units(1_000) });
        world.execute(who, { kind: "mint", user: who, amount: units(300) });
      }
      const pending: Pending = { ...sent("send", units(25), units(300)), to: "shop", sentAt: Date.now() };
      return { world, client: new MockClient(world, ME), pending };
    }

    it("is found by what left the wallet, and its receipt by who received it", async () => {
      const { client, pending } = await holding();
      const storage = memoryStore();
      savePending(storage, pending);
      expect(readPending(storage, ME)).toEqual(pending);
      expect(await landed(client, pending)).toBe(false);
      const { hash } = await client.send(ME, "shop", units(25));
      expect(await landed(client, pending)).toBe(true);
      expect(await receiptOf(client, pending)).toBe(`/receipt/${hash}`);
      expect(await receiptOf(client, { ...pending, to: "another shop" })).toBe("/account");
    });

    it("is found in the list when somebody else sent dollars meanwhile, which hide what left", async () => {
      const { world, client, pending } = await holding();
      world.execute("friend", { kind: "send", user: "friend", to: ME, amount: units(10) });
      expect(await landed(client, pending)).toBe(false);
      await client.send(ME, "shop", units(25));
      expect((await client.balances(ME)).ptsi).toBe(units(285));
      expect(await landed(client, pending)).toBe(true);
      expect(await landed(client, { ...pending, to: "another shop" })).toBe(false);
      expect(await landed(client, { ...pending, amount: units(24) })).toBe(false);
    });

    it("does not take an earlier one like it for this one", async () => {
      const { world, client, pending } = await holding();
      await client.send(ME, "shop", units(25));
      world.advance(3_600);
      world.execute("friend", { kind: "send", user: "friend", to: ME, amount: units(10) });
      expect(await landed(client, { ...pending, before: units(275) })).toBe(false);
    });
  });
});
