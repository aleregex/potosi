//! The bounds no set of parameters can leave, written out as numbers so that a
//! change in `pricing.rs` is noticed.

use super::*;
use proptest::prelude::*;

/// `params` with as many of the sources of `s` as they allow.
#[track_caller]
fn propose(s: &Setup, params: Params) -> Outcome<()> {
    let mut rules = s.rules();
    // The longest list that this many answers are most of.
    let most = (2 * params.min_oracles.min(10)).saturating_sub(1);
    rules.oracles = rules.oracles.slice(..most.clamp(1, rules.oracles.len()));
    rules.params = params;
    s.client.mock_all_auths().try_propose_rules(&rules)
}

/// Both ends of every bound come into force after the delay.
#[test]
fn a_proposal_accepts_the_bounds() {
    let s = Setup::with_prices(&[ONE; 10]);
    let highest = Params {
        ltv_fresh_bps: 9_000,
        ltv_aged_bps: 9_000,
        fresh_secs: 7 * DAY - 1,
        aged_secs: 7 * DAY,
        pause_secs: 7 * DAY,
        max_deviation_bps: 100,
        accrual_rate_per_day: 2_000,
        accrual_cap_secs: 14 * DAY,
        oracle_max_age_secs: 48 * HOUR,
        oracle_range_bps: 500,
        min_oracles: 10,
        max_nav_jump_bps: 200,
        min_report_gap_secs: DAY,
    };
    let lowest = Params {
        ltv_fresh_bps: 0,
        ltv_aged_bps: 0,
        fresh_secs: 0,
        aged_secs: 1,
        pause_secs: 1,
        max_deviation_bps: 25,
        accrual_rate_per_day: 0,
        accrual_cap_secs: 0,
        oracle_max_age_secs: HOUR,
        oracle_range_bps: 25,
        min_oracles: 2,
        max_nav_jump_bps: 10,
        min_report_gap_secs: HOUR,
    };
    for (i, params) in [highest, lowest].into_iter().enumerate() {
        assert_eq!(propose(&s, params.clone()), Ok(Ok(())), "set {i}");
        s.at((i as u64 + 1) * DELAY);
        assert_eq!(s.client.params(), params);
    }
}

#[test]
fn a_proposal_rejects_every_inconsistent_set() {
    let changes: [fn(&mut Params); 23] = [
        |p| p.fresh_secs = p.aged_secs,
        |p| p.fresh_secs = p.aged_secs + 1,
        |p| p.pause_secs = p.aged_secs - 1,
        |p| p.pause_secs = 7 * DAY + 1,
        |p| p.ltv_fresh_bps = 9_001,
        |p| p.ltv_fresh_bps = 10_001,
        |p| p.ltv_aged_bps = p.ltv_fresh_bps + 1,
        |p| p.max_deviation_bps = 24,
        |p| p.max_deviation_bps = 101,
        |p| p.oracle_range_bps = 501,
        |p| p.oracle_range_bps = p.max_deviation_bps - 1,
        |p| p.oracle_max_age_secs = HOUR - 1,
        |p| p.oracle_max_age_secs = 48 * HOUR + 1,
        |p| p.max_nav_jump_bps = 9,
        |p| p.max_nav_jump_bps = 201,
        |p| p.accrual_rate_per_day = -1,
        |p| p.accrual_rate_per_day = 2_001,
        |p| p.accrual_cap_secs = 14 * DAY + 1,
        |p| p.min_oracles = 0,
        |p| p.min_oracles = 1,
        |p| p.min_oracles = 11,
        |p| p.min_report_gap_secs = HOUR - 1,
        |p| p.min_report_gap_secs = DAY + 1,
    ];
    let s = Setup::new();
    for (i, change) in changes.iter().enumerate() {
        let mut params = default_params();
        change(&mut params);
        let outcome = propose(&s, params);
        assert!(outcome.is_err(), "set {i} was accepted");
        assert_rejected(outcome, Error::InvalidParams);
    }
    assert_eq!(s.client.pending_rules(), None);
    s.at(2 * DELAY);
    assert_eq!(s.client.params(), default_params());
}

/// The bounds again, on their own.
fn inside(p: &Params) -> bool {
    p.ltv_aged_bps <= p.ltv_fresh_bps
        && p.ltv_fresh_bps <= 9_000
        && p.fresh_secs < p.aged_secs
        && p.aged_secs <= p.pause_secs
        && p.pause_secs <= 604_800
        && p.max_deviation_bps >= 25
        && p.max_deviation_bps <= 100
        && p.oracle_range_bps >= p.max_deviation_bps
        && p.oracle_range_bps <= 500
        && p.oracle_max_age_secs >= 3_600
        && p.oracle_max_age_secs <= 172_800
        && p.min_oracles >= 1
        && p.min_oracles <= 10
        && (p.min_oracles >= 2
            || p.ltv_fresh_bps <= 7_000
                && p.pause_secs <= 345_600
                && p.max_deviation_bps <= 50
                && p.oracle_max_age_secs <= 86_400
                && p.max_nav_jump_bps <= 50)
        && p.max_nav_jump_bps >= 10
        && p.max_nav_jump_bps <= 200
        && p.accrual_rate_per_day >= 0
        && p.accrual_rate_per_day <= 2_000
        && p.accrual_cap_secs <= 1_209_600
        && p.min_report_gap_secs >= 3_600
        && p.min_report_gap_secs <= 86_400
}

/// The highest value of every bound that is tighter with one source.
fn one_feed_highest() -> Params {
    Params {
        ltv_fresh_bps: 7_000,
        ltv_aged_bps: 7_000,
        fresh_secs: 96 * HOUR - 1,
        aged_secs: 96 * HOUR,
        pause_secs: 96 * HOUR,
        max_deviation_bps: 50,
        accrual_rate_per_day: 2_000,
        accrual_cap_secs: 14 * DAY,
        oracle_max_age_secs: 24 * HOUR,
        oracle_range_bps: 500,
        min_oracles: 1,
        max_nav_jump_bps: 50,
        min_report_gap_secs: DAY,
    }
}

#[test]
fn one_source_is_accepted_up_to_its_own_bounds() {
    let s = Setup::new();
    let params = one_feed_highest();
    assert_eq!(propose(&s, params.clone()), Ok(Ok(())));
    s.at(DELAY);
    assert_eq!(s.client.params(), params);
    assert_eq!(s.client.oracles().len(), 1);
}

/// Each of these is accepted with two sources, and refused with one.
#[test]
fn one_source_is_refused_past_each_of_its_bounds() {
    let changes: [fn(&mut Params); 5] = [
        |p| p.ltv_fresh_bps = 7_001,
        |p| p.pause_secs = 96 * HOUR + 1,
        |p| p.max_deviation_bps = 51,
        |p| p.oracle_max_age_secs = 24 * HOUR + 1,
        |p| p.max_nav_jump_bps = 51,
    ];
    let s = Setup::new();
    for (i, change) in changes.iter().enumerate() {
        let mut params = one_feed_highest();
        change(&mut params);
        let outcome = propose(&s, params.clone());
        assert!(outcome.is_err(), "set {i} was accepted");
        assert_rejected(outcome, Error::InvalidParams);
        params.min_oracles = 2;
        assert_eq!(propose(&s, params), Ok(Ok(())), "set {i} with two sources");
    }
}

/// Usually inside the bound, sometimes just past it, sometimes anything.
fn number(low: u64, high: u64) -> impl Strategy<Value = u64> {
    prop_oneof![
        60 => low..=high,
        1 => Just(low.saturating_sub(1)),
        1 => Just(high + 1),
        1 => any::<u32>().prop_map(u64::from),
    ]
}

/// Any set, and often one that takes a single source, inside its bounds or at
/// most one step past one of them.
fn any_params() -> impl Strategy<Value = Params> {
    prop_oneof![2 => wide_params(), 1 => one_feed_params()]
}

fn one_feed_params() -> impl Strategy<Value = Params> {
    let tight = (
        number(0, 7_000),
        number(300_000, 345_600),
        number(25, 50),
        number(3_600, 86_400),
        number(10, 50),
    );
    (wide_params(), tight).prop_map(|(wide, (ltv, pause, band, age, jump))| Params {
        ltv_fresh_bps: ltv as u32,
        ltv_aged_bps: wide.ltv_aged_bps.min(ltv as u32),
        fresh_secs: 0,
        aged_secs: 1,
        pause_secs: pause,
        max_deviation_bps: band as u32,
        oracle_max_age_secs: age,
        max_nav_jump_bps: jump as u32,
        min_oracles: 1,
        ..wide
    })
}

fn wide_params() -> impl Strategy<Value = Params> {
    let limits = (number(0, 9_000), number(0, 9_000));
    let ages = (
        number(0, 300_000),
        number(300_000, 500_000),
        number(500_000, 604_800),
    );
    let market = (
        number(25, 100),
        number(100, 500),
        number(3_600, 172_800),
        number(1, 10),
    );
    let official = (
        number(10, 200),
        number(0, 2_000),
        number(0, 1_209_600),
        number(3_600, 86_400),
        prop_oneof![30 => Just(1i128), 1 => Just(-1i128)],
    );
    (limits, ages, market, official).prop_map(|(ltv, ages, market, official)| Params {
        ltv_fresh_bps: ltv.0.max(ltv.1) as u32,
        ltv_aged_bps: ltv.0.min(ltv.1) as u32,
        fresh_secs: ages.0,
        aged_secs: ages.1,
        pause_secs: ages.2,
        max_deviation_bps: market.0 as u32,
        oracle_range_bps: market.1 as u32,
        oracle_max_age_secs: market.2,
        min_oracles: market.3 as u32,
        max_nav_jump_bps: official.0 as u32,
        accrual_rate_per_day: i128::from(official.1) * official.4,
        accrual_cap_secs: official.2,
        min_report_gap_secs: official.3,
    })
}

proptest! {
    #![proptest_config(ProptestConfig {
        failure_persistence: None,
        ..ProptestConfig::with_cases(512)
    })]

    /// A set outside any bound is refused and never comes into force. A set
    /// inside all of them does, after the delay.
    #[test]
    fn no_value_outside_a_bound_is_ever_in_force(sets in proptest::collection::vec(any_params(), 1..6)) {
        let s = Setup::with_prices(&[ONE; 10]);
        let all = s.client.oracles();
        for params in sets {
            s.force_rules(|rules| rules.oracles = all.clone());
            let before = s.client.params();
            let outcome = propose(&s, params.clone());
            prop_assert_eq!(outcome.is_ok(), inside(&params), "{:?}", params);
            let now = s.env.ledger().timestamp();
            s.env.ledger().set_timestamp(now + DELAY);
            let expected = if inside(&params) { params } else { before };
            prop_assert_eq!(s.client.params(), expected);
            prop_assert!(inside(&s.client.params()));
        }
    }
}
