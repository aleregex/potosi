import { SCALE } from "./units";

export const HOUR = 3600;
export const DAY = 24 * HOUR;

/**
 * Protocol parameters. The mock and the contracts read the same values.
 * The reasoning behind each number lives in docs/parameters.md.
 */
export interface Params {
  /** Mint limit while the official price is at most `freshSecs` old. */
  ltvFreshBps: number;
  /** Mint limit once the official price is `agedSecs` old. */
  ltvAgedBps: number;
  freshSecs: number;
  agedSecs: number;
  /** Past this age new minting is paused. */
  pauseSecs: number;
  sellFeeBps: number;
  redeemFeeBps: number;
  /** `redeem_from` may only name a position whose debt is above this share of its collateral value. */
  redeemFromMinLtvBps: number;
  /**
   * The close line: the vault's `close` only acts on a position whose debt is above
   * this share of its collateral value, whatever the age of the official price.
   */
  closeLtvBps: number;
  /** `close` also waits until this long after the debt was reported to be over the line. */
  closeDelaySecs: number;
  /** Largest allowed gap between the accrual price and the middle of the oracles, for new dollars and for redemptions. */
  maxDeviationBps: number;
  /**
   * Accrual per day, per unit of official value, with 7 decimals.
   * Below what a real tokenized Treasury bond, USTRY, grew on average from May to
   * December 2026: 0.0000827 per day, measured in docs/accrual.md.
   */
  accrualRatePerDay: bigint;
  /** Accrual stops growing after this much time without an official price. */
  accrualCapSecs: number;
  /** An oracle reading older than this is dropped. */
  oracleMaxAgeSecs: number;
  /** An oracle reading further than this from the accrual price is dropped. */
  oracleRangeBps: number;
  /** Fewer valid readings than this and there is no median. With 1 the contract accepts only tighter rules: `ONE_FEED_PARAMS`. */
  minOracles: number;
  /** How far a new official price may be from any that was in force during the last 24 hours. */
  maxNavJumpBps: number;
  /** Least time between two official prices: between their own times, and between their arrivals. */
  minReportGapSecs: number;
}

export const DEFAULT_PARAMS: Params = {
  ltvFreshBps: 9000,
  ltvAgedBps: 8000,
  freshSecs: 12 * HOUR,
  agedSecs: 72 * HOUR,
  pauseSecs: 96 * HOUR,
  sellFeeBps: 20,
  redeemFeeBps: 10,
  redeemFromMinLtvBps: 8_000,
  closeLtvBps: 9_200,
  closeDelaySecs: DAY,
  maxDeviationBps: 50,
  accrualRatePerDay: 800n, // 0.0000800 per day, about 2.92% a year
  accrualCapSecs: 7 * DAY,
  oracleMaxAgeSecs: 12 * HOUR, // docs/freshness.md
  oracleRangeBps: 500,
  minOracles: 2,
  maxNavJumpBps: 100,
  minReportGapSecs: HOUR,
};

/**
 * For a bond that one feed quotes: it lends less, and its official value moves
 * slower. They are also the most that the price contract accepts with one
 * source, except the age of a reading. Why: docs/parameters.md. No vault of
 * the app uses them.
 */
export const ONE_FEED_PARAMS: Params = {
  ...DEFAULT_PARAMS,
  ltvFreshBps: 7000,
  ltvAgedBps: 6000,
  minOracles: 1,
  maxNavJumpBps: 50,
};

/**
 * What the contracts on testnet run today: the defaults, since the release in
 * docs/release.md is deployed. A source that moves on before the contracts do
 * gives them values of their own here.
 */
export const LIVE_PARAMS: Params = DEFAULT_PARAMS;

/**
 * For how long the vault on testnet still counts a report over the close line
 * once the loan can be closed. null: until something clears it. The vault of
 * the next release in docs/release.md has 2 days, and deploying it changes this.
 */
export const LIVE_REPORT_LIFE_SECS: number | null = null;

/** Rate scale for `accrualRatePerDay`. */
export const RATE_SCALE = SCALE;
