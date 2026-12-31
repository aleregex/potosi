// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isArbitrage, issuerLegs, legsOf, measure, orders, paymentLeg, roundTrips, RULES, summary, tradeLegs, USDC_ISSUER,
  type HorizonPayment, type HorizonTrade, type Leg,
} from "../../scripts/lib/round-trips";
import { recordProblems, toSaved, type SavedRecord } from "../../scripts/lib/round-trips-record";
import { readRoundTrips, recheckOperations } from "../../scripts/lib/round-trips-source";

const BOND = { code: "USTRY", issuer: "GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC" };
const ALICE = "GD3EXP7GTMP7UFHPOR4O24EUH7S6VDKT7UAC4GDGPNFOBU3SAOFCPVTH";
const BOB = "GDFFXY37VFU4AH7K7ACJHNAUWHL6CGSQPP7CYBWZCUDXVNJAOQPZIRNE";
const HOUR = 3_600;
const DAY = 24 * HOUR;
const START = Date.parse("2026-06-01T00:00:00Z") / 1000;
const units = (value: number) => BigInt(Math.round(value * 1e7));
const iso = (at: number) => new Date(at * 1000).toISOString().replace(".000Z", "Z");

// ---- As Horizon answers, without the fields that are not used ----

const bondFields = { asset_type: "credit_alphanum12", asset_code: BOND.code, asset_issuer: BOND.issuer };
const usdcFields = { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: USDC_ISSUER };
const source = (fields: typeof bondFields) => ({ source_asset_type: fields.asset_type, source_asset_code: fields.asset_code, source_asset_issuer: fields.asset_issuer });

const trade = (op: string, at: number, bonds: string, usdc: string, more: Partial<HorizonTrade> = {}): HorizonTrade & { paging_token: string } => ({
  id: `${op}-0`, paging_token: `${op}-0`, ledger_close_time: iso(at), trade_type: "orderbook",
  base_account: ALICE, base_amount: bonds, counter_account: BOB, counter_amount: usdc, base_is_seller: false, ...more,
});
const path = (id: string, at: number, more: Partial<HorizonPayment>): HorizonPayment => ({
  id, paging_token: id, type: "path_payment_strict_send", created_at: iso(at), transaction_successful: true, from: ALICE, to: ALICE, ...more,
});
const swap = (id: string, at: number, changes: HorizonPayment["asset_balance_changes"]): HorizonPayment => ({
  id, paging_token: id, type: "invoke_host_function", created_at: iso(at), transaction_successful: true, asset_balance_changes: changes,
});

const leg = (side: Leg["side"], at: number, bonds: number, usdc: number, more: Partial<Leg> = {}): Leg => ({ op: String(at), at: START + at, side, bonds: units(bonds), usdc: units(usdc), resting: false, ...more });

describe("what counts as selling and buying", () => {
  it("is a trade against USDC, for each account in it", () => {
    expect(tradeLegs(trade("7", START, "100.0000000", "108.5000000", { base_is_seller: true }))).toEqual([
      { account: ALICE, leg: { op: "7", at: START, side: "sell", bonds: units(100), usdc: units(108.5), resting: true } },
      { account: BOB, leg: { op: "7", at: START, side: "buy", bonds: units(100), usdc: units(108.5), resting: false } },
    ]);
    // A pool is on the other side: it is no account, and nobody's offer waited.
    expect(tradeLegs(trade("7", START, "1.0000000", "1.0000000", { trade_type: "liquidity_pool", base_account: undefined, base_is_seller: true }))).toMatchObject([{ account: BOB, leg: { side: "buy", resting: false } }]);
  });

  it("is a payment that starts in one and ends in the other, whatever is between", () => {
    const sold = path("8", START, { ...source(bondFields), source_amount: "10.0000000", ...usdcFields, amount: "10.8000000" });
    expect(paymentLeg(sold, ALICE, BOND)).toMatchObject({ side: "sell", bonds: units(10), usdc: units(10.8) });
    // Dollars sent on to somebody else are still a sale by the sender, and nothing by the receiver.
    expect(paymentLeg({ ...sold, to: BOB }, ALICE, BOND)).toMatchObject({ side: "sell" });
    expect(paymentLeg({ ...sold, to: BOB }, BOB, BOND)).toBeNull();
    const bought = path("9", START, { ...source(usdcFields), source_amount: "10.8000000", ...bondFields, amount: "10.0000000" });
    expect(paymentLeg(bought, ALICE, BOND)).toMatchObject({ side: "buy", bonds: units(10), usdc: units(10.8) });
    expect(paymentLeg({ ...bought, to: BOB }, ALICE, BOND)).toBeNull();
    expect(paymentLeg({ ...bought, transaction_successful: false }, ALICE, BOND)).toBeNull();
    // The same code from another issuer is another asset.
    expect(paymentLeg({ ...bought, asset_issuer: BOB }, ALICE, BOND)).toBeNull();
  });

  it("is a contract call that takes one and gives the other, net", () => {
    const pool = "CCX2TYR4AQTPPMTZOIMP3YIBHAYLLSTXVP47PAGTL753PCQFSKV32MIA";
    const out = { ...bondFields, from: ALICE, to: pool, amount: "5.0000000" };
    const back = { ...usdcFields, from: pool, to: ALICE, amount: "5.4000000" };
    expect(paymentLeg(swap("1", START, [out, back]), ALICE, BOND)).toMatchObject({ side: "sell", bonds: units(5), usdc: units(5.4) });
    // Setting bonds aside in a contract sells nothing.
    expect(paymentLeg(swap("1", START, [out]), ALICE, BOND)).toBeNull();
    // Adding both to a pool is no sale either.
    expect(paymentLeg(swap("1", START, [out, { ...usdcFields, from: ALICE, to: pool, amount: "5.4000000" }]), ALICE, BOND)).toBeNull();
    expect(paymentLeg(swap("1", START, null), ALICE, BOND)).toBeNull();
  });

  it("leaves the steps of a path payment to the payment", () => {
    const step = leg("sell", 0, 10, 10.8, { op: "50" });
    const through = path("50", START, { ...source(usdcFields), source_amount: "1.0000000", asset_type: "native", amount: "9.0000000" });
    expect(legsOf([step], [through], ALICE, BOND)).toEqual([]);
    // Somebody else's payment that took this account's offer is a sale of this account.
    expect(legsOf([{ ...step, resting: true }], [through], ALICE, BOND)).toHaveLength(1);
    expect(legsOf([step], [], ALICE, BOND)).toEqual([step]);
  });

  it("knows a payment that comes back to where it started", () => {
    const loop = path("1", START, { ...source(usdcFields), source_amount: "1.0000000", ...usdcFields, amount: "1.0100000" });
    expect(isArbitrage(loop, ALICE)).toBe(true);
    expect(isArbitrage({ ...loop, to: BOB }, ALICE)).toBe(false);
    expect(isArbitrage({ ...loop, ...bondFields }, ALICE)).toBe(false);
  });
});

describe("round trips", () => {
  it("join the fills of one order, up to an hour apart", () => {
    const list = orders([leg("sell", 0, 1, 1.1), leg("sell", HOUR, 1, 1.1, { op: "0" }), leg("sell", 2 * HOUR + 1, 1, 1.1), leg("buy", 2 * HOUR + 2, 1, 1.1)]);
    expect(list.map(({ side, bonds, ops }) => [side, bonds, ops.length])).toEqual([["sell", units(2), 1], ["sell", units(1), 1], ["buy", units(1), 1]]);
  });

  it("count a sale when half of it is back, and measure what is back", () => {
    const less = orders([leg("sell", 0, 100, 110), leg("buy", 2 * DAY, 49.9, 55)]);
    expect(roundTrips(less)).toEqual([]);
    const half = orders([leg("sell", 0, 100, 110), leg("buy", 2 * DAY, 50, 55.5)]);
    const [trip] = roundTrips(half);
    expect(trip).toMatchObject({ kind: "counted", held: 2 * DAY });
    const { bonds, sold, price, fees } = measure(trip, 7);
    expect([bonds, sold, fees]).toEqual([50, 55, 0]);
    expect(price).toBeCloseTo(0.5, 9);
  });

  it("set a purchase against the newest sale that is not back", () => {
    const list = orders([leg("sell", 0, 100, 110), leg("sell", DAY, 100, 111), leg("buy", 2 * DAY, 100, 111)]);
    expect(roundTrips(list).map(({ sale }) => sale.at)).toEqual([START + DAY]);
  });

  it("leave out what is small, within the hour, late, or a market maker's", () => {
    const kinds = (...legs: Leg[]) => roundTrips(orders(legs)).map(({ kind }) => kind);
    expect(kinds(leg("sell", 0, 9, 9.99), leg("buy", DAY, 9, 10))).toEqual([]);
    expect(kinds(leg("sell", 0, 100, 110), leg("buy", HOUR - 1, 100, 110))).toEqual(["too-soon"]);
    expect(kinds(leg("sell", 0, 100, 110), leg("buy", HOUR, 100, 110))).toEqual(["counted"]);
    expect(kinds(leg("sell", 0, 100, 110), leg("buy", 30 * DAY, 100, 110))).toEqual(["counted"]);
    expect(kinds(leg("sell", 0, 100, 110), leg("buy", 30 * DAY + 1, 100, 110))).toEqual([]);
    expect(kinds(leg("sell", 0, 100, 110, { resting: true }), leg("buy", DAY, 100, 109, { resting: true }))).toEqual(["quoting"]);
    expect(kinds(leg("sell", 0, 100, 110, { resting: true }), leg("buy", DAY, 100, 109))).toEqual(["counted"]);
    // Bonds bought before they were sold are no round trip.
    expect(kinds(leg("buy", 0, 100, 110), leg("sell", DAY, 100, 110))).toEqual([]);
  });

  it("add up by window, with the fees and what was gained", () => {
    const own = orders([leg("sell", 0, 100, 110), leg("buy", DAY / 2, 100, 110.5), leg("sell", 40 * DAY, 10, 11), leg("buy", 45 * DAY, 10, 10.9)]);
    own[1].fees = 0.25;
    const [one, seven, thirty] = summary([{ account: ALICE, orders: own }, { account: BOB, orders: orders([leg("sell", 0, 20, 22), leg("buy", 20 * DAY, 20, 22.2)]) }]);
    expect(one).toMatchObject({ days: 1, accounts: 1, trips: 1, bonds: 100, dollars: 110, fees: 0.25, gained: 0 });
    expect(one.price).toBeCloseTo(0.5, 9);
    expect(seven).toMatchObject({ days: 7, accounts: 1, trips: 2, gained: 1, largestAccount: 121 });
    expect(thirty).toMatchObject({ days: 30, accounts: 2, trips: 3, dollars: 143 });
  });

  it("see bonds that go to the issuer and come from it, paid or burnt by a contract", () => {
    const paid = { id: "1", paging_token: "1", type: "payment", created_at: iso(START), from: ALICE, to: BOND.issuer, amount: "3.0000000", ...bondFields };
    expect(issuerLegs(paid, BOND)).toEqual([{ account: ALICE, side: "sell", bonds: units(3), at: START }]);
    expect(issuerLegs({ ...paid, from: BOND.issuer, to: ALICE }, BOND)).toMatchObject([{ account: ALICE, side: "buy" }]);
    expect(issuerLegs({ ...paid, ...usdcFields }, BOND)).toEqual([]);
    expect(issuerLegs(swap("2", START, [{ ...bondFields, from: ALICE, amount: "3.0000000" }]), BOND)).toMatchObject([{ account: ALICE, side: "sell" }]);
  });
});

// ---- A small network of our own ----

const FIRST_LEDGER = 1_000;
const LAST_LEDGER = 1_800;
/** Two ledgers a day: 400 days, more than the period. */
const PER_LEDGER = DAY / 2;
const END = START + 400 * DAY;
const timeOf = (ledger: number) => END - (LAST_LEDGER - ledger) * PER_LEDGER;
const opAt = (ledger: number) => String((BigInt(ledger) << 32n) + 1n);

const trades = [
  trade(opAt(1_500), timeOf(1_500), "100.0000000", "110.0000000"),
  // Another step, in a pool, of a path payment that is not a sale of the account's own bonds.
  trade(opAt(1_501), timeOf(1_501), "100.0000000", "110.0000000", { counter_account: undefined, trade_type: "liquidity_pool" }),
];
const payments: Record<string, HorizonPayment[]> = {
  [ALICE]: [
    path(opAt(1_501), timeOf(1_501), { ...source(usdcFields), source_amount: "1.0000000", asset_type: "native", amount: "4.0000000" }),
    path(opAt(1_510), timeOf(1_510), { ...source(usdcFields), source_amount: "111.0000000", ...bondFields, amount: "100.0000000" }),
  ],
};
const after = <T extends { paging_token: string }>(list: T[], cursor: string, order: string) => {
  const place = (token: string) => BigInt(token.split("-")[0]);
  const sorted = [...list].sort((a, b) => (place(a.paging_token) < place(b.paging_token) ? -1 : 1));
  return order === "desc" ? sorted.reverse().filter((one) => place(one.paging_token) < place(cursor)) : sorted.filter((one) => place(one.paging_token) > place(cursor));
};

function answer(url: URL): unknown {
  const page = (records: unknown[]) => ({ _embedded: { records } });
  const query = (name: string) => url.searchParams.get(name) ?? "";
  const [, kind, id, rest] = url.pathname.split("/");
  if (kind === "") return { history_latest_ledger: LAST_LEDGER, history_elder_ledger: FIRST_LEDGER };
  if (kind === "ledgers") return { closed_at: iso(Math.floor(timeOf(Number(id)))) };
  if (kind === "trades") return page(after(trades, query("cursor"), "asc"));
  if (kind === "trade_aggregations") return page(Array.from({ length: 180 }, (_, day) => ({ timestamp: String(Number(query("start_time")) + day * DAY * 1000), avg: "0.2000000" })));
  if (kind === "accounts" && !id) return page([{ id: ALICE, paging_token: ALICE }]);
  if (kind === "accounts" && rest === "payments") return page(after(payments[id] ?? [], query("cursor"), "desc"));
  if (kind === "operations") return Object.values(payments).flat().find((one) => one.id === id && !("transaction_hash" in one)) ?? { type: "manage_sell_offer", id, created_at: iso(START) };
  if (kind === "transactions") return { fee_account: ALICE, fee_charged: "1000000" };
  throw new Error(`not expected: ${url}`);
}

describe("reading and recording", () => {
  afterEach(() => vi.unstubAllGlobals());

  async function readNow(): Promise<SavedRecord> {
    const folder = mkdtempSync(join(tmpdir(), "round-trips-test-"));
    let refused = false;
    vi.stubGlobal("fetch", async (input: string) => {
      // Told to wait once, it asks again.
      if (!refused) {
        refused = true;
        return new Response("", { status: 429, headers: { "retry-after": "0.01" } });
      }
      const body = answer(new URL(input));
      return Response.json(new URL(input).pathname.startsWith("/operations/") ? { ...(body as object), transaction_hash: "ab" } : body);
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      return toSaved(await readRoundTrips(folder, [{ ...BOND, price: 1.08 }]));
    } finally {
      vi.restoreAllMocks();
      rmSync(folder, { recursive: true, force: true });
    }
  }

  it("finds the account that sold and bought back, with its fees, and nobody else", async () => {
    const record = await readNow();
    const [asset] = record.assets;
    expect(asset).toMatchObject({ trades: 2, holders: 1, seen: 2, leftOut: { often: 0, gone: 1, busy: 0, arbitrage: 0 }, busyReturned: { accounts: 0, times: 0, dollars: 0 }, sellers: 1, sales: 1, soldDollars: 110 });
    expect(asset.accounts.map(({ account }) => account)).toEqual([ALICE]);
    // Ten ledgers here are five days. Each fee is 0.1 XLM at 0.20 dollars.
    expect(asset.results.map(({ days, trips, price, fees }) => [days, trips, price, fees])).toEqual([[1, 0, 0, 0], [7, 1, 1, 0.04], [30, 1, 1, 0.04]]);
    expect(recordProblems(record, [BOND])).toEqual([]);
    expect(await recheckOperations(record)).toEqual([]);
    trades[0].base_amount = "99.0000000";
    expect((await recheckOperations(record)).join()).toContain(`of ${ALICE} are not what the record says`);
    trades[0].base_amount = "100.0000000";
  });

  it("does not hold when somebody edits it", async () => {
    const record = await readNow();
    const edited = (change: (copy: SavedRecord) => void) => {
      const copy = structuredClone(record);
      change(copy);
      return recordProblems(copy, [BOND]).join("; ");
    };
    expect(edited((copy) => (copy.assets[0].results[1].accounts = 40))).toContain("its results are not what its orders give");
    expect(edited((copy) => (copy.assets[0].accounts[0].orders[0].usdc = "120.0000000"))).toContain("its results are not what its orders give");
    expect(edited((copy) => (copy.rules.minDollars = 1))).toContain("other rules");
    expect(edited((copy) => (copy.assets[0].issuer = BOB))).toContain("not the ones the vault could hold");
    expect(edited((copy) => (copy.period.toLedger = 1_400))).toContain("outside the period");
    expect(edited((copy) => (copy.period.from = copy.period.to))).toContain("covers 0.0 days");
    expect(RULES.windows).toEqual([1, 7, 30]);
  });
});
