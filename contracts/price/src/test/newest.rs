//! The newest reading decides whether there is a price at all, so older ones
//! that agree with each other cannot overrule it.

use proptest::prelude::*;

use super::*;

/// Three sources: two wrote `ONE` some hours ago, and the third writes now.
fn two_old_and_one_new(price: i128) -> Setup {
    let s = Setup::with_prices(&[ONE, ONE, ONE]);
    s.at(11 * HOUR);
    s.oracles[2].set_price(&price, &(START + 11 * HOUR));
    s
}

fn assert_no_price(s: &Setup) {
    assert_rejected(s.client.try_mint_price(), Error::PriceDeviation);
    assert_rejected(s.client.try_redeem_price(), Error::PriceDeviation);
}

#[test]
fn two_old_readings_do_not_outvote_a_newer_one() {
    for bps in [-3_000, -1_000, -300, -100, 100, 300, 1_000, 10_000] {
        let s = two_old_and_one_new(ONE + ONE * bps / 10_000);
        assert_no_price(&s);
        // The way out asks nobody.
        assert!(s.client.exit_price() > ONE);
    }
}

/// The band is measured from the accrual price, 10,000,366 after 11 hours.
#[test]
fn the_newest_reading_may_be_as_far_as_the_median_may() {
    let accrued = 10_000_366;
    let widest = accrued * 50 / 10_000;
    for edge in [accrued - widest, accrued + widest] {
        let s = two_old_and_one_new(edge);
        assert_eq!(s.client.nav_accrued(), accrued);
        assert_eq!(s.client.mint_price(), s.client.oracle_median().min(accrued));
        assert!(s.client.redeem_price() >= accrued);
    }
    assert_no_price(&two_old_and_one_new(accrued - widest - 1));
    assert_no_price(&two_old_and_one_new(accrued + widest + 1));
}

/// Three that wrote at the same moment are all the newest: one that lies is
/// outvoted, wherever it is in the list, as long as one agrees.
#[test]
fn of_several_written_at_once_one_has_to_agree() {
    for liar in 0..3 {
        for lie in [ONE / 2, 2 * ONE] {
            let mut prices = [ONE; 3];
            prices[liar] = lie;
            let s = Setup::with_prices(&prices);
            assert_eq!(s.client.mint_price(), ONE);
            assert_eq!(s.client.redeem_price(), ONE);
        }
        // Those that agree are near the official value, not exactly at it.
        for honest in [ONE - 1_000, ONE + 1_000] {
            let mut prices = [honest; 3];
            prices[liar] = ONE / 2;
            let s = Setup::with_prices(&prices);
            assert_eq!(s.client.mint_price(), honest.min(ONE));
            assert_eq!(s.client.redeem_price(), honest.max(ONE));
        }
    }
    let s = two_old_and_one_new(ONE * 9 / 10);
    s.oracles[1].set_price(&(ONE * 9 / 10), &(START + 11 * HOUR));
    // Now only one is left inside the range.
    assert_rejected(s.client.try_mint_price(), Error::NotEnoughOracles);
}

/// Neither a time in the future nor a price of zero makes a reading the newest.
#[test]
fn what_is_not_a_price_does_not_count_as_the_newest() {
    for (price, ahead) in [(ONE / 2, 1), (0, 0), (-ONE, 0)] {
        let s = two_old_and_one_new(ONE);
        s.oracles[2].set_price(&price, &(START + 11 * HOUR + ahead));
        assert_eq!(s.client.mint_price(), ONE);
    }
}

/// A source that stopped long ago is not the newest, whatever it said.
#[test]
fn an_older_reading_far_away_changes_nothing() {
    let s = Setup::with_prices(&[ONE, ONE * 9 / 10, ONE]);
    s.at(HOUR);
    for i in [0, 2] {
        s.oracles[i].set_price(&ONE, &(START + HOUR));
    }
    assert_eq!(s.client.mint_price(), ONE);
}

proptest! {
    #![proptest_config(ProptestConfig {
        failure_persistence: None,
        ..ProptestConfig::with_cases(512)
    })]

    /// Whatever the ages of the readings and however far the bond really moved
    /// between them, bonds are never bought for more than the newest reading
    /// plus the band, nor given for less than it minus the band.
    #[test]
    fn no_price_is_further_than_the_band_from_the_newest_reading(
        now in MAX_AGE..=5 * DAY,
        readings in proptest::collection::vec((0..=MAX_AGE, -1_200i128..=1_200), 2..=5),
    ) {
        let prices = std::vec![ONE; readings.len()];
        let s = Setup::with_prices(&prices);
        s.at(now);
        for (oracle, (age, bps)) in s.oracles.iter().zip(&readings) {
            oracle.set_price(&(ONE + ONE * bps / 10_000), &(START + now - age));
        }
        let youngest = readings.iter().map(|(age, _)| *age).min().unwrap();
        let newest = readings.iter().filter(|(age, _)| *age == youngest);
        let newest: std::vec::Vec<i128> = newest.map(|(_, bps)| ONE + ONE * bps / 10_000).collect();
        if let Ok(Ok(price)) = s.client.try_mint_price() {
            prop_assert!(newest.iter().any(|one| price * 9_950 <= one * 10_000));
        }
        if let Ok(Ok(price)) = s.client.try_redeem_price() {
            prop_assert!(newest.iter().any(|one| price * 10_050 >= one * 10_000));
        }
    }
}
