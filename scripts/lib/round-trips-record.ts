/**
 * The record of `pnpm market:round-trips`, docs/evidence/market-round-trips.json,
 * and what docs/market.md and README.md show of it. The record holds every order
 * of each account that bought a bond back, so its results can be worked out
 * again without a network. Pure.
 */
import { StrKey } from "@stellar/stellar-sdk";
import type { MarketAssets } from "./market-assets.ts";
import { units } from "./market.ts";
import { grouped, longDate } from "./readme.ts";
import { notCounted, roundTrips, RULES, summary, type AccountOrders, type Asset, type Order, type Row } from "./round-trips.ts";

export const ROUND_TRIPS_FILE = "docs/evidence/market-round-trips.json";

export interface AssetRound {
  code: string;
  issuer: string;
  /** Dollars per bond, from the record of the assets. It only sets the smallest size of what goes to the issuer. */
  price: number;
  /** Whether anything could trade it: a trade in the period, or an offer, a pool or a contract that holds it now. Without one, no account is read. */
  market: boolean;
  /** Trades against USDC on Stellar's exchange and in the network's own pools. */
  trades: number;
  /** Accounts that can hold it. */
  holders: number;
  /** Those and the ones that traded it. */
  seen: number;
  /** Accounts left out, each for the first reason that held: traded under the smallest size and cannot hold the bond now, too many orders, too many payments, arbitrage. */
  leftOut: { small: number; often: number; busy: number; arbitrage: number };
  /** Of the rest: accounts that sold for dollars, their sales, and what they got. */
  sellers: number;
  sales: number;
  soldDollars: number;
  /** The accounts that bought back, whether it counts or not, with all their orders. */
  accounts: AccountOrders[];
  /** Accounts that sent bonds to the issuer, and those that received them again. */
  withIssuer: { sentBack: number; returned: AccountOrders[] };
}

export interface RoundTripsRecord {
  readAt: string;
  period: { fromLedger: number; toLedger: number; from: string; to: string };
  rules: typeof RULES;
  assets: AssetRound[];
}

/** Every asset of the market record that the vault could hold. A contract token has no issuer account, and the vault takes none of those. */
export const wanted = ({ ringTwo }: Pick<MarketAssets, "ringTwo">): (Asset & { price: number })[] =>
  ringTwo.assets.flatMap(({ code, token, verdict, price }) => (verdict !== "not-possible" && "issuer" in token ? [{ code, issuer: token.issuer, price: Number(price.value) }] : []));


const amount = (value: bigint) => `${value / 10n ** 7n}.${String(value % 10n ** 7n).padStart(7, "0")}`;

type SavedOrder = Omit<Order, "bonds" | "usdc"> & { bonds: string; usdc: string };
type Saved<T> = T extends Order ? SavedOrder : T extends (infer U)[] ? Saved<U>[] : T extends object ? { [K in keyof T]: Saved<T[K]> } : T;
/** The file: the record with its amounts as text, and the results worked out from it. */
export type SavedRecord = Omit<Saved<RoundTripsRecord>, "assets"> & { assets: (Saved<AssetRound> & { results: Row[] })[] };

const eachOrder = <A, B>(list: { account: string; orders: A[] }[], turn: (order: A) => B) => list.map(({ account, orders }) => ({ account, orders: orders.map(turn) }));
const save = (list: AccountOrders[]) => eachOrder(list, (order): SavedOrder => ({ ...order, bonds: amount(order.bonds), usdc: amount(order.usdc) }));
const load = (list: { account: string; orders: SavedOrder[] }[]): AccountOrders[] => eachOrder(list, (order) => ({ ...order, bonds: units(order.bonds), usdc: units(order.usdc) }));

/** Rounded, so that the last digits of a division never make two equal records differ. */
const round = (value: number) => Math.round(value * 1e4) / 1e4;
export const results = (accounts: AccountOrders[]): Row[] =>
  summary(accounts).map((row) => ({ ...row, bonds: round(row.bonds), dollars: round(row.dollars), price: round(row.price), fees: round(row.fees), largestAccount: round(row.largestAccount) }));

export function toSaved(record: RoundTripsRecord): SavedRecord {
  return {
    ...record,
    assets: record.assets.map((asset) => ({
      ...asset,
      accounts: save(asset.accounts),
      withIssuer: { ...asset.withIssuer, returned: save(asset.withIssuer.returned) },
      results: results(asset.accounts),
    })),
  };
}

export const accountsOf = (asset: SavedRecord["assets"][number]) => load(asset.accounts);
export const returnedOf = (asset: SavedRecord["assets"][number]) => load(asset.withIssuer.returned);

const ledgerOf = (op: string) => Number(BigInt(op) >> 32n);

/** Why the record does not hold by itself. Empty when it does. `wanted`: the assets the vault could hold, by the record of the assets. */
export function recordProblems(record: SavedRecord, wanted: { code: string; issuer: string }[]): string[] {
  const problems: string[] = [];
  const names = (list: { code: string; issuer: string }[]) => list.map(({ code, issuer }) => `${code}:${issuer}`).sort().join(" ");
  if (JSON.stringify(record.rules) !== JSON.stringify(RULES)) problems.push("it was read with other rules than those of scripts/lib/round-trips.ts");
  if (names(record.assets) !== names(wanted)) problems.push("its assets are not the ones the vault could hold by docs/evidence/market-assets.json");
  const { fromLedger, toLedger, from, to } = record.period;
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (Math.abs(days - RULES.periodDays) > 0.01) problems.push(`it covers ${days.toFixed(1)} days and not ${RULES.periodDays}`);
  for (const asset of record.assets) {
    const say = (what: string) => problems.push(`${asset.code}: ${what}`);
    const { small, often, busy, arbitrage } = asset.leftOut;
    const read = asset.seen - small - often - busy - arbitrage;
    if (asset.sellers > read || asset.sellers > asset.sales) say("more accounts sold than were read");
    const accounts = accountsOf(asset);
    if (new Set(accounts.map(({ account }) => account)).size !== accounts.length) say("an account is there twice");
    for (const { account, orders } of accounts) {
      if (!StrKey.isValidEd25519PublicKey(account) || account === asset.issuer) say(`${account} is not a holder's account`);
      if (orders.length > RULES.maxOrders) say(`${account} has more than ${RULES.maxOrders} orders`);
      if (roundTrips(orders).length === 0) say(`${account} bought nothing back`);
      if (orders.some((order, index) => order.from > order.at || (index > 0 && order.from < orders[index - 1].at))) say(`the orders of ${account} are not in order of time`);
      if (orders.flatMap(({ ops }) => ops).some((op) => ledgerOf(op) < fromLedger || ledgerOf(op) > toLedger)) say(`${account} has an operation outside the period`);
    }
    const returners = accounts.filter(({ orders }) => roundTrips(orders).some(({ kind }) => kind === "counted")).length;
    if (returners > asset.sellers) say("more accounts bought back than sold");
    if (JSON.stringify(results(accounts)) !== JSON.stringify(asset.results)) say("its results are not what its orders give");
  }
  return problems;
}

/** Dollars, with cents under a thousand. */
export const money = (value: number) => {
  const digits = Math.abs(value) < 1_000 ? 2 : 0;
  return `${value < 0 ? "-" : ""}$${Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};
const bps = (cost: number, dollars: number) => (dollars === 0 ? "none" : `${((cost / dollars) * 10_000).toFixed(1)} bps`);
const many = (count: number, one: string) => `${grouped(count)} ${one}${count === 1 ? "" : "s"}`;
export const costOf = ({ price, fees }: Row) => price + fees;

/** The results, for a terminal. */
export function printed({ readAt, period, assets }: SavedRecord): string {
  const lines = [`read at ${readAt}, ledgers ${period.fromLedger} to ${period.toLedger} (${period.from} to ${period.to})`];
  for (const asset of assets) {
    const { returned, sentBack } = asset.withIssuer;
    lines.push(
      asset.market
        ? `${asset.code}: ${many(asset.trades, "trade")} against USDC; ${many(asset.sellers, "account")} left after the exclusions sold, ${money(asset.soldDollars)} in all`
        : `${asset.code}: nothing on the network trades it`,
    );
    for (const row of asset.market ? asset.results : []) {
      const cost = costOf(row);
      lines.push(
        `  within ${String(row.days).padStart(2)} days  ${many(row.accounts, "account")}, ${many(row.trips, "time")}, ${row.bonds.toFixed(2)} bonds, ${money(row.dollars)}, cost ${money(cost)} (${bps(cost, row.dollars)}), ${row.gained} with a gain`,
      );
    }
    lines.push(`  issuer          ${many(sentBack, "account")} sent bonds back, ${returned.length} of them received bonds again`);
  }
  return lines.join("\n");
}
