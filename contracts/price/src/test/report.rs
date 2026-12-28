use super::*;
use crate::pricing::MAX_NAV;
use crate::{NavPoint, NavReported};
use soroban_sdk::{
    testutils::{Events as _, MockAuth, MockAuthInvoke},
    Event as _, IntoVal,
};

/// One hour after deployment, with every signature accepted.
fn an_hour_later() -> (Setup, PriceContractClient<'static>) {
    let s = Setup::new();
    s.at(HOUR);
    let client = s.client.mock_all_auths();
    (s, client)
}

#[test]
fn stores_the_report_and_emits_an_event() {
    let (s, client) = an_hour_later();
    let timestamp = START + HOUR;
    client.report_nav(&10_000_048, &timestamp);
    let event = NavReported {
        nav: 10_000_048,
        timestamp,
    };
    let expected = [event.to_xdr(&s.env, &client.address)];
    assert_eq!(s.env.events().all(), expected);
    let stored = NavPoint {
        nav: 10_000_048,
        timestamp,
    };
    assert_eq!(client.last_report(), stored);
}

#[test]
fn rejects_a_time_in_the_future() {
    let (_s, client) = an_hour_later();
    let outcome = client.try_report_nav(&ONE, &(START + HOUR + 1));
    assert_rejected(outcome, Error::InvalidReport);
}

#[test]
fn rejects_a_repeated_time() {
    let (_s, client) = an_hour_later();
    assert_rejected(client.try_report_nav(&ONE, &START), Error::InvalidReport);
}

#[test]
fn rejects_an_earlier_time() {
    let (_s, client) = an_hour_later();
    let outcome = client.try_report_nav(&ONE, &(START - 1));
    assert_rejected(outcome, Error::InvalidReport);
}

#[test]
fn accepts_a_time_an_hour_after_the_last_and_not_a_second_less() {
    let (s, client) = an_hour_later();
    s.at(2 * HOUR);
    for elapsed in [1, HOUR - 1] {
        let outcome = client.try_report_nav(&ONE, &(START + elapsed));
        assert_rejected(outcome, Error::ReportTooSoon);
    }
    client.report_nav(&ONE, &(START + HOUR));
    assert_eq!(client.staleness_secs(), HOUR);
}

#[test]
fn accepts_jumps_exactly_at_the_limit() {
    for nav in [10_100_000, 9_900_000] {
        let (_s, client) = an_hour_later();
        client.report_nav(&nav, &(START + HOUR));
        assert_eq!(client.nav_accrued(), nav);
    }
}

#[test]
fn rejects_jumps_one_unit_past_the_limit() {
    for nav in [10_100_001, 9_899_999] {
        let (_s, client) = an_hour_later();
        let outcome = client.try_report_nav(&nav, &(START + HOUR));
        assert_rejected(outcome, Error::InvalidReport);
    }
}

#[test]
fn rejects_values_that_are_not_positive_or_absurd() {
    for nav in [0, -1, i128::MIN, MAX_NAV + 1, i128::MAX] {
        let (_s, client) = an_hour_later();
        let outcome = client.try_report_nav(&nav, &(START + HOUR));
        assert_rejected(outcome, Error::InvalidReport);
    }
}

#[test]
fn a_rejected_report_changes_nothing() {
    let (_s, client) = an_hour_later();
    let before = client.last_report();
    assert!(client.try_report_nav(&20_000_000, &(START + HOUR)).is_err());
    assert_eq!(client.last_report(), before);
}

#[test]
fn rejects_a_report_without_a_signature() {
    let s = Setup::new();
    s.at(HOUR);
    assert_auth_failure(s.client.try_report_nav(&ONE, &(START + HOUR)));
    assert_eq!(s.client.last_report().timestamp, START);
}

/// Reports with a signature from `signer` and from nobody else.
fn report_signed_by(s: &Setup, signer: &Address) -> Outcome<()> {
    report_signed_by_at(s, signer, HOUR)
}

fn report_signed_by_at(s: &Setup, signer: &Address, elapsed: u64) -> Outcome<()> {
    s.at(elapsed);
    let invoke = MockAuthInvoke {
        contract: &s.client.address,
        fn_name: "report_nav",
        args: (ONE, START + elapsed).into_val(&s.env),
        sub_invokes: &[],
    };
    let auth = MockAuth {
        address: signer,
        invoke: &invoke,
    };
    let client = s.client.mock_auths(core::slice::from_ref(&auth));
    client.try_report_nav(&ONE, &(START + elapsed))
}

#[test]
fn accepts_a_report_signed_by_the_reporter() {
    let s = Setup::new();
    assert_eq!(report_signed_by(&s, &s.reporter), Ok(Ok(())));
}

#[test]
fn rejects_a_report_signed_by_anyone_else() {
    let s = Setup::new();
    assert_auth_failure(report_signed_by(&s, &Address::generate(&s.env)));
    assert_auth_failure(report_signed_by(&s, &s.admin));
}

/// What the admin can do about a stolen key (docs/security.md#s-14). The key
/// keeps working until the delay has passed, and not a second longer.
#[test]
fn a_replaced_reporter_cannot_report_any_more() {
    let s = Setup::new();
    let next = Address::generate(&s.env);
    let mut rules = s.rules();
    rules.reporter = next.clone();
    s.client.mock_all_auths().propose_rules(&rules);
    assert_auth_failure(report_signed_by_at(&s, &next, HOUR));
    assert_eq!(report_signed_by_at(&s, &s.reporter, HOUR), Ok(Ok(())));
    assert_eq!(report_signed_by_at(&s, &s.reporter, DELAY - 1), Ok(Ok(())));
    assert_auth_failure(report_signed_by_at(&s, &s.reporter, DELAY + HOUR));
    assert_eq!(report_signed_by_at(&s, &next, DELAY + HOUR), Ok(Ok(())));
}
