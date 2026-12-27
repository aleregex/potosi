// @vitest-environment node
import { nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { activityText, summarize, type Activity } from "../activity";
import { SCALE } from "../units";
import { decodeEvent, ledgerChunks, LEDGERS_PER_REQUEST, OLDEST_MARGIN } from "./events";
import { SorobanClient } from "./client";
import recording from "./events.fixture.json";
import { SorobanNetwork } from "./network";
import { SessionStore, memoryStore } from "./store";

const scv = (value: string) => xdr.ScVal.fromXdr(value, "base64");
const events = recording.events.map((event) => ({ ...event, topic: event.topic.map(scv), value: scv(event.value) }));
const decoded = events.map((event) => decodeEvent(event)!);
const of = (kind: Activity["kind"]) => decoded.find((item) => item.kind === kind)!;

describe("the vault's events, as testnet returned them", () => {
  it("reads every recorded event", () => {
    expect(decoded.map((item) => item.kind).sort()).toEqual(
      [
        "agent_repay",
        "agent_revoked",
        "agent_set",
        "agent_topup",
        "deposit",
        "exit_only",
        "loss_booked",
        "mint",
        "pay",
        "position_frozen",
        "position_released",
        "position_unfrozen",
        "redeem",
        "repay",
        "sell",
        "withdraw",
      ].sort(),
    );
  });

  it("keeps the account, the amounts, the time and the transaction", () => {
    expect(of("deposit")).toEqual({
      id: "0027575811754250240-0000000001",
      kind: "deposit",
      account: "GCIZPJR63O2WD3CJC5QQTHDFD4ZQY4KVBV3DK5MOBXTCOJN6ILJQUKYU",
      amount: 564n * SCALE,
      other: null,
      on: null,
      time: Date.parse("2026-12-24T15:28:49Z") / 1000,
      hash: "5a15aecfa9f37715e0c2e9faf6b711f409822717b7074615402ad8cb332b3879",
      explorerUrl: "https://stellar.expert/explorer/testnet/tx/5a15aecfa9f37715e0c2e9faf6b711f409822717b7074615402ad8cb332b3879",
    });
  });

  it("says in plain words what happened", () => {
    expect(activityText(of("deposit"))).toBe("Locked 564.00 bonds");
    expect(activityText(of("mint"))).toBe("Got 500.00 dollars");
    expect(activityText(of("pay"))).toBe("Paid 100.00 dollars from the vault");
    expect(activityText(of("sell"))).toBe("Sold 50.00 bonds for 54.14 dollars");
    expect(activityText(of("redeem"))).toBe("Swapped 20.00 dollars for 18.41 bonds");
    expect(activityText(of("exit_only"))).toBe("Exit-only mode switched on");
    expect(activityText(of("agent_set"))).toBe("Named a helper");
  });

  it("counts the figures of a window from them", () => {
    expect(summarize(decoded)).toEqual({
      accounts: 2,
      // Taken, paid straight out and paid for the bonds sold.
      issued: 500n * SCALE + 100n * SCALE + 541445538n,
      paidBack: 5341445538n + 100n * SCALE,
      sales: 1,
      bondsSold: 50n * SCALE,
      swaps: 1,
      dollarsSwapped: 20n * SCALE,
      closes: 0,
    });
  });

  it("reads the bond's own event for new bonds as test bonds received", () => {
    const given = decodeEvent({ ...events[0], topic: [nativeToScVal("mint", { type: "symbol" }), events[0].topic[1]], value: nativeToScVal({ amount: 1_000n * SCALE }) })!;
    expect(given).toMatchObject({ kind: "faucet", amount: 1_000n * SCALE, hash: events[0].txHash });
    expect(activityText(given)).toBe("Received 1,000.00 test bonds");
  });

  it("counts a close and a swap from another account, which were not recorded", () => {
    const made = (name: string, data: Record<string, bigint>) =>
      decodeEvent({
        ...events[0],
        topic: [nativeToScVal(name, { type: "symbol" }), events[0].topic[1]],
        value: nativeToScVal(data),
      })!;
    const close = made("position_closed", { debt: 30n * SCALE, seized: 29n * SCALE, price: SCALE });
    const swap = made("redeemed_from", { amount: 10n * SCALE, bonds: 9n * SCALE });
    expect(activityText(close)).toBe("Account closed: 30.00 dollars paid off for 29.00 bonds");
    expect(summarize([close, swap])).toMatchObject({ closes: 1, swaps: 1, dollarsSwapped: 10n * SCALE });
  });

  it("leaves out an event it does not know or cannot read", () => {
    const [first] = events;
    expect(decodeEvent({ ...first, topic: [nativeToScVal("approve", { type: "symbol" })] })).toBeNull();
    expect(decodeEvent({ ...first, value: nativeToScVal({ other: 1n }) })).toBeNull();
    expect(decodeEvent({ ...first, topic: [first.topic[0]] })).toBeNull();
  });
});

describe("reading the history", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("cuts it into pieces the RPC accepts, newest first, away from its oldest edge", () => {
    const chunks = ledgerChunks(1_000, 26_000);
    expect(chunks[0]).toEqual([26_001 - LEDGERS_PER_REQUEST, 26_001]);
    expect(chunks.at(-1)![0]).toBe(1_000 + OLDEST_MARGIN);
    expect(chunks.every(([start, end]) => end - start <= LEDGERS_PER_REQUEST && start < end)).toBe(true);
    chunks.slice(1).forEach(([, end], index) => expect(end).toBe(chunks[index][0]));
  });

  it("says the history begins where the search did, not at the RPC's oldest ledger", async () => {
    const network = new SorobanNetwork({ rpcUrl: "https://rpc.test" });
    vi.spyOn(network, "eventRange").mockResolvedValue({ oldest: 1_000, latest: 6_000 });
    vi.spyOn(network, "contractEvents").mockResolvedValue({ events: [], oldestTime: 10_000, latestTime: 35_000 });
    const client = new SorobanClient(network, new SessionStore(memoryStore(), recording.vault), "");

    const feed = await client.recentActivity(8);

    expect(feed).toMatchObject({ items: [], now: 35_000, windowStart: 10_000 + OLDEST_MARGIN * 5 });
  });

  it("follows the cursor until it has reached the end of the piece", async () => {
    const cursor = (ledger: number) => `${(BigInt(ledger) << 32n).toString().padStart(19, "0")}-4294967295`;
    const raw = (ledger: number, index: number) => ({ ...recording.events[index], ledger, contractId: recording.vault, type: "contract" });
    const asked: Array<{ startLedger?: number; pagination: { cursor?: string } }> = [];
    const pages = [
      { events: [raw(100, 0)], cursor: cursor(150) },
      { events: [raw(160, 1), raw(205, 2)], cursor: cursor(210) },
    ];
    vi.stubGlobal("fetch", async (_url: unknown, init: { body: string }) => {
      const request = JSON.parse(init.body);
      asked.push(request.params);
      const result = { ...pages[asked.length - 1], latestLedger: 300, latestLedgerCloseTime: "2000", oldestLedger: 1, oldestLedgerCloseTime: "1000" };
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: request.id, result }), { headers: { "content-type": "application/json" } });
    });

    const reply = await new SorobanNetwork({ rpcUrl: "https://rpc.test", pollMs: 1 }).contractEvents(recording.vault, 90, 200);

    // The event past the end of the piece belongs to the next one.
    expect(reply.events.map((event) => event.ledger)).toEqual([100, 160]);
    expect(reply).toMatchObject({ oldestTime: 1000, latestTime: 2000 });
    expect(asked).toHaveLength(2);
    expect(asked[0].startLedger).toBe(90);
    expect(asked[1].startLedger).toBeUndefined();
    expect(asked[1].pagination.cursor).toBe(cursor(150));
  });
});
