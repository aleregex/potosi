//! Pure pricing rules. Same inputs, same integers as `lib/potosi/pricing.ts`.
//!
//! Overflow: `params_valid` and `nav_valid` bound every configured input, so
//! only oracle prices can be absurd. Those go through checked math.

use soroban_sdk::Vec;

use crate::types::{DayRange, NavPoint, Params, ValueInForce};

pub const BPS: i128 = 10_000;
pub const DAY: u64 = 86_400;
pub const PRICE_DECIMALS: u32 = 7;
/// 1.0 with 7 decimals. Also the scale of `accrual_rate_per_day`.
pub const SCALE: i128 = 10_000_000;

pub const MAX_ORACLES: u32 = 10;
/// Sanity bound on the official value: 100 billion dollars per bond.
pub const MAX_NAV: i128 = 1_000_000_000_000_000_000;
/// `max_nav_jump_bps` holds over any period of this length.
pub const JUMP_WINDOW_SECS: u64 = DAY;

/// Time between proposing a change and its effect: 4 days to leave, a long
/// weekend included, after 1 day to notice. A constant, so no key shortens it.
pub const CHANGE_DELAY_SECS: u64 = 5 * DAY;

/// For how many days a value that was in force still counts against whoever
/// takes bonds out. A stolen reporter key takes nothing with values that are
/// put right before the ones from before the theft are forgotten: that leaves
/// some 12 days to notice it, `CHANGE_DELAY_SECS` to replace it, and as long
/// again as the theft lasted to walk the value back.
pub const MEMORY_DAYS: u64 = 30;

// Bounds no set of parameters can leave, whoever proposes it and however long
// it waits. Each one is explained in `docs/parameters.md`.

/// Never above the lowest close line the vault accepts.
pub const MAX_LTV_BPS: u32 = 9_000;
pub const MAX_PAUSE_SECS: u64 = 7 * DAY;
/// Below the lower one, honest sources would contradict the official value.
pub const MIN_DEVIATION_BPS: u32 = 25;
pub const MAX_DEVIATION_BPS: u32 = 100;
pub const MAX_ORACLE_RANGE_BPS: u32 = 500;
pub const MIN_ORACLE_AGE_SECS: u64 = 3_600;
pub const MAX_ORACLE_AGE_SECS: u64 = 2 * DAY;
/// One source sets a price only inside the bounds below.
pub const MIN_ORACLES: u32 = 1;
pub const MIN_NAV_JUMP_BPS: u32 = 10;
pub const MAX_NAV_JUMP_BPS: u32 = 200;
/// 0.02% per day, 2.5 times the default of 800.
pub const MAX_ACCRUAL_RATE_PER_DAY: i128 = 2_000;
pub const MAX_ACCRUAL_CAP_SECS: u64 = 14 * DAY;
/// The lower one is also what bounds the storage: with an hour between
/// reports, at most 25 values are kept.
pub const MIN_REPORT_GAP_SECS: u64 = 3_600;
pub const MAX_REPORT_GAP_SECS: u64 = DAY;

// On top of those, the bounds of a set that takes its price from one source:
// one failure can hide a fall there, so it lends less and moves slower.

pub const ONE_FEED_MAX_LTV_BPS: u32 = 7_000;
pub const ONE_FEED_MAX_PAUSE_SECS: u64 = 4 * DAY;
pub const ONE_FEED_MAX_DEVIATION_BPS: u32 = 50;
pub const ONE_FEED_MAX_ORACLE_AGE_SECS: u64 = DAY;
pub const ONE_FEED_MAX_NAV_JUMP_BPS: u32 = 50;

pub fn params_valid(p: &Params) -> bool {
    p.fresh_secs < p.aged_secs
        && p.aged_secs <= p.pause_secs
        && p.pause_secs <= MAX_PAUSE_SECS
        && p.ltv_aged_bps <= p.ltv_fresh_bps
        && p.ltv_fresh_bps <= MAX_LTV_BPS
        && (MIN_DEVIATION_BPS..=MAX_DEVIATION_BPS).contains(&p.max_deviation_bps)
        && (p.max_deviation_bps..=MAX_ORACLE_RANGE_BPS).contains(&p.oracle_range_bps)
        && (MIN_ORACLE_AGE_SECS..=MAX_ORACLE_AGE_SECS).contains(&p.oracle_max_age_secs)
        && (MIN_ORACLES..=MAX_ORACLES).contains(&p.min_oracles)
        && (MIN_NAV_JUMP_BPS..=MAX_NAV_JUMP_BPS).contains(&p.max_nav_jump_bps)
        && (0..=MAX_ACCRUAL_RATE_PER_DAY).contains(&p.accrual_rate_per_day)
        && p.accrual_cap_secs <= MAX_ACCRUAL_CAP_SECS
        && (MIN_REPORT_GAP_SECS..=MAX_REPORT_GAP_SECS).contains(&p.min_report_gap_secs)
        && (p.min_oracles > 1 || one_feed_valid(p))
}

/// The rest of the bounds when one source is enough. `ltv_aged_bps` is never
/// above `ltv_fresh_bps`.
fn one_feed_valid(p: &Params) -> bool {
    p.ltv_fresh_bps <= ONE_FEED_MAX_LTV_BPS
        && p.pause_secs <= ONE_FEED_MAX_PAUSE_SECS
        && p.max_deviation_bps <= ONE_FEED_MAX_DEVIATION_BPS
        && p.oracle_max_age_secs <= ONE_FEED_MAX_ORACLE_AGE_SECS
        && p.max_nav_jump_bps <= ONE_FEED_MAX_NAV_JUMP_BPS
}

/// Checks that hold for every data point, including the first one.
pub fn nav_valid(point: &NavPoint, now: u64) -> bool {
    point.nav > 0 && point.nav <= MAX_NAV && point.timestamp <= now
}

/// Whether enough time passed since the last report, both between the times the
/// two refer to and between their arrivals. The second one stops a pile of
/// reports dated along a past silence.
pub fn report_spaced(point: &NavPoint, last: &NavPoint, since: u64, now: u64, gap: u64) -> bool {
    point.timestamp - last.timestamp >= gap && now - since >= gap
}

/// Drops the values that were already replaced 24 hours ago. The one in force
/// at that moment stays, so there is always at least one.
pub fn prune(recent: &mut Vec<ValueInForce>, now: u64) {
    while recent
        .get(1)
        .is_some_and(|next| now - next.since >= JUMP_WINDOW_SECS)
    {
        recent.pop_front();
    }
}

/// Notes that the official value was between `low` and `high` until `now`, and
/// forgets the days that no longer count.
pub fn remember(days: &mut Vec<DayRange>, now: u64, low: i128, high: i128) {
    let day = now / DAY;
    while days.first().is_some_and(|oldest| !counts(&oldest, day)) {
        days.pop_front();
    }
    let mut today = DayRange { day, low, high };
    if let Some(last) = days.last().filter(|last| last.day == day) {
        today.low = low.min(last.low);
        today.high = high.max(last.high);
        days.pop_back();
    }
    days.push_back(today);
}

/// The lowest and the highest official value of the last `MEMORY_DAYS`, from
/// the days noted and the range the value in force has had until `now`.
pub fn remembered(days: &Vec<DayRange>, now: u64, low: i128, high: i128) -> (i128, i128) {
    let day = now / DAY;
    days.iter()
        .filter(|noted| counts(noted, day))
        .fold((low, high), |(low, high), noted| {
            (low.min(noted.low), high.max(noted.high))
        })
}

fn counts(noted: &DayRange, today: u64) -> bool {
    today - noted.day <= MEMORY_DAYS
}

/// Whether `nav` is within the limit of every value in force during the last 24
/// hours. So many small steps move the value no further than a single one.
pub fn nav_near_all(nav: i128, recent: &Vec<ValueInForce>, max_jump_bps: u32) -> bool {
    recent
        .iter()
        .all(|value| within_bps(nav, value.nav, max_jump_bps))
}

/// Whether `value` is at most `bps` away from `reference`, limit included.
/// Both must be positive. A gap too large to compute is not within anything.
pub fn within_bps(value: i128, reference: i128, bps: u32) -> bool {
    let gap = (value - reference).abs();
    match gap.checked_mul(BPS) {
        Some(scaled) => scaled <= reference * i128::from(bps),
        None => false,
    }
}

/// Mint limit in basis points for an official value `staleness` seconds old.
pub fn max_ltv_bps(staleness: u64, p: &Params) -> u32 {
    if staleness <= p.fresh_secs {
        return p.ltv_fresh_bps;
    }
    if staleness > p.pause_secs {
        return 0;
    }
    if staleness >= p.aged_secs {
        return p.ltv_aged_bps;
    }
    let range = u128::from(p.ltv_fresh_bps - p.ltv_aged_bps);
    let into = u128::from(staleness - p.fresh_secs);
    let span = u128::from(p.aged_secs - p.fresh_secs);
    // Rounded up, so the limit rounds down. At most `range`, so it fits u32.
    let drop = (range * into).div_ceil(span) as u32;
    p.ltv_fresh_bps - drop
}

/// Official value plus conservative accrual, rounded down and capped in time.
pub fn nav_accrued(nav: i128, elapsed: u64, p: &Params) -> i128 {
    nav_grown(nav, elapsed.min(p.accrual_cap_secs), p)
}

/// The same without the cap in time. Only for `exit_price`, where a higher
/// value favors the vault: the bond goes on growing when nobody reports.
pub fn nav_grown(nav: i128, elapsed: u64, p: &Params) -> i128 {
    nav + nav * p.accrual_rate_per_day * i128::from(elapsed) / (SCALE * i128::from(DAY))
}

/// Rescales an oracle price to 7 decimals, rounding down. None on overflow.
pub fn normalize(price: i128, decimals: u32) -> Option<i128> {
    if decimals <= PRICE_DECIMALS {
        price.checked_mul(10i128.pow(PRICE_DECIMALS - decimals))
    } else {
        Some(price / 10i128.checked_pow(decimals - PRICE_DECIMALS)?)
    }
}

/// Whether a normalized reading says a price at all: positive, and not dated
/// in the future.
pub fn is_price(price: i128, timestamp: u64, now: u64) -> bool {
    price > 0 && timestamp <= now
}

/// Whether `price` is closer to `anchor` than `other`. All three are positive.
pub fn nearer(price: i128, other: i128, anchor: i128) -> bool {
    (price - anchor).abs() < (other - anchor).abs()
}

/// Whether a normalized reading may enter the median. `anchor` is the accrual price.
pub fn reading_usable(price: i128, timestamp: u64, now: u64, anchor: i128, p: &Params) -> bool {
    is_price(price, timestamp, now)
        && now - timestamp <= p.oracle_max_age_secs
        && within_bps(price, anchor, p.oracle_range_bps)
}

/// What the vault pays with when it issues PTSI: the lower of the two, or None
/// when they are too far apart.
pub fn mint_price(accrued: i128, median: i128, max_deviation_bps: u32) -> Option<i128> {
    within_bps(median, accrued, max_deviation_bps).then_some(accrued.min(median))
}

/// What the vault charges when it gives bonds for PTSI: the higher of the
/// market and the highest official value remembered, or None when the market is
/// too far from the official value.
pub fn redeem_price(accrued: i128, highest: i128, upper: i128, deviation_bps: u32) -> Option<i128> {
    within_bps(upper, accrued, deviation_bps).then_some(highest.max(upper))
}

/// What it charges when nobody asks the market: the highest official value
/// remembered plus the largest gap the market may have, rounded up. So it is
/// never below `redeem_price`.
pub fn exit_price(highest: i128, max_deviation_bps: u32) -> i128 {
    let scaled = highest * (BPS + i128::from(max_deviation_bps));
    (scaled + BPS - 1) / BPS
}
