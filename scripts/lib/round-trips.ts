/**
 * Accounts that sold a tokenized Treasury for dollars and bought it back soon
 * after: the rules of `pnpm market:round-trips`. The definitions were written
 * before the network was read, and docs/market.md says them in words.
 * Pure: reading Horizon is in round-trips-source.ts. Amounts are bigint with 7
 * decimals. One USDC is taken as one dollar.
 */
import { units } from "./market.ts";

export const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

const HOUR = 3_600;
const DAY = 24 * HOUR;

export const RULES = {
  /** Days between the sale and the purchase that brought it back. */
  windows: [1, 7, 30],
  /** Days read, up to the newest ledger. Horizon's public server keeps little more than a year. */
  periodDays: 365,
  /** Fills on the same side at most this far apart are one order. */
  sameOrderSecs: HOUR,
  /** A sale for less than this is not counted. */
  minDollars: 10,
  /** A sale came back when purchases brought back at least this part of its bonds. */
  returnedPercent: 50,
  /** Bonds back sooner than this are a trade, and not a need for dollars. */
  minHoldSecs: HOUR,
  /** An account with more orders of one asset than this in the period trades it, about one a week. */
  maxOrders: 52,
  /** An account with this many payments and contract calls in the period, more than one a day, is not read to the end, and is left out, as is one whose history Horizon cannot search in time. */
  maxPayments: 400,
};

export type Side = "sell" | "buy";

/** One movement of an account: bonds one way and dollars the other, in one operation. */
export interface Leg {
  op: string;
  /** Seconds since 1970. */
  at: number;
  side: Side;
  bonds: bigint;
  usdc: bigint;
  /** The account's own offer was waiting and somebody else took it. */
  resting: boolean;
}

export interface Asset {
  code: string;
  issuer: string;
}

// ---- What Horizon answers, as far as it is used ----

export interface HorizonTrade {
  id: string;
  ledger_close_time: string;
  trade_type: string;
  base_account?: string;
  base_amount: string;
  counter_account?: string;
  counter_amount: string;
  base_is_seller: boolean;
}

interface BalanceChange {
  asset_code?: string;
  asset_issuer?: string;
  from?: string;
  to?: string;
  amount: string;
}

export interface HorizonPayment {
  id: string;
  paging_token: string;
  type: string;
  created_at: string;
  transaction_successful?: boolean;
  from?: string;
  to?: string;
  amount?: string;
  asset_code?: string;
  asset_issuer?: string;
  source_amount?: string;
  source_asset_type?: string;
  source_asset_code?: string;
  source_asset_issuer?: string;
  asset_type?: string;
  asset_balance_changes?: BalanceChange[] | null;
}

const seconds = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const USDC: Asset = { code: "USDC", issuer: USDC_ISSUER };
const is = (asset: Asset, code?: string, issuer?: string) => code === asset.code && issuer === asset.issuer;

/** The two sides of a trade whose base is the bond and whose counter is USDC. A pool is nobody's account. */
export function tradeLegs(trade: HorizonTrade): { account: string; leg: Leg }[] {
  const common = { op: trade.id.split("-")[0], at: seconds(trade.ledger_close_time), bonds: units(trade.base_amount), usdc: units(trade.counter_amount) };
  const book = trade.trade_type === "orderbook";
  return [
    ...(trade.base_account ? [{ account: trade.base_account, leg: { ...common, side: "sell" as const, resting: book && trade.base_is_seller } }] : []),
    ...(trade.counter_account ? [{ account: trade.counter_account, leg: { ...common, side: "buy" as const, resting: book && !trade.base_is_seller } }] : []),
  ];
}

const isPath = ({ type }: HorizonPayment) => type.startsWith("path_payment");

/** A payment that leaves an account in one asset and comes back to it in the same one: arbitrage. */
export function isArbitrage(payment: HorizonPayment, account: string): boolean {
  return (
    isPath(payment) && payment.from === account && payment.to === account && payment.source_asset_type === payment.asset_type &&
    payment.source_asset_code === payment.asset_code && payment.source_asset_issuer === payment.asset_issuer
  );
}

/** What a contract call moved in or out of the account, in one asset. */
function moved(payment: HorizonPayment, account: string, asset: Asset): bigint {
  let net = 0n;
  for (const change of payment.asset_balance_changes ?? []) {
    if (!is(asset, change.asset_code, change.asset_issuer)) continue;
    if (change.to === account) net += units(change.amount);
    if (change.from === account) net -= units(change.amount);
  }
  return net;
}

/** A sale or a purchase made by a path payment or a contract call, or null when it is neither. */
export function paymentLeg(payment: HorizonPayment, account: string, bond: Asset): Leg | null {
  if (payment.transaction_successful === false) return null;
  const common = { op: payment.id, at: seconds(payment.created_at), resting: false };
  if (isPath(payment)) {
    const spent = units(payment.source_amount ?? "0");
    const received = units(payment.amount ?? "0");
    const sold = payment.from === account && is(bond, payment.source_asset_code, payment.source_asset_issuer) && is(USDC, payment.asset_code, payment.asset_issuer);
    if (sold) return { ...common, side: "sell", bonds: spent, usdc: received };
    const bought = payment.from === account && payment.to === account && is(USDC, payment.source_asset_code, payment.source_asset_issuer) && is(bond, payment.asset_code, payment.asset_issuer);
    return bought ? { ...common, side: "buy", bonds: received, usdc: spent } : null;
  }
  if (payment.type !== "invoke_host_function") return null;
  const bonds = moved(payment, account, bond);
  const usdc = moved(payment, account, USDC);
  if (bonds < 0n && usdc > 0n) return { ...common, side: "sell", bonds: -bonds, usdc };
  if (bonds > 0n && usdc < 0n) return { ...common, side: "buy", bonds, usdc: -usdc };
  return null;
}

/**
 * Every sale and purchase of one account. A path payment also leaves trades, one
 * for each step, and the step may not be a sale of the account's own bonds: so
 * the payment speaks for them.
 */
export function legsOf(trades: Leg[], payments: HorizonPayment[], account: string, bond: Asset): Leg[] {
  const paths = new Set(payments.filter(isPath).map(({ id }) => id));
  const own = payments.flatMap((payment) => paymentLeg(payment, account, bond) ?? []);
  return [...trades.filter(({ op, resting }) => resting || !paths.has(op)), ...own].sort((a, b) => a.at - b.at || (BigInt(a.op) < BigInt(b.op) ? -1 : 1));
}

/** Fills that belong together. `from` is the first and `at` the last. */
export interface Order {
  side: Side;
  from: number;
  at: number;
  bonds: bigint;
  usdc: bigint;
  /** Every fill was of an offer that was waiting. */
  resting: boolean;
  /** The operations, each once. */
  ops: string[];
  /** Network fees the account paid for them, in dollars. Known only for what is recorded. */
  fees: number;
}

/** `legs` in order of time. */
export function orders(legs: Leg[]): Order[] {
  const result: Order[] = [];
  for (const { op, at, side, bonds, usdc, resting } of legs) {
    const last = result[result.length - 1];
    if (last && last.side === side && at - last.at <= RULES.sameOrderSecs) {
      last.at = at;
      last.bonds += bonds;
      last.usdc += usdc;
      last.resting &&= resting;
      if (!last.ops.includes(op)) last.ops.push(op);
    } else result.push({ side, from: at, at, bonds, usdc, resting, ops: [op], fees: 0 });
  }
  return result;
}

interface Piece {
  buy: Order;
  bonds: bigint;
}

export type Kind = "counted" | "too-soon" | "quoting";

export interface RoundTrip {
  sale: Order;
  pieces: Piece[];
  /** Seconds from the sale to the purchase that completed the returned part. */
  held: number;
  /** Too soon: back within the hour. Quoting: every fill of both sides was an offer that waited, as a market maker's. */
  kind: Kind;
}

const dollarsOf = (amount: bigint) => Number(amount) / 1e7;

/** Each purchase is set against the newest sale that is not back yet. */
export function roundTrips(list: Order[]): RoundTrip[] {
  const open: { sale: Order; left: bigint; pieces: Piece[] }[] = [];
  const all: typeof open = [];
  for (const order of list) {
    if (order.side === "sell") {
      const sold = { sale: order, left: order.bonds, pieces: [] };
      open.push(sold);
      all.push(sold);
      continue;
    }
    for (let left = order.bonds; left > 0n && open.length > 0; ) {
      const newest = open[open.length - 1];
      const bonds = left < newest.left ? left : newest.left;
      newest.pieces.push({ buy: order, bonds });
      newest.left -= bonds;
      left -= bonds;
      if (newest.left === 0n) open.pop();
    }
  }
  return all.flatMap(({ sale, pieces }) => {
    if (dollarsOf(sale.usdc) < RULES.minDollars) return [];
    let back = 0n;
    const done = pieces.find(({ bonds }) => (back += bonds) * 100n >= sale.bonds * BigInt(RULES.returnedPercent));
    if (!done) return [];
    const held = done.buy.at - sale.at;
    if (held > Math.max(...RULES.windows) * DAY) return [];
    const kind = held < RULES.minHoldSecs ? "too-soon" : sale.resting && pieces.every(({ buy }) => buy.resting) ? "quoting" : "counted";
    return [{ sale, pieces, held, kind }];
  });
}

/** What one round trip moved and cost within `days`. Purchases after the window are not in it. */
export function measure({ sale, pieces }: RoundTrip, days: number) {
  let bonds = 0n;
  let paid = 0n;
  let fees = 0;
  for (const { buy, bonds: part } of pieces) {
    if (buy.at - sale.at > days * DAY) continue;
    bonds += part;
    paid += (buy.usdc * part) / buy.bonds;
    fees += buy.fees * (Number(part) / Number(buy.bonds));
  }
  const sold = (sale.usdc * bonds) / sale.bonds;
  fees += sale.fees * (Number(bonds) / Number(sale.bonds));
  return { bonds: dollarsOf(bonds), sold: dollarsOf(sold), price: dollarsOf(paid - sold), fees };
}

export interface Row {
  days: number;
  accounts: number;
  trips: number;
  bonds: number;
  dollars: number;
  /** Dollars more paid to buy back than received for the same bonds. Negative when it was cheaper. */
  price: number;
  fees: number;
  /** Trips that ended with a gain. */
  gained: number;
  /** The most dollars that one account moved. */
  largestAccount: number;
}

export interface AccountOrders {
  account: string;
  orders: Order[];
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

export function summary(list: AccountOrders[]): Row[] {
  const trips = list.flatMap(({ account, orders: own }) => roundTrips(own).filter(({ kind }) => kind === "counted").map((trip) => ({ account, trip })));
  return RULES.windows.map((days) => {
    const within = trips.filter(({ trip }) => trip.held <= days * DAY).map(({ account, trip }) => ({ account, ...measure(trip, days) }));
    const accounts = [...new Set(within.map(({ account }) => account))];
    return {
      days,
      accounts: accounts.length,
      trips: within.length,
      bonds: sum(within.map(({ bonds }) => bonds)),
      dollars: sum(within.map(({ sold }) => sold)),
      price: sum(within.map(({ price }) => price)),
      fees: sum(within.map(({ fees }) => fees)),
      gained: within.filter(({ price, fees }) => price + fees < 0).length,
      largestAccount: Math.max(0, ...accounts.map((one) => sum(within.filter(({ account }) => account === one).map(({ sold }) => sold)))),
    };
  });
}

/** Trips of an account that are seen and not counted. */
export const notCounted = (list: AccountOrders[], kind: Kind) => sum(list.map(({ orders: own }) => roundTrips(own).filter((trip) => trip.kind === kind).length));

// ---- Bonds sent to the issuer and received again ----

export interface IssuerLeg {
  account: string;
  side: Side;
  bonds: bigint;
  at: number;
}

/** What the issuer's own payments show of one account: bonds in and out, without the dollars, which are not in the payment. */
export function issuerLegs(payment: HorizonPayment, bond: Asset): IssuerLeg[] {
  if (payment.transaction_successful === false) return [];
  let changes: BalanceChange[] = [];
  if (payment.type === "payment") changes = [{ ...payment, amount: payment.amount ?? "0" }];
  if (payment.type === "invoke_host_function") changes = payment.asset_balance_changes ?? [];
  const at = seconds(payment.created_at);
  return changes.filter((change) => is(bond, change.asset_code, change.asset_issuer)).flatMap(({ from, to, amount }): IssuerLeg[] => {
    const bonds = units(amount);
    // A contract that burns or mints names no other side.
    if (from && from !== bond.issuer && (to === bond.issuer || !to)) return [{ account: from, side: "sell", bonds, at }];
    if (to && to !== bond.issuer && (from === bond.issuer || !from)) return [{ account: to, side: "buy", bonds, at }];
    return [];
  });
}
