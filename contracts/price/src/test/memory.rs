//! The official values of the last thirty days: whoever takes bonds out pays the
//! highest, and whoever settles a debt with bonds gets the lowest.

use super::*;
use crate::pricing::exit_price;
use proptest::prelude::*;

fn report(s: &Setup, elapsed: u64, nav: i128) {
    s.at(elapsed);
    s.client
        .mock_all_auths()
        .report_nav(&nav, &(START + elapsed));
}

/// The oracles agree with whatever the official value is.
fn follow(s: &Setup) {
    let (nav, now) = (s.client.last_report().nav, s.env.ledger().timestamp());
    for oracle in &s.oracles {
        oracle.set_price(&nav, &now);
    }
}

/// `START` is at eight in the morning, UTC.
const EIGHT: u64 = 8 * HOUR;

#[test]
fn a_dip_counts_only_after_thirty_whole_days() {
    let s = Setup::new();
    s.tune(|p| p.accrual_rate_per_day = 0);
    let low = ONE - ONE / 100;
    report(&s, HOUR, low);
    assert_eq!(s.client.floor_price(), low);
    for elapsed in [HOUR, 5 * DAY, 31 * DAY - EIGHT - 1] {
        s.at(elapsed);
        follow(&s);
        assert_eq!(s.client.mint_price(), low);
        assert_eq!(s.client.redeem_price(), ONE, "{elapsed}");
        assert_eq!(s.client.exit_price(), 10_050_000);
    }
    s.at(31 * DAY - EIGHT);
    follow(&s);
    assert_eq!(s.client.redeem_price(), low);
    assert_eq!(s.client.exit_price(), low * 201 / 200);
}

/// The value that a report ends was in force until then, however old it was.
#[test]
fn a_value_counts_from_the_day_it_ended() {
    let s = Setup::new();
    s.tune(|p| p.accrual_rate_per_day = 0);
    let high = ONE + ONE / 100;
    report(&s, 20 * DAY + HOUR, high);
    for (day, floor) in [(20, ONE), (50, ONE), (51, high)] {
        s.at(day * DAY + 2 * HOUR);
        assert_eq!(s.client.floor_price(), floor, "day {day}");
        assert_eq!(s.client.exit_price(), high * 201 / 200);
    }
}

/// `exit` counts the growth of a whole silence. The report that ends it must not
/// make bonds cheaper than they were a second before, for thirty days.
#[test]
fn the_first_report_after_a_long_silence_does_not_make_leaving_cheap() {
    for (days, bps) in [(8, 0), (180, 0), (365, 0), (365, 100), (365, -100)] {
        let s = Setup::new();
        s.at(days * DAY);
        let before = s.client.exit_price();
        // 0.0000800 a day, whole, and half a percent more, rounded up.
        let grown = ONE + 800 * i128::from(days);
        assert_eq!(before, (grown * 1_005 + 999) / 1_000);
        report(&s, days * DAY, ONE + ONE * bps / 10_000);
        assert_eq!(s.client.exit_price(), before, "{days} days, {bps} bps");
        // By then the new value may have grown past it.
        s.at((days + 30) * DAY);
        assert!(s.client.exit_price() >= before);
        follow(&s);
        assert!(s.client.redeem_price() >= grown);
    }
}

/// A value grows until the next report, and what it had grown to counts too.
#[test]
fn the_accrual_of_a_replaced_value_counts() {
    let s = Setup::new();
    s.at(5 * DAY);
    let grown = s.client.nav_accrued();
    assert_eq!(grown, 10_004_000);
    report(&s, 5 * DAY, ONE);
    follow(&s);
    assert_eq!(s.client.nav_accrued(), ONE);
    assert_eq!(s.client.redeem_price(), grown);
    assert_eq!(s.client.floor_price(), ONE);
}

#[test]
fn the_highest_market_is_charged_when_it_is_above_every_value() {
    let s = Setup::with_prices(&[10_030_000; 3]);
    assert_eq!(s.client.redeem_price(), 10_030_000);
    assert_eq!(s.client.exit_price(), 10_050_000);
}

/// No oracle, no fresh value, no reporter and no parameter stop these two.
#[test]
fn the_exit_and_the_floor_always_answer() {
    let s = Setup::new();
    for oracle in &s.oracles {
        oracle.set_mode(&Mode::PanicOnPrice);
    }
    s.client.mock_all_auths().suspend_reporter();
    s.at(1_000 * DAY);
    assert_rejected(s.client.try_redeem_price(), Error::NotEnoughOracles);
    assert_eq!(s.client.floor_price(), ONE);
    // The growth of all that time, 8%, and 0.5% on top.
    assert_eq!(s.client.exit_price(), 10_854_000);
    // The price of new dollars stops growing after seven days.
    assert_eq!(s.client.nav_accrued(), 10_005_600);
}

#[test]
fn the_exit_rounds_up() {
    assert_eq!(exit_price(10_000, 50), 10_050);
    assert_eq!(exit_price(10_001, 50), 10_052);
    assert_eq!(exit_price(1, 25), 2);
}

/// At most one entry per day, and none older than thirty days after a report.
#[test]
fn the_storage_does_not_grow() {
    let s = Setup::new();
    for hour in 1..=24 * 40 {
        report(&s, hour * HOUR, ONE + i128::from(hour % 3));
        let days = s.client.daily_values();
        assert_eq!(u64::from(days.len()), ((hour + 8) / 24 + 1).min(31));
    }
    let last = s.client.daily_values().last().unwrap();
    assert_eq!((last.day, last.low), ((START + 40 * DAY) / DAY, ONE));
}

proptest! {
    #![proptest_config(ProptestConfig {
        failure_persistence: None,
        ..ProptestConfig::with_cases(256)
    })]

    /// Whatever the reporter signs and the oracles say: a bond never costs less
    /// than it was lent at, bought at or officially worth at any moment of the
    /// thirty days before, and is never settled for more than its lowest value.
    #[test]
    fn a_bond_never_costs_less_than_it_was_worth_in_thirty_days(
        steps in proptest::collection::vec(
            (-100i128..=100, 0..80 * HOUR, 9_900i128..=10_100), 1..40
        )
    ) {
        let s = Setup::new();
        let client = s.client.mock_all_auths();
        // When, the official value then with its accrual, and without.
        let mut seen = std::vec![];
        let mut elapsed = 0;
        for (bps, wait, market) in steps {
            elapsed += wait;
            s.at(elapsed);
            seen.push((elapsed, client.nav_accrued(), client.last_report().nav));
            let nav = client.last_report().nav * (10_000 + bps) / 10_000;
            let _ = client.try_report_nav(&nav, &(START + elapsed));
            seen.push((elapsed, client.nav_accrued(), client.last_report().nav));
            for oracle in &s.oracles {
                oracle.set_price(&(client.last_report().nav * market / 10_000), &(START + elapsed));
            }
            let recent = || seen.iter().filter(|(at, ..)| elapsed - at <= 30 * DAY);
            let highest = recent().map(|(_, accrued, _)| *accrued).max().unwrap();
            let lowest = recent().map(|(.., nav)| *nav).min().unwrap();
            prop_assert!(client.floor_price() <= lowest);
            let exit = client.exit_price();
            prop_assert!(exit * 10_000 >= highest * 10_050);
            if let Ok(Ok(price)) = client.try_redeem_price() {
                prop_assert!(price >= highest && price <= exit);
            }
        }
    }
}
