//! What a stolen reporter key can do with many reports, and that the real
//! bond's history passes.

use super::*;
use crate::pricing::{self, JUMP_WINDOW_SECS};
use crate::ValueInForce;
use proptest::prelude::*;

/// 1% away from `nav`, down or up, as far as one report may go.
fn step(nav: i128, up: bool) -> i128 {
    if up {
        nav + nav / 100
    } else {
        nav - nav / 100
    }
}

#[test]
fn quick_reports_fail_at_the_second_one() {
    for up in [false, true] {
        let s = Setup::new();
        let client = s.client.mock_all_auths();
        // All the times are in the past, as in the attack of docs/security.md.
        s.at(2 * HOUR);
        client.report_nav(&step(ONE, up), &(START + HOUR));
        let second = step(step(ONE, up), up);
        let outcome = client.try_report_nav(&second, &(START + HOUR + 1));
        assert_rejected(outcome, Error::ReportTooSoon);
        // Dated an hour later, but it still arrives at the same moment.
        let outcome = client.try_report_nav(&second, &(START + 2 * HOUR));
        assert_rejected(outcome, Error::ReportTooSoon);
        assert_eq!(client.last_report().nav, step(ONE, up));
    }
}

#[test]
fn a_past_silence_cannot_be_filled_with_reports() {
    let s = Setup::new();
    let client = s.client.mock_all_auths();
    s.at(30 * DAY);
    client.report_nav(&step(ONE, false), &(START + DAY));
    let next = step(step(ONE, false), false);
    let outcome = client.try_report_nav(&next, &(START + 2 * DAY));
    assert_rejected(outcome, Error::ReportTooSoon);
    s.at(30 * DAY + HOUR);
    let outcome = client.try_report_nav(&next, &(START + 2 * DAY));
    assert_rejected(outcome, Error::InvalidReport);
}

/// Small steps an hour apart get no further than 1% in 24 hours, and the next
/// 1% is only open once the value before the first step is 24 hours in the past.
#[test]
fn small_steps_do_not_add_up_within_24_hours() {
    for (limit, past_it) in [(9_900_000, 9_899_999), (10_100_000, 10_100_001)] {
        let s = Setup::new();
        let client = s.client.mock_all_auths();
        // Long before the first step, so the first value is old but in force.
        s.at(3 * DAY);
        client.report_nav(&((ONE + limit) / 2), &(START + 3 * DAY));
        s.at(3 * DAY + HOUR);
        let report = |nav: i128, at: u64| client.try_report_nav(&nav, &(START + at));
        assert_rejected(report(past_it, 3 * DAY + HOUR), Error::InvalidReport);
        assert_eq!(report(limit, 3 * DAY + HOUR), Ok(Ok(())));
        s.at(4 * DAY - 1);
        assert_rejected(report(past_it, 4 * DAY - 1), Error::InvalidReport);
        s.at(4 * DAY);
        assert_eq!(report(past_it, 4 * DAY), Ok(Ok(())));
    }
}

/// Going up and then down is limited too: every pair of values counts.
#[test]
fn a_rise_does_not_make_room_for_a_larger_fall() {
    let s = Setup::new();
    let client = s.client.mock_all_auths();
    s.at(HOUR);
    client.report_nav(&10_050_000, &(START + HOUR));
    s.at(2 * HOUR);
    // 1% below the highest value, 1.0050000.
    let outcome = client.try_report_nav(&9_949_499, &(START + 2 * HOUR));
    assert_rejected(outcome, Error::InvalidReport);
    client.report_nav(&9_949_500, &(START + 2 * HOUR));
}

/// The fastest a stolen key can go: 1% a day. The storage stays bounded.
#[test]
fn an_attack_of_ten_days_moves_the_value_by_less_than_ten_percent() {
    let s = Setup::new();
    let client = s.client.mock_all_auths();
    let mut kept = 0;
    for hour in 1..=240 {
        s.at(hour * HOUR);
        let lowest = |nav: i128| (nav * 99 + 99) / 100;
        let highest = client.recent_values().iter().map(|v| v.nav).max().unwrap();
        // The most the rule allows, or else the same value again.
        let next = lowest(highest).min(client.last_report().nav);
        if client
            .try_report_nav(&next, &(START + hour * HOUR))
            .is_err()
        {
            let same = client.last_report().nav;
            client.report_nav(&same, &(START + hour * HOUR));
        }
        kept = kept.max(client.recent_values().len());
    }
    assert_eq!(kept, 25);
    // 0.99 to the tenth is 0.9044.
    assert!(
        client.last_report().nav > 9_043_000,
        "{:?}",
        client.last_report()
    );
}

#[test]
fn the_values_kept_are_those_in_force_in_the_last_24_hours() {
    let s = Setup::new();
    let client = s.client.mock_all_auths();
    let value = |nav, elapsed| ValueInForce {
        nav,
        since: START + elapsed,
    };
    assert_eq!(
        client.recent_values(),
        soroban_sdk::vec![&s.env, value(ONE, 0)]
    );
    for (nav, hours) in [(ONE + 1, 12), (ONE + 2, 24), (ONE + 3, 36)] {
        s.at(hours * HOUR);
        client.report_nav(&nav, &(START + hours * HOUR));
    }
    // At 36 h the first value was already replaced 24 hours before.
    let expected = [(ONE + 1, 12), (ONE + 2, 24), (ONE + 3, 36)].map(|(n, h)| value(n, h * HOUR));
    assert_eq!(client.recent_values(), Vec::from_array(&s.env, expected));
}

/// After a real jump the admin raises the limit. The value from before the
/// jump still counts for 24 hours, so the limit has to stay raised that long.
#[test]
fn a_real_jump_needs_the_admin_for_24_hours() {
    let s = Setup::new();
    let client = s.client.mock_all_auths();
    s.at(HOUR);
    s.tune(|p| p.max_nav_jump_bps = 500);
    client.report_nav(&9_600_000, &(START + HOUR));
    s.tune(|p| p.max_nav_jump_bps = 100);
    s.at(13 * HOUR);
    let outcome = client.try_report_nav(&9_600_000, &(START + 13 * HOUR));
    assert_rejected(outcome, Error::InvalidReport);
    s.at(25 * HOUR);
    client.report_nav(&9_600_000, &(START + 25 * HOUR));
}

proptest! {
    #![proptest_config(ProptestConfig {
        failure_persistence: None,
        ..ProptestConfig::with_cases(256)
    })]

    /// Whatever a reporter tries, at any two moments up to 24 hours apart the
    /// values in force are within 1% of the earlier one.
    #[test]
    fn no_sequence_of_reports_moves_more_than_the_limit_in_24_hours(
        reports in proptest::collection::vec((-110i128..=110, 0..30 * HOUR, 0..3 * HOUR), 1..40)
    ) {
        let s = Setup::new();
        let client = s.client.mock_all_auths();
        // Every accepted value and when it came into force.
        let mut history = std::vec![(ONE, START)];
        let mut elapsed = 0;
        for (bps, wait, late) in reports {
            elapsed += wait;
            s.at(elapsed);
            let nav = client.last_report().nav * (10_000 + bps) / 10_000;
            let timestamp = START + elapsed.saturating_sub(late);
            if client.try_report_nav(&nav, &timestamp).is_ok() {
                history.push((nav, START + elapsed));
            }
            prop_assert!(client.recent_values().len() <= 25);
        }
        for (i, (nav, since)) in history.iter().enumerate() {
            for (j, (old, _)) in history[..i].iter().enumerate() {
                if since - history[j + 1].1 < JUMP_WINDOW_SECS {
                    prop_assert!((nav - old).abs() * 100 <= *old, "{old} to {nav}");
                }
            }
        }
    }
}

// ---- The real bond ----

/// One official value of USTRY.
pub struct Recorded {
    /// The time the value is for.
    pub time: u64,
    /// When the network stored it.
    pub written_at: u64,
    /// Cut to 7 decimals.
    pub nav: i128,
}

/// Every official value of USTRY, oldest first.
pub fn real_history() -> std::vec::Vec<Recorded> {
    let text = include_str!("../../../../docs/evidence/accrual-history.json");
    // The digits after every appearance of the key.
    let numbers = |key: &str| -> std::vec::Vec<i128> {
        text.split(key)
            .skip(1)
            .map(|rest| rest.trim_start_matches([':', ' ', '"']))
            .map(|rest| rest.split(|c: char| !c.is_ascii_digit()).next().unwrap())
            .map(|digits| digits.parse().unwrap())
            .collect()
    };
    let (times, values) = (numbers("\"timestamp\""), numbers("\"value\""));
    let written = numbers("\"writtenAt\"");
    assert_eq!((times.len(), written.len()), (values.len(), values.len()));
    let point = |i: usize| Recorded {
        time: times[i] as u64,
        written_at: written[i] as u64,
        nav: values[i] / 10,
    };
    (0..values.len()).map(point).collect()
}

/// The 24-hour limit alone never refuses a value of the real bond, not even
/// those stored seconds after another.
#[test]
fn the_real_bond_never_comes_near_the_24_hour_limit() {
    let history = real_history();
    assert!(history.len() >= 644);
    let env = new_env();
    let mut recent = Vec::new(&env);
    for Recorded { time, nav, .. } in history {
        pricing::prune(&mut recent, time);
        // 1.452 basis points is the largest move; the limit is 100.
        assert!(pricing::nav_near_all(nav, &recent, 2), "{nav} at {time}");
        recent.push_back(ValueInForce { nav, since: time });
    }
}

/// The whole rule, in the contract. The feed sometimes stores several values
/// within an hour. Those are refused for coming too soon, never for their
/// value, and the value kept instead is within 0.05 basis points.
#[test]
fn the_real_history_passes_except_repeats_within_the_hour() {
    let history = real_history();
    let (first, rest) = history.split_first().unwrap();
    let env = new_env();
    env.ledger().set_timestamp(first.time);
    let who = Address::generate(&env);
    let none = Vec::<Address>::new(&env);
    let args = (
        &who,
        &who,
        default_params(),
        none,
        asset(),
        first.nav,
        first.time,
    );
    let client = PriceContractClient::new(&env, &env.register(PriceContract, args));
    let client = client.mock_all_auths();
    let mut kept = (first.time, first.nav);
    let (mut accepted, mut too_soon) = (0, 0);
    for Recorded { time, nav, .. } in rest {
        env.ledger().set_timestamp(*time);
        let outcome = client.try_report_nav(nav, time);
        if time - kept.0 >= HOUR {
            assert_eq!(outcome, Ok(Ok(())), "{nav} at {time}");
            kept = (*time, *nav);
            accepted += 1;
        } else {
            assert_rejected(outcome, Error::ReportTooSoon);
            assert!((nav - kept.1).abs() * 200_000 <= kept.1, "{nav} at {time}");
            too_soon += 1;
        }
    }
    std::println!("accepted {accepted}, too soon {too_soon}");
    assert!(accepted >= 489);
}
