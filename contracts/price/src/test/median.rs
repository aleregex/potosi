use super::*;

#[test]
fn takes_the_middle_of_three_healthy_sources() {
    let s = Setup::with_prices(&[9_990_000, 10_000_000, 10_020_000]);
    assert_eq!(s.client.oracle_median(), 10_000_000);
}

#[test]
fn does_not_depend_on_the_order_of_the_sources() {
    for prices in [
        [10_020_000, 9_990_000, 10_000_000],
        [10_000_000, 10_020_000, 9_990_000],
        [10_020_000, 10_000_000, 9_990_000],
    ] {
        assert_eq!(Setup::with_prices(&prices).client.oracle_median(), ONE);
    }
}

#[test]
fn returns_the_shared_value_when_all_agree() {
    assert_eq!(Setup::new().client.oracle_median(), ONE);
}

#[test]
fn drops_a_stale_source_and_takes_the_lower_of_the_two_left() {
    let s = Setup::with_prices(&[9_990_000, 10_000_000, 10_020_000]);
    s.oracles[1].set_price(&10_000_000, &(START - MAX_AGE - 1));
    assert_eq!(s.client.oracle_median(), 9_990_000);
}

#[test]
fn keeps_a_source_exactly_at_the_maximum_age() {
    let s = Setup::with_prices(&[9_990_000, 10_000_000, 10_020_000]);
    s.oracles[1].set_price(&10_000_000, &(START - MAX_AGE));
    assert_eq!(s.client.oracle_median(), 10_000_000);
}

#[test]
fn drops_a_source_with_a_time_in_the_future() {
    let s = Setup::with_prices(&[9_990_000, 10_000_000, 10_020_000]);
    s.oracles[1].set_price(&10_000_000, &(START + 1));
    assert_eq!(s.client.oracle_median(), 9_990_000);
}

#[test]
fn drops_a_source_reporting_double() {
    let s = Setup::with_prices(&[9_990_000, 20_000_000, 10_020_000]);
    assert_eq!(s.client.oracle_median(), 9_990_000);
}

#[test]
fn keeps_sources_exactly_at_the_range_limit() {
    let s = Setup::with_prices(&[9_500_000, 10_500_000]);
    assert_eq!(s.client.oracle_median(), 9_500_000);
}

#[test]
fn drops_a_source_one_unit_above_the_range() {
    let s = Setup::with_prices(&[10_000_000, 10_500_001]);
    assert_rejected(s.client.try_oracle_median(), Error::NotEnoughOracles);
}

#[test]
fn drops_a_source_one_unit_below_the_range() {
    let s = Setup::with_prices(&[10_000_000, 9_499_999]);
    assert_rejected(s.client.try_oracle_median(), Error::NotEnoughOracles);
}

#[test]
fn fails_when_two_of_three_sources_are_invalid() {
    let s = Setup::with_prices(&[10_000_000, 0, 30_000_000]);
    assert_rejected(s.client.try_oracle_median(), Error::NotEnoughOracles);
    assert_rejected(s.client.try_mint_price(), Error::NotEnoughOracles);
}

#[test]
fn fails_without_any_source() {
    let s = Setup::with_prices(&[]);
    assert_rejected(s.client.try_oracle_median(), Error::NotEnoughOracles);
}

#[test]
fn with_four_sources_takes_the_lower_middle_value() {
    let s = Setup::with_prices(&[10_020_000, 9_980_000, 10_010_000, 9_990_000]);
    assert_eq!(s.client.oracle_median(), 9_990_000);
}

/// The admin cannot make one enough either, not with the limits of two
/// (`one_feed.rs` has the set that can).
#[test]
fn a_single_source_is_never_enough() {
    let s = Setup::with_prices(&[9_990_000]);
    assert_rejected(s.client.try_oracle_median(), Error::NotEnoughOracles);
    let mut rules = s.rules();
    rules.params.min_oracles = 1;
    let outcome = s.client.mock_all_auths().try_propose_rules(&rules);
    assert_rejected(outcome, Error::InvalidParams);
}

#[test]
fn accrual_and_limit_do_not_depend_on_the_oracles() {
    let s = Setup::with_prices(&[]);
    s.at(12 * HOUR);
    assert_eq!(s.client.nav_accrued(), 10_000_400);
    assert_eq!(s.client.max_ltv_bps(), 9_000);
}

/// With a range far wider than the bounds allow, zero is close enough to every
/// value. It still is not a price.
#[test]
fn a_price_of_zero_never_counts_however_wide_the_range() {
    let s = Setup::with_prices(&[ONE, 0]);
    s.tune(|p| p.oracle_range_bps = 10_000);
    assert_rejected(s.client.try_oracle_median(), Error::NotEnoughOracles);
    s.tune(|p| p.min_oracles = 1);
    assert_eq!(s.client.oracle_median(), ONE);
}
