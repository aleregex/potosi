use super::*;
use crate::pricing::{self, MAX_ACCRUAL_CAP_SECS, MAX_ACCRUAL_RATE_PER_DAY, MAX_NAV};

macro_rules! accrues {
    ($($name:ident: $elapsed:expr => $expected:expr;)*) => {$(
        #[test]
        fn $name() {
            let s = Setup::new();
            s.at($elapsed);
            assert_eq!(s.client.nav_accrued(), $expected);
        }
    )*};
}

accrues! {
    accrual_at_0_h: 0 => 10_000_000;
    accrual_at_1_h_rounds_down: HOUR => 10_000_033;
    accrual_at_12_h: 12 * HOUR => 10_000_400;
    accrual_at_24_h: 24 * HOUR => 10_000_800;
    accrual_at_72_h: 72 * HOUR => 10_002_400;
    accrual_at_96_h: 96 * HOUR => 10_003_200;
    accrual_one_second_before_the_cap: 168 * HOUR - 1 => 10_005_599;
    accrual_at_the_cap: 168 * HOUR => 10_005_600;
    accrual_one_second_after_the_cap: 168 * HOUR + 1 => 10_005_600;
    accrual_at_240_h_is_capped: 240 * HOUR => 10_005_600;
}

/// This holds because the assumed yield is above the contract's rate. What a
/// real bond did is the next test.
#[test]
fn accrual_stays_under_an_assumed_yield() {
    let s = Setup::new();
    for hours in [0, 1, 12, 24, 72, 96, 240] {
        s.at(hours * HOUR);
        assert!(s.client.nav_accrued() <= assumed_value(ONE, hours * HOUR));
    }
}

/// The accrual price just before each of the `cases` updates of USTRY that the
/// history holds, against the value that arrived: how many times it was above it,
/// and by how much at most, in thousandths of a basis point rounded up.
fn replay(cases: u32) -> (usize, i128) {
    let history = report_limits::real_history();
    assert_eq!(history.len(), cases as usize + 1);
    let params = default_params();
    let above = history.windows(2).filter_map(|pair| {
        let [from, to] = [&pair[0], &pair[1]];
        let accrued = pricing::nav_accrued(from.nav, to.written_at - from.time, &params);
        let gap = accrued - to.nav;
        (gap > 0).then(|| (gap * 10_000_000 + to.nav - 1) / to.nav)
    });
    let above: std::vec::Vec<i128> = above.collect();
    (above.len(), above.into_iter().max().unwrap_or(0))
}

/// Over the recorded history of USTRY, a real bond, the accrual price was above
/// the next official value in 82 of 643 updates, by at most 1.816 basis points.
#[test]
fn accrual_against_the_real_history() {
    assert_eq!(replay(643), (82, 1_816));
}

#[test]
fn accrual_restarts_from_a_new_report() {
    let s = Setup::new();
    s.at(24 * HOUR);
    let reporter = s.client.mock_all_auths();
    reporter.report_nav(&10_001_150, &(START + 24 * HOUR));
    assert_eq!(s.client.nav_accrued(), 10_001_150);
    s.at(48 * HOUR);
    // 10_001_150 * 800 / 10^7 = 800.092, rounded down.
    assert_eq!(s.client.nav_accrued(), 10_001_950);
}

#[test]
fn accrual_counts_from_the_report_time_not_from_when_it_arrived() {
    let s = Setup::new();
    s.at(24 * HOUR);
    let reporter = s.client.mock_all_auths();
    reporter.report_nav(&ONE, &(START + 12 * HOUR));
    assert_eq!(s.client.staleness_secs(), 12 * HOUR);
    assert_eq!(s.client.nav_accrued(), 10_000_400);
}

#[test]
fn accrual_does_not_overflow_at_the_largest_allowed_inputs() {
    let mut params = default_params();
    params.accrual_rate_per_day = MAX_ACCRUAL_RATE_PER_DAY;
    params.accrual_cap_secs = MAX_ACCRUAL_CAP_SECS;
    // 0.02% a day for 14 days is 0.28%.
    let expected = MAX_NAV + MAX_NAV * 28 / 10_000;
    assert_eq!(pricing::nav_accrued(MAX_NAV, u64::MAX, &params), expected);
}
