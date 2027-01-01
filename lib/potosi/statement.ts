/**
 * The visitor's account as the first screens state it: worked out from the
 * client's readings with the rules of pricing.ts. Pure, no network.
 */
import type { Activity } from "./activity";
import type { Accrual, Balances, Position, PositionState, PriceInfo, Standing, ValueHistory } from "./client";
import type { Desk } from "./desk";
import { DAY, DEFAULT_PARAMS } from "./params";
import { maxDebt, navAccrued } from "./pricing";
import { BPS, SCALE, mulDivFloor } from "./units";

/** Bonds a test wallet starts with. */
export const TEST_WALLET_BONDS = 1_000n * SCALE;

/** The most test bonds the faucet gives to one account in all, here and on testnet. */
export const TEST_BONDS_CAP = 10_000n * SCALE;

/** Whether the faucet still has `amount` for an account whose operations are these. Bonds it got before the network's memory begins are not known: then the faucet itself refuses. */
export const testBondsLeft = (operations: readonly Activity[], amount: bigint): boolean =>
  operations.reduce((sum, { kind, amount: given }) => (kind === "faucet" ? sum + (given ?? 0n) : sum), 0n) + amount <= TEST_BONDS_CAP;

/** What the vault charges on dollars that are taken or given back: contracts/vault has no fee and no interest there. */
export const COST_OF_DOLLARS = 0n;

const grown = (nav: bigint, secs: number, { ratePerDay, capSecs }: Accrual) =>
  navAccrued(nav, Math.max(0, secs), { ...DEFAULT_PARAMS, accrualRatePerDay: ratePerDay, accrualCapSecs: capSecs });

/** What some bonds are worth in dollars. */
export const worthOf = (bonds: bigint, { navAccrued: value }: PriceInfo): bigint => worth(bonds, value);

const worth = (bonds: bigint, price: bigint) => mulDivFloor(bonds, price, SCALE);

export interface Statement {
  /** Every bond of the visitor, in the wallet or kept in Potosí. */
  bonds: bigint;
  /** What they are worth in dollars. */
  value: bigint;
  /** The bonds in the wallet, which can be deposited. */
  wallet: bigint;
  /** The bonds that are kept in Potosí, and their worth. */
  kept: bigint;
  keptValue: bigint;
  /** What they earned since 00:00 UTC. */
  earnedToday: bigint;
  /** The most that may be owed against all of them. */
  limit: bigint;
  owed: bigint;
  /** What the bonds are worth less what is owed against them. Never under zero. */
  net: bigint;
  /** Everything together: what the bonds are worth and the dollars in the wallet, less what is owed. Under zero when more is owed than there is. */
  have: bigint;
  available: bigint;
  /** The part of `available` that the kept bonds allow by themselves, with no deposit. */
  ready: bigint;
  /** How much of the limit is used, from 0 to 1. */
  usedShare: number;
  /** The most that can be given back now: what is owed, or the dollars in the wallet when they are fewer. */
  returnable: bigint;
}

export function statementOf({ balances, position, standing }: { balances: Balances; position: Position; standing?: Standing | null }, price: PriceInfo): Statement {
  const bonds = balances.bond + position.collateral;
  const owed = position.debt;
  const allowed = (amount: bigint) => (price.mintPrice === null || position.state !== "active" ? 0n : maxDebt(amount, price.mintPrice, price.maxLtvBps));
  const room = (most: bigint) => (most > owed ? most - owed : 0n);
  const limit = allowed(bonds);
  // The vault's caps, where they are small: `standing` was read with the debt it names, and this may be the account after one more step.
  const capped = (amount: bigint) => {
    if (!standing) return amount;
    const left = standing.room + standing.account.used - owed;
    return left < amount ? (left > 0n ? left : 0n) : amount;
  };
  const value = worth(bonds, price.navAccrued);
  return {
    bonds,
    value,
    wallet: balances.bond,
    kept: position.collateral,
    keptValue: worth(position.collateral, price.navAccrued),
    earnedToday: worth(bonds, earnedPerBondToday(price)),
    limit,
    owed,
    net: value > owed ? value - owed : 0n,
    have: value + balances.ptsi - owed,
    available: capped(room(limit)),
    ready: room(allowed(position.collateral)),
    usedShare: limit === 0n ? (owed > 0n ? 1 : 0) : Math.min(1, Number((owed * BPS) / limit) / Number(BPS)),
    returnable: owed < balances.ptsi ? owed : balances.ptsi,
  };
}

/** Everything together where the wallet also holds the desk's test USDC: each one counts as one dollar. */
export const haveWithUsdc = ({ have }: Pick<Statement, "have">, usdc: bigint): bigint => have + usdc;

/** The test USDC of the wallet that the desk read, or nothing where there is no desk. */
export const usdcOf = (desk: Desk | null): bigint => (desk?.available ? desk.usdc : 0n);

/** How an account with no bonds gets its first ones: test USDC from its faucet, then bonds bought with it, or free test bonds where nobody sells any. */
export type FirstStep = "usdc" | "buy" | "testBonds";

/**
 * The first step of an account, or null when it has bonds already or there is
 * nowhere to get any. `desk` is null where nobody sells bonds; `faucetLeft`
 * says whether the bond's own faucet still gives this account some. A desk
 * that sold everything is not a way, so the faucet stands in for it.
 */
export function firstStep({ bonds }: Pick<Statement, "bonds">, desk: Desk | null, faucetLeft: boolean): FirstStep | null {
  if (bonds > 0n) return null;
  if (desk?.available && desk.stock > 0n) return desk.usdc === 0n ? "usdc" : "buy";
  return faucetLeft ? "testBonds" : null;
}

/** The account as it will be once `amount` moved, for the lines over a button. Nothing here is sent. */
export function accountAfter<T extends { balances: Balances; position: Position }>(account: T, kind: "deposit" | "withdraw" | "mint" | "repay" | "send", amount: bigint): T {
  const { balances, position } = account;
  const [bonds, dollars] = kind === "deposit" ? [amount, 0n] : kind === "withdraw" ? [-amount, 0n] : kind === "mint" ? [0n, amount] : [0n, -amount];
  // What is sent leaves the wallet, and what is owed stays.
  if (kind === "send") return { ...account, balances: { ...balances, ptsi: balances.ptsi - amount } };
  return {
    ...account,
    balances: { bond: balances.bond - bonds, ptsi: balances.ptsi + dollars },
    position: { ...position, collateral: position.collateral + bonds, debt: position.debt + dollars },
  };
}

/** A difference under one cent is not one that the screens show. */
const CENT = SCALE / 100n;

/** Which of the few things that can be true of an account is true now, to say it in words. */
export type Situation = "noBonds" | "canTake" | "blocked" | "owing" | "owingFull" | "owingPaused";

export function situationOf({ bonds, owed, limit, available }: Statement): Situation {
  if (owed > 0n) {
    if (available >= CENT) return "owing";
    return limit === 0n && bonds > 0n ? "owingPaused" : "owingFull";
  }
  if (bonds === 0n) return "noBonds";
  return available >= CENT ? "canTake" : "blocked";
}

/** The four things an account can do, in the order in which they make sense. */
export const ACCOUNT_ACTIONS = ["deposit", "get", "giveBack", "withdraw"] as const;
export type AccountAction = (typeof ACCOUNT_ACTIONS)[number];

/** Why an action cannot be done yet: what has to be there or happen first. */
export type Missing = "stopped" | "bonds" | "allDeposited" | "deposit" | "allTaken" | "price" | "dollars" | "dollarsInWallet" | "giveBack" | "halted";

/**
 * For each action, what is missing for it, or null when it can be done now.
 * `withdrawable` is what `offeredToWithdraw` gives: a debt keeps some of the
 * bonds, and often not all.
 */
export function missingFor(statement: Statement, state: PositionState, withdrawable: bigint): Record<AccountAction, Missing | null> {
  const { bonds, wallet, kept, limit, owed, available, returnable } = statement;
  // The issuer of the bonds can stop an account. Giving dollars back still works then.
  const stopped = state === "active" ? null : "stopped";
  const deposit = wallet > 0n ? null : kept > 0n ? "allDeposited" : "bonds";
  const get = available >= CENT ? null : bonds === 0n ? "deposit" : limit === 0n ? "price" : "allTaken";
  return {
    deposit: stopped ?? deposit,
    get: stopped ?? get,
    giveBack: owed === 0n ? "dollars" : returnable === 0n ? "dollarsInWallet" : null,
    withdraw: stopped ?? (kept === 0n ? "deposit" : withdrawable > 0n ? null : owed > 0n ? "giveBack" : "halted"),
  };
}

/** The action that comes next: the one furthest along that the account is ready for. null when none can be done. */
export function nextAction({ owed, kept }: Statement, missing: Record<AccountAction, Missing | null>): AccountAction | null {
  const order: AccountAction[] = owed > 0n ? ["giveBack", "get", "deposit"] : kept > 0n ? ["get", "withdraw", "deposit"] : ["deposit"];
  return order.find((action) => missing[action] === null) ?? null;
}

/** The account a test wallet starts with, before anything is taken: the example of the earnings page. */
export const exampleStatement = (price: PriceInfo): Statement =>
  statementOf(
    { balances: { bond: TEST_WALLET_BONDS, ptsi: 0n }, position: { collateral: 0n, debt: 0n, state: "active" } },
    price,
  );

/** Accrual of one bond since 00:00 UTC, at the rule in force. */
function earnedPerBondToday({ now, nav, navTimestamp, accrual }: PriceInfo): bigint {
  const midnight = Math.floor(now / DAY) * DAY;
  // A value reported today is taken as the day's: the rule grows it from midnight.
  const from = Math.min(midnight, navTimestamp);
  const until = navTimestamp > midnight ? now - midnight + from : now;
  return grown(nav, until - from, accrual) - grown(nav, midnight - from, accrual);
}

/** What one bond was worth at `time`, or null before the first value the history has. */
export function valueAt({ values }: ValueHistory, accrual: Accrual, time: number): bigint | null {
  const inForce = values.filter(({ since }) => since <= time).at(-1);
  return inForce ? grown(inForce.nav, time - inForce.timestamp, accrual) : null;
}

export interface SeriesPoint {
  time: number;
  value: bigint;
}

/**
 * The value of `bonds` over the last `days`, or since the history begins when
 * that is later: one point at each end, and two where a report changed it.
 */
export function valueSeries(history: ValueHistory, accrual: Accrual, bonds: bigint, days: number): SeriesPoint[] {
  const { values, now } = history;
  return seriesBetween(history, accrual, bonds, Math.max(now - days * DAY, values[0].since), now);
}

/** The same between two moments, the first of them not before the history begins. */
export function seriesBetween({ values }: Pick<ValueHistory, "values">, accrual: Accrual, bonds: bigint, start: number, end: number): SeriesPoint[] {
  const point = (time: number, reported: number): SeriesPoint => {
    const { nav, timestamp } = values[reported];
    return { time, value: worth(bonds, grown(nav, time - timestamp, accrual)) };
  };
  const points: SeriesPoint[] = [];
  values.forEach(({ since, timestamp }, index) => {
    const from = Math.max(start, since);
    const to = Math.min(end, values[index + 1]?.since ?? end);
    if (to < from || (to === from && index < values.length - 1)) return;
    points.push(point(from, index));
    // Growth stops after the cap, and the line has to bend there.
    const stops = timestamp + accrual.capSecs;
    if (stops > from && stops < to) points.push(point(stops, index));
    if (to > from) points.push(point(to, index));
  });
  return points;
}

export type Span = { unit: "days" | "hours"; count: number } | null;

/** How long the series really covers, in whole days or hours. null under an hour. */
export function spanOf(series: SeriesPoint[]): Span {
  const secs = series.length === 0 ? 0 : series[series.length - 1].time - series[0].time;
  if (secs >= DAY) return { unit: "days", count: Math.floor(secs / DAY) };
  if (secs >= 3_600) return { unit: "hours", count: Math.floor(secs / 3_600) };
  return null;
}

/** What the value grows in `days` at the rule's rate. */
export const growthOver = (value: bigint, { ratePerDay }: Accrual, days: number): bigint => mulDivFloor(value, ratePerDay * BigInt(days), SCALE);

/**
 * The series as points of a drawing `width` by `height`, with `margin` left
 * above and below. The height stands for `least` or more, so that a small
 * change is not drawn as a large one.
 */
export function chartPoints(series: SeriesPoint[], width: number, height: number, margin: number, least = 1n): Array<[number, number]> {
  if (series.length === 0) return [];
  const values = series.map(({ value }) => value);
  const low = values.reduce((a, b) => (a < b ? a : b));
  const high = values.reduce((a, b) => (a > b ? a : b));
  const range = high - low > least ? high - low : least;
  const first = series[0].time;
  const secs = Math.max(1, series[series.length - 1].time - first);
  return series.map(({ time, value }) => {
    const share = Number(((value - low) * 10_000n) / range) / 10_000;
    const x = series.length === 1 ? width : ((time - first) / secs) * width;
    return [Math.round(x * 100) / 100, Math.round((height - margin - share * (height - 2 * margin)) * 100) / 100];
  });
}

/**
 * What the kept bonds gained since each was put in. `operations` is the
 * account's own list, newest first. null when it does not explain `kept`, which
 * happens once the network has forgotten when they were put in.
 */
export function earnedWhileKept(operations: readonly Activity[], kept: bigint, history: ValueHistory, accrual: Accrual): bigint | null {
  const lastOut = operations.findIndex(({ kind }) => kind === "withdraw");
  const since = (lastOut === -1 ? operations : operations.slice(0, lastOut)).filter(({ kind }) => kind === "deposit" || kind === "agent_topup");
  if (kept === 0n || since.reduce((sum, { amount }) => sum + (amount ?? 0n), 0n) !== kept) return null;
  const last = history.values[history.values.length - 1];
  let earned = 0n;
  for (const { amount, time } of since) {
    const then = valueAt(history, accrual, time);
    if (then === null) return null;
    const gain = grown(last.nav, history.now - last.timestamp, accrual) - then;
    earned += ((amount ?? 0n) * gain) / SCALE;
  }
  return earned;
}

const ON_THE_PATH: readonly string[] = ["deposit", "mint", "repay", "withdraw"];

/**
 * What the last visit to the counter did, oldest first: from the bonds put in
 * for the last dollars taken until now. `operations` is newest first. Empty
 * when no dollars were taken.
 */
export function pathOperations(operations: readonly Activity[]): Activity[] {
  const taken = operations.findIndex(({ kind }) => kind === "mint");
  if (taken === -1) return [];
  const opened = operations.findIndex(({ kind }, index) => index > taken && kind === "deposit");
  return operations
    .slice(0, (opened === -1 ? taken : opened) + 1)
    .filter(({ kind }) => ON_THE_PATH.includes(kind))
    .reverse();
}

/** Three round amounts under the limit and the limit itself in whole dollars. */
export function quickChoices(available: bigint): bigint[] {
  const most = available / SCALE;
  if (most === 0n) return [];
  const step = 10n ** BigInt(most.toString().length - 1);
  return [...[1n, 3n, 5n].map((times) => times * step).filter((amount) => amount < most), most].map((amount) => amount * SCALE);
}

/** What to ask for to be refused: the room there is plus a tenth of it, in whole dollars. */
export function tooMuch(available: bigint): bigint {
  const asked = (available * 11n + 5n * SCALE) / (10n * SCALE);
  return (asked * SCALE > available ? asked : asked + 1n) * SCALE;
}
