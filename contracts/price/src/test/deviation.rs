use super::*;

#[test]
fn takes_the_accrual_price_when_the_median_is_higher() {
    let s = Setup::with_prices(&[10_020_000; 3]);
    assert_eq!(s.client.mint_price(), 10_000_000);
}

#[test]
fn takes_the_median_when_the_accrual_price_is_higher() {
    let s = Setup::with_prices(&[9_980_000; 3]);
    assert_eq!(s.client.mint_price(), 9_980_000);
}

#[test]
fn passes_with_the_median_exactly_at_the_upper_limit() {
    let s = Setup::with_prices(&[10_050_000; 3]);
    assert_eq!(s.client.mint_price(), 10_000_000);
}

#[test]
fn passes_with_the_median_exactly_at_the_lower_limit() {
    let s = Setup::with_prices(&[9_950_000; 3]);
    assert_eq!(s.client.mint_price(), 9_950_000);
}

#[test]
fn fails_one_unit_past_the_upper_limit() {
    let s = Setup::with_prices(&[10_050_001; 3]);
    assert_rejected(s.client.try_mint_price(), Error::PriceDeviation);
}

#[test]
fn fails_one_unit_past_the_lower_limit() {
    let s = Setup::with_prices(&[9_949_999; 3]);
    assert_rejected(s.client.try_mint_price(), Error::PriceDeviation);
}

#[test]
fn the_median_itself_is_still_readable_past_the_limit() {
    let s = Setup::with_prices(&[9_949_999; 3]);
    assert_eq!(s.client.oracle_median(), 9_949_999);
}

#[test]
fn a_redemption_takes_the_median_when_it_is_higher() {
    let s = Setup::with_prices(&[10_020_000; 3]);
    assert_eq!(s.client.redeem_price(), 10_020_000);
}

#[test]
fn a_redemption_takes_the_accrual_price_when_it_is_higher() {
    let s = Setup::with_prices(&[9_980_000; 3]);
    assert_eq!(s.client.redeem_price(), 10_000_000);
}

#[test]
fn a_redemption_passes_at_both_limits_and_fails_one_unit_past_them() {
    for (median, expected) in [(10_050_000, 10_050_000), (9_950_000, 10_000_000)] {
        let s = Setup::with_prices(&[median; 3]);
        assert_eq!(s.client.redeem_price(), expected);
    }
    for median in [10_050_001, 9_949_999] {
        let s = Setup::with_prices(&[median; 3]);
        assert_rejected(s.client.try_redeem_price(), Error::PriceDeviation);
    }
}

/// With an even count the vault lends on the lower middle reading and charges
/// the upper one, so one dishonest source of two gains nothing either way.
#[test]
fn with_an_even_count_each_price_takes_the_middle_that_favors_the_vault() {
    let s = Setup::with_prices(&[10_010_000, 9_990_000]);
    assert_eq!(s.client.mint_price(), 9_990_000);
    assert_eq!(s.client.redeem_price(), 10_010_000);
    let s = Setup::with_prices(&[9_970_000, 10_010_000, 10_040_000, 9_990_000]);
    assert_eq!(s.client.mint_price(), 9_990_000);
    assert_eq!(s.client.redeem_price(), 10_010_000);
}

#[test]
fn a_redemption_needs_two_readings_and_no_fresh_official_value() {
    let s = Setup::with_prices(&[ONE, ONE]);
    s.at(30 * DAY);
    assert_eq!(s.client.max_ltv_bps(), 0);
    assert_rejected(s.client.try_redeem_price(), Error::NotEnoughOracles);
    s.oracles[0].set_price(&ONE, &(START + 30 * DAY));
    assert_rejected(s.client.try_redeem_price(), Error::NotEnoughOracles);
    s.oracles[1].set_price(&ONE, &(START + 30 * DAY));
    assert_eq!(s.client.redeem_price(), 10_005_600);
}
