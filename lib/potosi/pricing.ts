/**
 * Pure pricing rules. This file is the executable specification of the
 * `price` contract: same inputs, same integers out.
 */
import { PotosiError } from "./errors";
import { DAY, RATE_SCALE, type Params } from "./params";
import { BPS, SCALE, mulDivCeil, mulDivFloor } from "./units";

/**
 * Mint limit, in basis points, for an official price that is `stalenessSecs` old.
 *
 *   up to 12 h          90%
 *   12 h to 72 h        straight line from 90% down to 80% (rounded down)
 *   72 h to 96 h        80%
 *   older than 96 h     0, new minting is paused
 */
export function maxLtvBps(stalenessSecs: number, params: Params): number {
  if (stalenessSecs < 0) throw new RangeError("staleness cannot be negative");
  if (stalenessSecs <= params.freshSecs) return params.ltvFreshBps;
  if (stalenessSecs > params.pauseSecs) return 0;
  if (stalenessSecs >= params.agedSecs) return params.ltvAgedBps;
  const drop = mulDivCeil(
    BigInt(params.ltvFreshBps - params.ltvAgedBps),
    BigInt(stalenessSecs - params.freshSecs),
    BigInt(params.agedSecs - params.freshSecs),
  );
  return params.ltvFreshBps - Number(drop);
}

/**
 * Last official value plus conservative accrual for the time elapsed.
 * Accrual is rounded down and stops growing at `accrualCapSecs`.
 */
export function navAccrued(nav: bigint, elapsedSecs: number, params: Params): bigint {
  if (elapsedSecs < 0) throw new RangeError("elapsed time cannot be negative");
  const counted = BigInt(Math.min(elapsedSecs, params.accrualCapSecs));
  return nav + mulDivFloor(nav, params.accrualRatePerDay * counted, RATE_SCALE * BigInt(DAY));
}

/** The same without the cap in time. */
const navGrown = (nav: bigint, elapsedSecs: number, params: Params): bigint =>
  navAccrued(nav, elapsedSecs, { ...params, accrualCapSecs: elapsedSecs });

/** An official value and when it came into force, which is when its report arrived. */
export interface ValueInForce {
  nav: bigint;
  since: number;
}

/** How far back `maxNavJumpBps` looks. */
const JUMP_WINDOW_SECS = DAY;

/** The values in force at some moment of the last 24 hours. `recent` is oldest first and never comes out empty. */
export function recentValues(recent: ValueInForce[], now: number): ValueInForce[] {
  return recent.filter((_, i) => i === recent.length - 1 || now - recent[i + 1].since < JUMP_WINDOW_SECS);
}

/** The first of `values` that is more than `maxJumpBps` away from `nav`, if any. */
export function tooFarFrom(nav: bigint, values: ValueInForce[], maxJumpBps: number): ValueInForce | undefined {
  return values.find((value) => {
    const gap = nav > value.nav ? nav - value.nav : value.nav - nav;
    return gap * BPS > value.nav * BigInt(maxJumpBps);
  });
}

/** For how many days a value that was in force still counts against whoever takes bonds out. */
export const MEMORY_DAYS = 30;

type Report = ValueInForce & { timestamp: number };

/** The official values of the last thirty days, each with when it ended. A value counts from the day it was replaced. */
function rememberedValues(reports: Report[], now: number): { nav: bigint; ended: number; timestamp: number; inForce: boolean }[] {
  const today = Math.floor(now / DAY);
  return reports
    .map(({ nav, timestamp }, i) => ({ nav, timestamp, ended: reports[i + 1]?.since ?? now, inForce: i + 1 === reports.length }))
    .filter(({ ended }) => today - Math.floor(ended / DAY) <= MEMORY_DAYS);
}

const highestOf = (values: bigint[]): bigint => values.reduce((highest, value) => (value > highest ? value : highest), 0n);

/**
 * The highest official value of the last thirty days, accrual included. `reports`
 * is oldest first. A value counts from the day it was replaced, with all it grew
 * until then, also in a silence longer than the accrual goes on for.
 */
export function highestOfficial(reports: Report[], now: number, params: Params): bigint {
  return highestOf(rememberedValues(reports, now).map(({ nav, timestamp, ended, inForce }) => (inForce ? navAccrued : navGrown)(nav, ended - timestamp, params)));
}

/**
 * What a bond costs in PTSI when no price source is asked: the highest official
 * value of the last thirty days plus the largest gap the market may have,
 * rounded up. Here the value in force grows for as long as nobody reports, so
 * it is never below `redeemPrice`. It always answers.
 */
export function exitPrice(reports: Report[], now: number, params: Params): bigint {
  const highest = highestOf(rememberedValues(reports, now).map(({ nav, timestamp, ended }) => navGrown(nav, ended - timestamp, params)));
  return mulDivCeil(highest, BPS + BigInt(params.maxDeviationBps), BPS);
}

/** The lowest official value of the last thirty days, with no accrual. `exit` measures a target's debt with it. */
export function floorPrice(reports: Report[], now: number): bigint {
  return rememberedValues(reports, now).reduce((lowest, { nav }) => (nav < lowest ? nav : lowest), reports[reports.length - 1].nav);
}

export type OracleStatus = "ok" | "stale" | "out_of_range" | "failed";

export interface OracleInput {
  name: string;
  /** null when the oracle call failed. */
  price: bigint | null;
  timestamp: number;
}

export interface OracleReading extends OracleInput {
  status: OracleStatus;
}

/** Marks each reading as usable or not. `anchor` is the accrual price. */
export function classifyOracles(
  inputs: OracleInput[],
  now: number,
  anchor: bigint,
  params: Params,
): OracleReading[] {
  return inputs.map((input) => {
    if (input.price === null || input.price <= 0n) return { ...input, status: "failed" as const };
    if (input.timestamp > now || now - input.timestamp > params.oracleMaxAgeSecs) {
      return { ...input, status: "stale" as const };
    }
    const gap = input.price > anchor ? input.price - anchor : anchor - input.price;
    if (gap * BPS > anchor * BigInt(params.oracleRangeBps)) {
      return { ...input, status: "out_of_range" as const };
    }
    return { ...input, status: "ok" as const };
  });
}

/**
 * The middle of the usable readings. With an odd count `lower` and `upper` are
 * the same one, the median. With an even count they are the two in the middle.
 */
export function oracleMiddle(readings: OracleReading[], params: Params): { lower: bigint; upper: bigint } {
  const valid = readings
    .filter((reading) => reading.status === "ok")
    .map((reading) => reading.price as bigint)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (valid.length < params.minOracles) throw new PotosiError("NotEnoughOracles");
  return { lower: valid[Math.floor((valid.length - 1) / 2)], upper: valid[Math.floor(valid.length / 2)] };
}

/** The lower middle reading, which is the conservative side for minting. */
export const oracleMedian = (readings: OracleReading[], params: Params): bigint => oracleMiddle(readings, params).lower;

function near(accrued: bigint, reading: bigint, params: Params): boolean {
  const gap = accrued > reading ? accrued - reading : reading - accrued;
  return gap * BPS <= accrued * BigInt(params.maxDeviationBps);
}

function requireNear(accrued: bigint, reading: bigint, params: Params): void {
  if (!near(accrued, reading, params)) throw new PotosiError("PriceDeviation");
}

/** What a bond counts for when dollars are issued: the lower of accrual and median. Fails when they are too far apart. */
export function mintPrice(accrued: bigint, median: bigint, params: Params): bigint {
  requireNear(accrued, median, params);
  return accrued < median ? accrued : median;
}

/**
 * What a bond costs in PTSI: the higher of the upper middle reading and the
 * highest official value remembered. Fails when the reading is too far from accrual.
 */
export function redeemPrice(accrued: bigint, highest: bigint, upper: bigint, params: Params): bigint {
  requireNear(accrued, upper, params);
  return highest > upper ? highest : upper;
}

/**
 * The newest reading has to agree with the official value as well, or older ones
 * would outvote the only source that shows a fall. Usable or not, but a price
 * and not dated in the future. Of several written at once, one has to agree.
 */
export function requireNewestNear(accrued: bigint, readings: OracleInput[], now: number, params: Params): void {
  const prices = readings.filter(({ price, timestamp }) => price !== null && price > 0n && timestamp <= now);
  const newest = Math.max(...prices.map(({ timestamp }) => timestamp));
  const last = prices.filter(({ timestamp }) => timestamp === newest);
  if (!last.some(({ price }) => near(accrued, price!, params))) throw new PotosiError("PriceDeviation");
}

/** Largest debt a position may hold: collateral x price x limit, rounded down. */
export function maxDebt(collateral: bigint, price: bigint, ltvBps: number): bigint {
  return mulDivFloor(collateral * price, BigInt(ltvBps), SCALE * BPS);
}

/**
 * Smallest collateral that still carries `debt`: the inverse of `maxDebt`,
 * rounded up so the vault is never left short.
 */
export function minCollateral(debt: bigint, price: bigint, ltvBps: number): bigint {
  return mulDivCeil(debt, SCALE * BPS, price * BigInt(ltvBps));
}

/** PTSI handed over for selling bonds to the vault, and the fee kept. */
export function sellQuote(bondAmount: bigint, price: bigint, params: Params): { out: bigint; fee: bigint } {
  const gross = mulDivFloor(bondAmount, price, SCALE);
  const out = mulDivFloor(bondAmount * price, BPS - BigInt(params.sellFeeBps), SCALE * BPS);
  return { out, fee: gross - out };
}

/**
 * Bonds handed over for redeeming PTSI. `gross` is what leaves its source,
 * `out` is what the redeemer receives, the difference stays in the reserve.
 */
export function redeemQuote(
  ptsiAmount: bigint,
  price: bigint,
  params: Params,
): { gross: bigint; out: bigint; fee: bigint } {
  const gross = mulDivFloor(ptsiAmount, SCALE, price);
  const out = mulDivFloor(gross, BPS - BigInt(params.redeemFeeBps), BPS);
  return { gross, out, fee: gross - out };
}
