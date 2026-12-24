use super::*;
use crate::pricing;

macro_rules! limits {
    ($($name:ident: $age:expr => $expected:expr;)*) => {$(
        #[test]
        fn $name() {
            let s = Setup::new();
            s.at($age);
            assert_eq!(s.client.staleness_secs(), $age);
            assert_eq!(s.client.max_ltv_bps(), $expected);
        }
    )*};
}

limits! {
    limit_at_0_s: 0 => 9_000;
    limit_at_1_s: 1 => 9_000;
    limit_one_second_before_12_h: 12 * HOUR - 1 => 9_000;
    limit_at_12_h: 12 * HOUR => 9_000;
    limit_one_second_after_12_h: 12 * HOUR + 1 => 8_999;
    limit_at_42_h: 42 * HOUR => 8_500;
    limit_one_second_before_72_h: 72 * HOUR - 1 => 8_000;
    limit_at_72_h: 72 * HOUR => 8_000;
    limit_one_second_after_72_h: 72 * HOUR + 1 => 8_000;
    limit_one_second_before_96_h: 96 * HOUR - 1 => 8_000;
    limit_at_96_h: 96 * HOUR => 8_000;
    limit_one_second_after_96_h: 96 * HOUR + 1 => 0;
    limit_at_97_h: 97 * HOUR => 0;
    limit_at_240_h: 240 * HOUR => 0;
}

#[test]
fn limit_never_rises_as_the_data_ages() {
    let params = default_params();
    let mut previous = pricing::max_ltv_bps(0, &params);
    for age in (0..=100 * HOUR).step_by(61) {
        let current = pricing::max_ltv_bps(age, &params);
        assert!(current <= previous, "rose at {age} s");
        previous = current;
    }
}

#[test]
fn limit_follows_changed_parameters() {
    let s = Setup::new();
    s.tune(|p| {
        p.fresh_secs = 10;
        p.aged_secs = 20;
        p.pause_secs = 20;
        p.ltv_fresh_bps = 7_000;
        p.ltv_aged_bps = 6_000;
    });
    for (age, expected) in [(10, 7_000), (11, 6_900), (19, 6_100), (20, 6_000), (21, 0)] {
        s.at(age);
        assert_eq!(s.client.max_ltv_bps(), expected);
    }
}

#[test]
fn limit_recovers_after_a_fresh_report() {
    let s = Setup::new();
    s.at(97 * HOUR);
    assert_eq!(s.client.max_ltv_bps(), 0);
    let reporter = s.client.mock_all_auths();
    reporter.report_nav(&10_004_600, &(START + 97 * HOUR));
    assert_eq!(s.client.max_ltv_bps(), 9_000);
}
