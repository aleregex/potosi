// @vitest-environment node
/** Finding 6 of the outside review by dexalien (issue 1). The first describe is the reviewer's test; the rest was added here. */
import { nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MockClient } from "../../lib/potosi/mock/client";
import { MockWorld } from "../../lib/potosi/mock/world";
import { growthIn } from "../../lib/potosi/growth";
import { DAY } from "../../lib/potosi/params";
import { SCALE } from "../../lib/potosi/units";
import { worthOf } from "../../lib/potosi/statement";
import { SorobanClient } from "../../lib/potosi/soroban/client";
import { TESTNET_DEPLOYMENT } from "../../lib/potosi/soroban/deployment";
import { SorobanNetwork } from "../../lib/potosi/soroban/network";
import { SessionStore, memoryStore } from "../../lib/potosi/soroban/store";
const ME = "visitor-1"; const u = (n: number) => BigInt(n) * SCALE;
describe("outside review: growth", () => {
  it.each(["none", "redeem", "exit"] as const)("draws the account's bonds after %s", async (kind) => {
    const world = new MockWorld();
    world.faucet(ME, u(1_000)); world.advance(2 * DAY);
    world.execute(ME, { kind: "sell", user: ME, bondAmount: u(500) });
    if (kind === "redeem") world.execute(ME, { kind, caller: ME, ptsiAmount: u(100) } as never);
    if (kind === "exit") world.execute(ME, { kind, caller: ME, ptsiAmount: u(100), target: null });
    world.advance(DAY);
    const c = new MockClient(world, ME);
    const [{ items }, history, price, { bond }, { collateral }] = await Promise.all([c.activityOf(ME), c.officialValues(), c.price(), c.balances(ME), c.position(ME)]);
    const bonds = bond + collateral; const of = { operations: items, bonds, value: worthOf(bonds, price) };
    expect(growthIn("all", of, history, price.accrual).of).toBe("yours");
  });
});

/** The chart of `who`, from what a client lists for them. */
async function chartOf(client: Pick<MockClient, "activityOf">, world: MockWorld, who: string, bonds: bigint) {
  const c = new MockClient(world, who);
  const [{ items }, history, price] = await Promise.all([client.activityOf(who), c.officialValues(), c.price()]);
  const value = worthOf(bonds, price);
  return { ...growthIn("all", { operations: items, bonds, value }, history, price.accrual), value };
}
const simulated = (world: MockWorld, who: string) => chartOf(new MockClient(world, who), world, who, world.balances(who).bond + world.position(who).collateral);

/** Nobody has a reserve. The owner has a loan near its limit, in dollars that the friend holds. */
function loan(): MockWorld {
  const world = new MockWorld({ seed: false });
  world.setReporterHalted(true);
  world.faucet("owner", u(2_000));
  world.execute("owner", { kind: "deposit", user: "owner", amount: u(1_000) });
  world.execute("owner", { kind: "pay", user: "owner", to: "friend", amount: u(970) });
  return world;
}

describe("the bonds that each kind of operation moves", () => {
  it.each(["redeem_from", "exit"] as const)("are followed on both sides of a swap against a loan, by %s", async (kind) => {
    const world = loan();
    world.execute("friend", { kind, caller: "friend", ptsiAmount: u(100), target: "owner" });
    world.advance(DAY);
    for (const who of ["owner", "friend"]) {
      const chart = await simulated(world, who);
      expect([who, chart.of]).toEqual([who, "yours"]);
      expect(chart.readings.at(-1)!.value).toBe(chart.value);
      // A day of growth, and none of the bonds that moved.
      expect(chart.gained).toBeGreaterThan(0n);
      expect(chart.gained).toBeLessThan(u(1));
    }
  });

  it("are followed when an account swaps against its own loan", async () => {
    const world = loan();
    world.faucet("friend", u(1_000));
    world.execute("friend", { kind: "deposit", user: "friend", amount: u(1_000) });
    world.execute("friend", { kind: "mint", user: "friend", amount: u(970) });
    world.execute("friend", { kind: "redeem_from", caller: "friend", ptsiAmount: u(100), target: "friend" });
    world.advance(DAY);
    expect((await simulated(world, "friend")).of).toBe("yours");
  });

  it("are followed for the owner of a loan that is closed and for whoever closes it", async () => {
    const world = loan();
    // Four reports, a day apart, bring the value 4% down: the loan is over the close line.
    for (let step = 0; step < 4; step += 1) {
      world.advance(DAY);
      world.reportNav(world.price().nav - world.price().nav / 100n, world.now());
    }
    expect(world.close("friend", "owner").result).toBe("reported");
    world.advance(DAY);
    expect(world.close("friend", "owner").result).toBe("closed");
    world.advance(DAY);
    for (const who of ["owner", "friend"]) expect([who, (await simulated(world, who)).of]).toEqual([who, "yours"]);
    // Also after the page is loaded again.
    expect((await simulated(MockWorld.restore(world.save())!, "friend")).of).toBe("yours");
  });

  it("are followed when a frozen account pays for bonds the issuer took back", async () => {
    const world = loan();
    world.issuerFreeze("owner");
    world.issuerClawback(u(10));
    world.execute("friend", { kind: "sync_freeze", user: "owner" });
    world.advance(DAY);
    expect((await simulated(world, "owner")).of).toBe("yours");
  });
});

/** Given the events. Which ones the RPC is asked for is tested below. */
describe("the same, from the events of testnet", () => {
  const ME = "GCIZPJR63O2WD3CJC5QQTHDFD4ZQY4KVBV3DK5MOBXTCOJN6ILJQUKYU";
  const OTHER = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
  const of = (who: string) => nativeToScVal(who, { type: "address" });
  type Told = [name: string, who: string[], data: Record<string, bigint>];
  /** How many bonds each event brings to ME or takes from ME. */
  const cases: Array<[string, Told, bigint]> = [
    ["a swap", ["redeemed", [ME], { amount: u(100), bonds: u(90) }], u(90)],
    ["a swap against a loan", ["redeemed_from", [ME, OTHER], { amount: u(100), bonds: u(90), collateral_taken: u(91) }], u(90)],
    ["a swap against the account", ["redeemed_from", [OTHER, ME], { amount: u(100), bonds: u(90), collateral_taken: u(91) }], -u(91)],
    ["a swap against one's own loan", ["redeemed_from", [ME, ME], { amount: u(100), bonds: u(90), collateral_taken: u(91) }], -u(1)],
    ["a loan that is closed", ["position_closed", [ME, OTHER], { debt: u(100), seized: u(98) }], -u(98)],
    ["closing somebody's loan", ["position_closed", [OTHER, ME], { debt: u(100), seized: u(98) }], u(98)],
    ["a debt settled with bonds", ["settled", [ME], { amount: u(100), bonds: u(92) }], -u(92)],
    ["a loss that is booked", ["loss_booked", [ME], { amount: u(7) }], -u(7)],
  ];

  it.each(cases)("follows %s", async (_, [name, who, data], change) => {
    const world = new MockWorld({ seed: false });
    world.advance(3 * DAY);
    const told = (id: string, [event, parties, value]: Told, daysAgo: number) => ({
      id,
      topic: [nativeToScVal(event, { type: "symbol" }), ...parties.map(of)] as xdr.ScVal[],
      value: nativeToScVal(value),
      ledgerClosedAt: new Date((world.now() - daysAgo * DAY) * 1_000).toISOString(),
      txHash: id,
    });
    const network = new SorobanNetwork({ rpcUrl: "https://rpc.test" });
    vi.spyOn(network, "eventRange").mockResolvedValue({ oldest: 1, latest: 500 });
    const events = [told("1", ["mint", [ME], { amount: u(1_000) }], 2), told("2", [name, who, data], 1)] as never;
    vi.spyOn(network, "contractEvents").mockResolvedValue({ events, oldestTime: 1, latestTime: world.now() });
    const client = new SorobanClient(network, new SessionStore(memoryStore(), "vault"), ME);
    expect((await chartOf(client as never, world, ME, u(1_000) + change)).of).toBe("yours");
  });
});

/**
 * An RPC that answers by the filters it is asked with, as `getEvents` documents them: at most 5 topic
 * filters of at most 4 segments, an event is given when any of them fits, "*" is one topic, and "**",
 * only at the end, any that are left.
 * https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getEvents
 */
describe("the events that testnet is asked for", () => {
  afterEach(() => vi.unstubAllGlobals());
  const ME = "GCIZPJR63O2WD3CJC5QQTHDFD4ZQY4KVBV3DK5MOBXTCOJN6ILJQUKYU";
  const OTHER = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
  const LATEST = 5_000;
  interface Raw { id: string; ledger: number; topic: string[] }
  interface Asked { filters: { contractIds: string[]; topics: string[][] }[]; startLedger?: number; endLedger?: number; pagination: { cursor?: string; limit: number } }

  const fits = (topic: string[], filter: string[]) => {
    const open = filter.at(-1) === "**";
    const parts = open ? filter.slice(0, -1) : filter;
    return (open ? topic.length >= parts.length : topic.length === parts.length) && parts.every((part, at) => part === "*" || part === topic[at]);
  };

  /** `page` events in each answer. */
  function rpcWith(told: [name: string, who: string[], data: Record<string, bigint>][], now: number, page: number) {
    const events = told.map(([name, who, data], index) => {
      const ledger = 1_000 + index * 10;
      return {
        id: `${(BigInt(ledger) << 32n).toString().padStart(19, "0")}-0000000001`,
        type: "contract",
        ledger,
        contractId: TESTNET_DEPLOYMENT.vault,
        topic: [nativeToScVal(name, { type: "symbol" }), ...who.map((one) => nativeToScVal(one, { type: "address" }))].map((topic) => topic.toXdr("base64")),
        value: nativeToScVal(data).toXdr("base64"),
        ledgerClosedAt: new Date((now - (told.length - index) * DAY) * 1_000).toISOString(),
        txHash: `hash-${index}`,
        inSuccessfulContractCall: true,
      };
    });
    const asked: Asked[] = [];
    vi.stubGlobal("fetch", async (_: unknown, init: { body: string }) => {
      const { id, method, params } = JSON.parse(init.body) as { id: number; method: string; params: Asked };
      const answer = (result: object) => new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), { headers: { "content-type": "application/json" } });
      if (method === "getHealth") return answer({ status: "healthy", latestLedger: LATEST, oldestLedger: 1, ledgerRetentionWindow: LATEST });
      expect(method).toBe("getEvents");
      asked.push(params);
      expect(params.filters.length).toBeLessThanOrEqual(5);
      for (const { contractIds, topics } of params.filters) {
        expect(contractIds.length).toBeLessThanOrEqual(5);
        expect(topics.length).toBeLessThanOrEqual(5);
        for (const topic of topics) {
          expect(topic.slice(0, -1)).not.toContain("**");
          expect(topic.filter((part) => part !== "**").length).toBeLessThanOrEqual(4);
        }
      }
      const { cursor } = params.pagination;
      const wanted = events.filter((event: Raw) => (cursor === undefined ? event.ledger >= params.startLedger! : event.id > cursor) && params.filters.some(({ topics }) => topics.some((filter) => fits(event.topic, filter))));
      const some = wanted.slice(0, page);
      // Past the last one the cursor is that of the end of the search.
      const end = wanted.length > page ? some.at(-1)!.id : `${(((BigInt(LATEST) + 1n) << 32n) - 1n).toString().padStart(19, "0")}-4294967295`;
      return answer({ events: some, cursor: end, latestLedger: LATEST, latestLedgerCloseTime: String(now), oldestLedger: 1, oldestLedgerCloseTime: String(now - 7 * DAY) });
    });
    return asked;
  }

  it.each([1_000, 1])("include a swap against the account and a loan of somebody else that it closed, %s to a page", async (page) => {
    const world = new MockWorld({ seed: false });
    world.advance(6 * DAY);
    const asked = rpcWith(
      [
        ["mint", [ME], { amount: u(1_000) }],
        ["redeemed_from", [OTHER, ME], { amount: u(100), bonds: u(90), collateral_taken: u(91) }],
        // Neither is of this account.
        ["redeemed", [OTHER], { amount: u(100), bonds: u(90) }],
        ["position_closed", [OTHER, ME], { debt: u(100), seized: u(98) }],
        // Dollars that somebody sent to it from the vault: it is named, and no bond moved.
        ["paid", [OTHER, ME], { amount: u(5) }],
        // It is both parties, and comes once.
        ["redeemed_from", [ME, ME], { amount: u(10), bonds: u(9), collateral_taken: u(10) }],
      ],
      world.now(),
      page,
    );
    const client = new SorobanClient(new SorobanNetwork({ rpcUrl: "https://rpc.test", pollMs: 1 }), new SessionStore(memoryStore(), "vault"), ME);
    const { items } = await client.activityOf(ME);
    expect(items.map(({ kind, moved }) => [kind, moved])).toEqual([
      ["redeem_from", -u(1)],
      ["close", u(98)],
      ["redeem_from", -u(91)],
      ["faucet", u(1_000)],
    ]);
    expect((await chartOf(client as never, world, ME, u(1_000 - 91 + 98 - 1))).of).toBe("yours");
    if (page === 1) expect(asked.filter(({ pagination }) => pagination.cursor !== undefined).length).toBeGreaterThanOrEqual(4);
  });

  it("include the closing of the account's own loan by somebody else", async () => {
    const world = new MockWorld({ seed: false });
    world.advance(6 * DAY);
    rpcWith([["mint", [ME], { amount: u(1_000) }], ["position_closed", [ME, OTHER], { debt: u(100), seized: u(98) }]], world.now(), 1_000);
    const client = new SorobanClient(new SorobanNetwork({ rpcUrl: "https://rpc.test", pollMs: 1 }), new SessionStore(memoryStore(), "vault"), ME);
    expect((await client.activityOf(ME)).items.map(({ kind, moved }) => [kind, moved])).toEqual([["close", -u(98)], ["faucet", u(1_000)]]);
  });
});
