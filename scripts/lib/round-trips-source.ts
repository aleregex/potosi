/**
 * Reads from Horizon what round-trips.ts needs. Mainnet is only read: no key,
 * nothing signed, nothing sent. A whole read is thousands of pages, so it keeps
 * what it needs of each in a folder and goes on from there when it is stopped.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HORIZON } from "./market-source.ts";
import { units } from "./market.ts";
import { reasonOf } from "./reason.ts";
import {
  isArbitrage, issuerLegs, legsOf, notCounted, orders, paymentLeg, roundTrips, RULES, summary, tradeLegs, USDC_ISSUER,
  type AccountOrders, type Asset, type HorizonPayment, type HorizonTrade, type Leg, type Order,
} from "./round-trips.ts";
import { accountsOf, type AssetRound, type RoundTripsRecord, type SavedRecord } from "./round-trips-record.ts";

const AT_ONCE = 4;
const ATTEMPTS = 8;
const CHUNKS = 150;
const PAGE = 200;
/** Accounts come with every balance they have, megabytes a page. */
const HOLDERS_PAGE = 50;
const DAY = 86_400;
const SMALLEST = units(String(RULES.minDollars));

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Horizon gave up looking for a page: it answers so when an account has a great many operations and few payments among them. */
class TooLong extends Error {}
/** Horizon knows nothing of what was asked. */
class NotFound extends Error {}

/** One page. Horizon says 429 when it is asked too much: wait longer each time. Twice too long is `TooLong`. */
export async function ask<T>(path: string, pause = 3_000): Promise<T> {
  let long = 0;
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(`${HORIZON}${path}`, { signal: AbortSignal.timeout(180_000), headers: { "User-Agent": "market-round-trips (read only)" } });
      if (response.ok) return (await response.json()) as T;
      if (response.status === 404) throw new NotFound(`Horizon answered 404 for ${path}`);
      if ((response.status === 503 || response.status === 504) && ++long === 2) throw new TooLong(`Horizon answered ${response.status} twice for ${path}`);
      const asked = Number(response.headers.get("retry-after"));
      throw new Error(`Horizon answered ${response.status}`, { cause: asked > 0 ? asked : undefined });
    } catch (error) {
      if (error instanceof TooLong || error instanceof NotFound) throw error;
      const cause = (error as { cause?: unknown }).cause;
      if (attempt === ATTEMPTS) throw new Error(`${path}: ${reasonOf(error)}`);
      await wait(typeof cause === "number" ? cause * 1_000 : pause * attempt);
    }
  }
}

const records = async <T>(path: string) => (await ask<{ _embedded: { records: T[] } }>(path))._embedded.records;

/** Runs `work` on every item, a few at once. */
async function each<T, R>(items: T[], work: (item: T) => Promise<R>, said?: string): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await work(items[index]);
        if (said && (index + 1) % 100 === 0) console.error(`${said}: ${index + 1} of ${items.length}`);
      }
    }),
  );
  return results;
}

/** Keeps the answer of `make` in a file of `folder`. */
async function kept<T>(folder: string, name: string, make: () => Promise<T>): Promise<T> {
  const file = join(folder, `${createHash("sha256").update(name).digest("hex").slice(0, 32)}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")) as T;
  const value = await make();
  writeFileSync(`${file}.part`, JSON.stringify(value));
  renameSync(`${file}.part`, file);
  return value;
}

interface Period {
  fromLedger: number;
  toLedger: number;
  from: string;
  to: string;
}

const closedAt = async (ledger: number) => (await ask<{ closed_at: string }>(`/ledgers/${ledger}`)).closed_at;

/** The first ledger closed at or after `time`, by halves. */
async function ledgerAt(time: number, low: number, high: number): Promise<number> {
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (Date.parse(await closedAt(middle)) / 1000 < time) low = middle + 1;
    else high = middle;
  }
  return low;
}

async function readPeriod(): Promise<Period> {
  const { history_latest_ledger: latest, history_elder_ledger: elder } = await ask<{ history_latest_ledger: number; history_elder_ledger: number }>("/");
  const to = await closedAt(latest);
  const start = Date.parse(to) / 1000 - RULES.periodDays * DAY;
  const fromLedger = await ledgerAt(start, elder, latest);
  if (fromLedger === elder) throw new Error(`Horizon keeps less than ${RULES.periodDays} days`);
  return { fromLedger, toLedger: latest, from: await closedAt(fromLedger), to };
}

/** The place in Horizon's order just before the first operation of `ledger`. */
const before = (ledger: number) => String((BigInt(ledger) << 32n) - 1n);
const ledgerOf = (id: string) => Number(BigInt(id.split("-")[0]) >> 32n);
const assetType = (code: string) => (code.length <= 4 ? "credit_alphanum4" : "credit_alphanum12");

/** The bond's trades against USDC, a page of them from `cursor` on. Horizon says 404 for two assets that never traded with each other. */
async function tradesAfter({ code, issuer }: Asset, cursor: string): Promise<(HorizonTrade & { paging_token: string })[]> {
  const bond = `base_asset_type=${assetType(code)}&base_asset_code=${code}&base_asset_issuer=${issuer}`;
  try {
    return await records(`/trades?${bond}&counter_asset_type=credit_alphanum4&counter_asset_code=USDC&counter_asset_issuer=${USDC_ISSUER}&limit=${PAGE}&order=asc&cursor=${cursor}`);
  } catch (error) {
    if (error instanceof NotFound) return [];
    throw error;
  }
}

type Fill = [account: string, op: string, at: number, side: Leg["side"], bonds: string, usdc: string, resting: boolean];

/** Every trade of the bond against USDC on Stellar's exchange and in the network's own pools. */
async function readTrades(folder: string, bond: Asset, { fromLedger, toLedger }: Period): Promise<{ trades: number; fills: Map<string, Leg[]> }> {
  const { code, issuer } = bond;
  const size = Math.ceil((toLedger - fromLedger + 1) / CHUNKS);
  const starts = Array.from({ length: CHUNKS }, (_, index) => fromLedger + index * size).filter((start) => start <= toLedger);
  const chunks = await each(starts, (start) =>
    kept(folder, `trades ${code}:${issuer} ${start} ${size} ${toLedger}`, async () => {
      const end = Math.min(start + size - 1, toLedger);
      const found: Fill[] = [];
      let trades = 0;
      for (let cursor = `${before(start)}-0`; ; ) {
        const page = await tradesAfter(bond, cursor);
        const inside = page.filter(({ paging_token }) => ledgerOf(paging_token) <= end);
        trades += inside.length;
        for (const { account, leg } of inside.flatMap(tradeLegs)) found.push([account, leg.op, leg.at, leg.side, String(leg.bonds), String(leg.usdc), leg.resting]);
        if (page.length < PAGE || inside.length < page.length) return { trades, found };
        cursor = page[page.length - 1].paging_token;
      }
    }),
  );
  const fills = new Map<string, Leg[]>();
  for (const [account, op, at, side, bonds, usdc, resting] of chunks.flatMap(({ found }) => found)) {
    const own = fills.get(account) ?? [];
    own.push({ op, at, side, bonds: BigInt(bonds), usdc: BigInt(usdc), resting });
    fills.set(account, own);
  }
  return { trades: chunks.reduce((sum, { trades }) => sum + trades, 0), fills };
}

/** Accounts that can hold the asset now. */
async function readHolders(folder: string, { code, issuer }: Asset, { toLedger }: Period): Promise<string[]> {
  const ids: string[] = [];
  for (let cursor = ""; ; ) {
    const from = cursor;
    const page = await kept(folder, `holders ${code}:${issuer} ${toLedger} ${from}`, async () =>
      (await records<{ id: string; paging_token: string }>(`/accounts?asset=${code}:${issuer}&limit=${HOLDERS_PAGE}&cursor=${from}`)).map(({ id, paging_token }) => ({ id, paging_token })),
    );
    ids.push(...page.map(({ id }) => id));
    if (page.length < HOLDERS_PAGE) return ids;
    cursor = page[page.length - 1].paging_token;
  }
}

const FIELDS = [
  "id", "paging_token", "type", "created_at", "transaction_successful", "from", "to", "amount", "asset_type", "asset_code", "asset_issuer",
  "source_amount", "source_asset_type", "source_asset_code", "source_asset_issuer",
] as const;

/** What the rules use of a payment. */
function trimmed(payment: HorizonPayment): HorizonPayment {
  const small = Object.fromEntries(FIELDS.map((field) => [field, payment[field]])) as unknown as HorizonPayment;
  const changes = payment.asset_balance_changes?.map(({ asset_code, asset_issuer, from, to, amount }) => ({ asset_code, asset_issuer, from, to, amount }));
  return changes ? { ...small, asset_balance_changes: changes } : small;
}

/** An account's payments and contract calls in the period, or null when there are `most` or more, or Horizon cannot search them. */
async function readPayments(folder: string, account: string, { fromLedger, toLedger }: Period, most: number, keep: (payment: HorizonPayment) => boolean): Promise<HorizonPayment[] | null> {
  return kept(folder, `payments ${account} ${fromLedger} ${toLedger} ${most}`, async () => {
    const found: HorizonPayment[] = [];
    let seen = 0;
    for (let cursor = before(toLedger + 1); ; ) {
      let page: HorizonPayment[];
      try {
        page = await records<HorizonPayment>(`/accounts/${account}/payments?limit=${PAGE}&order=desc&cursor=${cursor}`);
      } catch (error) {
        // An account that was closed and never had a payment in what Horizon keeps.
        if (error instanceof NotFound) return [];
        if (error instanceof TooLong && most !== Infinity) return null;
        throw error;
      }
      const inside = page.filter(({ paging_token }) => ledgerOf(paging_token) >= fromLedger);
      seen += inside.length;
      if (seen >= most) return null;
      found.push(...inside.filter(keep).map(trimmed));
      if (page.length < PAGE || inside.length < page.length) return found;
      cursor = page[page.length - 1].paging_token;
    }
  });
}

/** Dollars per XLM of each day, for the network's fees. */
async function lumenPrices(folder: string, { to }: Period): Promise<(at: number) => number> {
  const end = (Math.floor(Date.parse(to) / 1000 / DAY) + 1) * DAY;
  const days = await kept(folder, `lumens ${to}`, async () => {
    const found: { timestamp: string; avg: string }[] = [];
    for (let from = end - (RULES.periodDays + 2) * DAY; from < end; from += 180 * DAY) {
      const until = Math.min(from + 180 * DAY, end);
      found.push(...(await records<{ timestamp: string; avg: string }>(`/trade_aggregations?base_asset_type=native&counter_asset_type=credit_alphanum4&counter_asset_code=USDC&counter_asset_issuer=${USDC_ISSUER}&resolution=86400000&start_time=${from * 1000}&end_time=${until * 1000}&limit=200&order=asc`)));
    }
    return found.map(({ timestamp, avg }) => [Number(timestamp) / 1000, Number(avg)] as [number, number]);
  });
  const byDay = new Map(days);
  return (at) => {
    const price = byDay.get(Math.floor(at / DAY) * DAY);
    if (price === undefined) throw new Error(`no price of XLM for ${new Date(at * 1000).toISOString()}`);
    return price;
  };
}

/** Dollars of network fees that `account` paid for the operations of an order. */
async function feesOf(folder: string, account: string, order: Order, lumen: (at: number) => number): Promise<number> {
  let stroops = 0;
  const seen = new Set<string>();
  for (const op of order.ops) {
    const { hash, payer, charged } = await kept(folder, `fee ${op}`, async () => {
      const { transaction_hash } = await ask<{ transaction_hash: string }>(`/operations/${op}`);
      const { fee_account, fee_charged } = await ask<{ fee_account: string; fee_charged: string }>(`/transactions/${transaction_hash}`);
      return { hash: transaction_hash, payer: fee_account, charged: Number(fee_charged) };
    });
    if (payer === account && !seen.has(hash)) stroops += charged;
    seen.add(hash);
  }
  return (stroops / 1e7) * lumen(order.at);
}

/** Selling to the issuer and buying from it, as far as the chain shows it. */
async function readIssuer(folder: string, bond: Asset, price: number, period: Period): Promise<AssetRound["withIssuer"]> {
  const payments = (await readPayments(folder, bond.issuer, period, Infinity, (payment) => issuerLegs(payment, bond).length > 0))!;
  const byAccount = new Map<string, Leg[]>();
  for (const payment of payments) {
    for (const { account, side, bonds, at } of issuerLegs(payment, bond)) {
      const own = byAccount.get(account) ?? [];
      own.push({ op: payment.id, at, side, bonds, usdc: BigInt(Math.round(Number(bonds) * price)), resting: false });
      byAccount.set(account, own);
    }
  }
  const all: AccountOrders[] = [...byAccount].map(([account, legs]) => ({ account, orders: orders(legs.sort((a, b) => a.at - b.at)) }));
  const enough = (list: Order[]) => list.some(({ side, usdc }) => side === "sell" && usdc >= SMALLEST);
  return {
    sentBack: all.filter(({ orders: list }) => enough(list)).length,
    returned: all.filter(({ orders: list }) => list.length <= RULES.maxOrders && roundTrips(list).some(({ kind }) => kind === "counted")),
  };
}

/** Whether anything on the network could trade the asset now: an offer, a pool or a contract that holds it. */
async function hasMarket({ code, issuer }: Asset): Promise<boolean> {
  const [asset] = await records<{ num_contracts: number; num_liquidity_pools: number }>(`/assets?asset_code=${code}&asset_issuer=${issuer}`);
  if (!asset) throw new Error(`Horizon does not know ${code}`);
  const offers = await each(["selling", "buying"], (side) => records(`/offers?${side}=${code}:${issuer}&limit=1`));
  return asset.num_contracts > 0 || asset.num_liquidity_pools > 0 || offers.flat().length > 0;
}

async function readAsset(folder: string, bond: Asset, price: number, period: Period, lumen: (at: number) => number): Promise<AssetRound> {
  const { trades, fills } = await readTrades(folder, bond, period);
  if (trades === 0 && !(await hasMarket(bond))) {
    const withIssuer = await readIssuer(folder, bond, price, period);
    return { ...bond, price, market: false, trades, holders: 0, seen: 0, leftOut: { often: 0, gone: 0, busy: 0, arbitrage: 0 }, busyReturned: { accounts: 0, times: 0, dollars: 0 }, sellers: 0, sales: 0, soldDollars: 0, accounts: [], withIssuer };
  }
  const holders = await readHolders(folder, bond, period);
  const canHold = new Set(holders);
  const everybody = [...new Set([...fills.keys(), ...holders])].filter((account) => account !== bond.issuer);
  const often = everybody.filter((account) => orders(fills.get(account) ?? []).length > RULES.maxOrders);
  // Who cannot hold the bond any more is read only when its trades show a sale that came back: the others are many and take hours.
  const gone = everybody.filter((account) => !often.includes(account) && !canHold.has(account) && roundTrips(orders(fills.get(account) ?? [])).length === 0);
  const out = new Set([...often, ...gone]);
  const rest = everybody.filter((account) => !out.has(account));
  console.error(`${bond.code}: ${trades} trades, ${holders.length} holders, ${rest.length} accounts to read`);
  const isUseful = (payment: HorizonPayment) => payment.type !== "payment" && payment.type !== "create_account" && payment.type !== "account_merge";
  const read = await each(rest, async (account) => {
    const payments = await readPayments(folder, account, period, RULES.maxPayments, isUseful);
    if (payments === null) return { account, why: "busy" as const, orders: [] };
    const list = orders(legsOf(fills.get(account) ?? [], payments, account, bond));
    const why = payments.some((payment) => isArbitrage(payment, account)) ? ("arbitrage" as const) : list.length > RULES.maxOrders ? ("often" as const) : null;
    return { account, why, orders: list };
  }, bond.code);
  const left = read.filter(({ why }) => why === null);
  const sales = left.map(({ orders: list }) => list.filter(({ side, usdc }) => side === "sell" && usdc >= SMALLEST));
  const accounts = left.filter(({ orders: list }) => roundTrips(list).length > 0).map(({ account, orders: list }) => ({ account, orders: list }));
  for (const { account, orders: list } of accounts) {
    const used = new Set(roundTrips(list).flatMap(({ sale, pieces }) => [sale, ...pieces.map(({ buy }) => buy)]));
    for (const order of used) order.fees = await feesOf(folder, account, order, lumen);
  }
  console.error(`${bond.code}: ${accounts.length} accounts bought back; ${notCounted(accounts, "too-soon")} too soon, ${notCounted(accounts, "quoting")} quoting`);
  const count = (reason: string) => read.filter(({ why }) => why === reason).length;
  const hidden = summary(read.filter(({ why }) => why === "busy").map(({ account }) => ({ account, orders: orders(fills.get(account) ?? []) }))).at(-1)!;
  return {
    ...bond,
    price,
    market: true,
    trades,
    holders: holders.length,
    seen: everybody.length,
    leftOut: { often: often.length + count("often"), gone: gone.length, busy: count("busy"), arbitrage: count("arbitrage") },
    busyReturned: { accounts: hidden.accounts, times: hidden.trips, dollars: Math.round(hidden.dollars) },
    sellers: sales.filter((list) => list.length > 0).length,
    sales: sales.flat().length,
    soldDollars: Math.round(sales.flat().reduce((sum, { usdc }) => sum + Number(usdc) / 1e7, 0)),
    accounts,
    withIssuer: await readIssuer(folder, bond, price, period),
  };
}

export async function readRoundTrips(folder: string, wanted: (Asset & { price: number })[]): Promise<RoundTripsRecord> {
  mkdirSync(folder, { recursive: true });
  const period = await kept(folder, "period", readPeriod);
  console.error(`ledgers ${period.fromLedger} to ${period.toLedger}, ${period.from} to ${period.to}`);
  const lumen = await lumenPrices(folder, period);
  const assets: AssetRound[] = [];
  for (const { code, issuer, price } of wanted) assets.push(await readAsset(folder, { code, issuer }, price, period, lumen));
  return { readAt: new Date().toISOString(), period, rules: RULES, assets };
}

async function tradesOf(bond: Asset, op: string): Promise<HorizonTrade[]> {
  const found: HorizonTrade[] = [];
  for (let cursor = `${BigInt(op) - 1n}-0`; ; ) {
    const page = await tradesAfter(bond, cursor);
    const own = page.filter(({ id }) => id.startsWith(`${op}-`));
    found.push(...own);
    // Those of the operation come first and together.
    if (page.length < PAGE || own.length === 0 || page[page.length - 1] !== own[own.length - 1]) return found;
    cursor = page[page.length - 1].paging_token;
  }
}

/** Asks Horizon again for every operation of the recorded round trips, and says where it moved something else than the record. */
export async function recheckOperations({ assets }: SavedRecord): Promise<string[]> {
  const problems: string[] = [];
  for (const asset of assets) {
    const used = accountsOf(asset).flatMap(({ account, orders: list }) =>
      [...new Set(roundTrips(list).flatMap(({ sale, pieces }) => [sale, ...pieces.map(({ buy }) => buy)]))].map((order) => ({ account, order })),
    );
    await each(used, async ({ account, order }) => {
      let bonds = 0n;
      let usdc = 0n;
      for (const op of order.ops) {
        const own = paymentLeg(await ask<HorizonPayment>(`/operations/${op}`), account, asset);
        // Neither a path payment nor a contract call: an offer, or one that somebody took.
        const legs = own ? [own] : (await tradesOf(asset, op)).flatMap(tradeLegs).flatMap((one) => (one.account === account ? [one.leg] : []));
        for (const leg of legs.filter(({ side }) => side === order.side)) {
          bonds += leg.bonds;
          usdc += leg.usdc;
        }
      }
      if (bonds !== order.bonds || usdc !== order.usdc) problems.push(`${asset.code}: the operations ${order.ops.join(", ")} of ${account} are not what the record says`);
    });
  }
  return problems;
}
