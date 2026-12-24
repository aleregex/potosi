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
