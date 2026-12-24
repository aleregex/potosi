//! Pure pricing rules. Same inputs, same integers as `lib/potosi/pricing.ts`.
//!
//! Overflow: `params_valid` and `nav_valid` bound every configured input, so
//! only oracle prices can be absurd. Those go through checked math.

use soroban_sdk::Vec;

use crate::types::{NavPoint, Params, ValueInForce};

pub const BPS: i128 = 10_000;
pub const DAY: u64 = 86_400;
pub const PRICE_DECIMALS: u32 = 7;
/// 1.0 with 7 decimals. Also the scale of `accrual_rate_per_day`.
pub const SCALE: i128 = 10_000_000;

pub const MAX_ORACLES: u32 = 10;
/// Sanity bound on the official value: 100 billion dollars per bond.
pub const MAX_NAV: i128 = 1_000_000_000_000_000_000;
/// Sanity bound on accrual: 0.1% per day, 12.5 times the default of 800.
pub const MAX_ACCRUAL_RATE_PER_DAY: i128 = 10_000;
/// Sanity bound on `accrual_cap_secs`.
pub const MAX_ACCRUAL_CAP_SECS: u64 = 365 * DAY;
/// Bounds on `min_report_gap_secs`. The lower one is what bounds the storage:
/// with an hour between reports, at most 25 values are kept.
pub const MIN_REPORT_GAP_SECS: u64 = 3_600;
pub const MAX_REPORT_GAP_SECS: u64 = DAY;
/// `max_nav_jump_bps` holds over any period of this length.
pub const JUMP_WINDOW_SECS: u64 = DAY;

pub fn params_valid(p: &Params) -> bool {
    let max_bps = BPS as u32;
    p.fresh_secs < p.aged_secs
        && p.aged_secs <= p.pause_secs
        && p.ltv_aged_bps <= p.ltv_fresh_bps
        && p.ltv_fresh_bps <= max_bps
        && p.max_deviation_bps <= max_bps
        && p.oracle_range_bps <= max_bps
        && p.max_nav_jump_bps <= max_bps
        && (0..=MAX_ACCRUAL_RATE_PER_DAY).contains(&p.accrual_rate_per_day)
        && p.accrual_cap_secs <= MAX_ACCRUAL_CAP_SECS
        && (1..=MAX_ORACLES).contains(&p.min_oracles)
        && (MIN_REPORT_GAP_SECS..=MAX_REPORT_GAP_SECS).contains(&p.min_report_gap_secs)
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
    let counted = i128::from(elapsed.min(p.accrual_cap_secs));
    nav + nav * p.accrual_rate_per_day * counted / (SCALE * i128::from(DAY))
}

/// Rescales an oracle price to 7 decimals, rounding down. None on overflow.
pub fn normalize(price: i128, decimals: u32) -> Option<i128> {
    if decimals <= PRICE_DECIMALS {
        price.checked_mul(10i128.pow(PRICE_DECIMALS - decimals))
    } else {
        Some(price / 10i128.checked_pow(decimals - PRICE_DECIMALS)?)
    }
}

/// Whether a normalized reading may enter the median. `anchor` is the accrual price.
pub fn reading_usable(price: i128, timestamp: u64, now: u64, anchor: i128, p: &Params) -> bool {
    price > 0
        && timestamp <= now
        && now - timestamp <= p.oracle_max_age_secs
        && within_bps(price, anchor, p.oracle_range_bps)
}

/// The lower of the two, or None when they are too far apart.
pub fn mint_price(accrued: i128, median: i128, max_deviation_bps: u32) -> Option<i128> {
    within_bps(median, accrued, max_deviation_bps).then_some(accrued.min(median))
}
