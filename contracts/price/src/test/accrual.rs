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
    accrual_at_1_h_rounds_down: HOUR => 10_000_041;
    accrual_at_12_h: 12 * HOUR => 10_000_500;
    accrual_at_24_h: 24 * HOUR => 10_001_000;
    accrual_at_72_h: 72 * HOUR => 10_003_000;
    accrual_at_96_h: 96 * HOUR => 10_004_000;
    accrual_one_second_before_the_cap: 168 * HOUR - 1 => 10_006_999;
    accrual_at_the_cap: 168 * HOUR => 10_007_000;
    accrual_one_second_after_the_cap: 168 * HOUR + 1 => 10_007_000;
    accrual_at_240_h_is_capped: 240 * HOUR => 10_007_000;
}

#[test]
fn accrual_never_exceeds_the_real_yield() {
    let s = Setup::new();
    for hours in [0, 1, 12, 24, 72, 96, 240] {
        s.at(hours * HOUR);
        assert!(s.client.nav_accrued() <= real_value(ONE, hours * HOUR));
    }
}

#[test]
fn accrual_restarts_from_a_new_report() {
    let s = Setup::new();
    s.at(24 * HOUR);
    let reporter = s.client.mock_all_auths();
    reporter.report_nav(&10_001_150, &(START + 24 * HOUR));
    assert_eq!(s.client.nav_accrued(), 10_001_150);
    s.at(48 * HOUR);
    // 10_001_150 * 1000 / 10^7 = 1000.115, rounded down.
    assert_eq!(s.client.nav_accrued(), 10_002_150);
}

#[test]
fn accrual_counts_from_the_report_time_not_from_when_it_arrived() {
    let s = Setup::new();
    s.at(24 * HOUR);
    let reporter = s.client.mock_all_auths();
    reporter.report_nav(&ONE, &(START + 12 * HOUR));
    assert_eq!(s.client.staleness_secs(), 12 * HOUR);
    assert_eq!(s.client.nav_accrued(), 10_000_500);
}

#[test]
fn accrual_does_not_overflow_at_the_largest_allowed_inputs() {
    let mut params = default_params();
    params.accrual_rate_per_day = MAX_ACCRUAL_RATE_PER_DAY;
    params.accrual_cap_secs = MAX_ACCRUAL_CAP_SECS;
    // 0.1% a day for 365 days is 36.5%.
    let expected = MAX_NAV + MAX_NAV * 365 / 1_000;
    assert_eq!(pricing::nav_accrued(MAX_NAV, u64::MAX, &params), expected);
}
