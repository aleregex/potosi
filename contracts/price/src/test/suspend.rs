//! The admin stops the reporter at once. Nothing else is immediate.

use super::*;
use crate::ReporterSuspended;
use soroban_sdk::{testutils::Events as _, Event as _};

#[test]
fn no_report_is_taken_until_new_rules_come_into_force() {
    let s = Setup::new();
    let client = s.client.mock_all_auths();
    s.at(HOUR);
    assert!(!client.reporter_suspended());
    client.suspend_reporter();
    let expected = [ReporterSuspended {}.to_xdr(&s.env, &client.address)];
    assert_eq!(s.env.events().all(), expected);
    assert!(client.reporter_suspended());
    let refused = |elapsed: u64| {
        s.at(elapsed);
        let outcome = client.try_report_nav(&ONE, &(START + elapsed));
        assert_rejected(outcome, Error::ReporterSuspended);
    };
    refused(HOUR);
    // The value stays, and the prices go on from it.
    assert_eq!(client.last_report().nav, ONE);
    client.redeem_price();
    let mut rules = s.rules();
    rules.reporter = Address::generate(&s.env);
    client.propose_rules(&rules);
    refused(HOUR + DELAY - 1);
    s.at(HOUR + DELAY);
    assert!(!client.reporter_suspended());
    client.report_nav(&ONE, &(START + HOUR + DELAY));
}

/// It is not lifted by rules that were in force before it, and stays lifted
/// when the rules that lifted it are replaced or cancelled.
#[test]
fn it_ends_with_the_first_rules_that_come_into_force_after_it() {
    let s = Setup::new();
    let client = s.client.mock_all_auths();
    client.propose_rules(&s.rules());
    s.at(DELAY);
    client.suspend_reporter();
    assert!(client.reporter_suspended());
    client.propose_rules(&s.rules());
    assert!(client.reporter_suspended());
    client.cancel_rules();
    s.at(3 * DELAY);
    assert!(client.reporter_suspended());
    client.propose_rules(&s.rules());
    s.at(4 * DELAY);
    assert!(!client.reporter_suspended());
    client.propose_rules(&s.rules());
    assert!(!client.reporter_suspended());
    client.cancel_rules();
    assert!(!client.reporter_suspended());
    client.report_nav(&ONE, &(START + 4 * DELAY));
}

/// Rules that were already waiting, maybe proposed by whoever stole the key,
/// do not bring the same reporter back. Naming another one does.
#[test]
fn an_older_proposal_does_not_bring_the_same_reporter_back() {
    for another in [false, true] {
        let s = Setup::new();
        let client = s.client.mock_all_auths();
        let mut rules = s.rules();
        if another {
            rules.reporter = Address::generate(&s.env);
        }
        client.propose_rules(&rules);
        s.at(DELAY - 1);
        client.suspend_reporter();
        s.at(DELAY);
        assert_eq!(client.reporter_suspended(), !another);
        // Nor when a later proposal takes their place, until that is in force.
        client.propose_rules(&rules);
        assert_eq!(client.reporter_suspended(), !another);
        s.at(2 * DELAY);
        assert!(!client.reporter_suspended());
    }
}

/// A proposal in the same second as the suspension counts as made after it.
#[test]
fn a_proposal_in_the_same_second_ends_it() {
    let s = Setup::new();
    let client = s.client.mock_all_auths();
    client.suspend_reporter();
    client.propose_rules(&s.rules());
    s.at(DELAY - 1);
    assert!(client.reporter_suspended());
    s.at(DELAY);
    assert!(!client.reporter_suspended());
}
