//! Nothing the admin does takes effect before the delay, and anybody can see
//! it coming.

use super::*;
use crate::{AdminCancelled, AdminChanged, AdminProposed, PendingAdmin, PendingRules};
use crate::{RulesCancelled, RulesProposed};
use proptest::prelude::*;
use soroban_sdk::{
    testutils::{Events as _, MockAuth, MockAuthInvoke},
    Event as _, Vec,
};

/// The rules in force with another reporter, which is easy to tell apart.
fn other_rules(s: &Setup) -> Rules {
    Rules {
        reporter: Address::generate(&s.env),
        ..s.rules()
    }
}

#[test]
fn rules_wait_five_days_and_then_apply_without_another_call() {
    let s = Setup::new();
    let before = s.rules();
    let rules = other_rules(&s);
    s.at(HOUR);
    s.client.mock_all_auths().propose_rules(&rules);
    let pending = PendingRules {
        rules: rules.clone(),
        effective_at: START + HOUR + 432_000,
    };
    for elapsed in [HOUR, 2 * HOUR, 3 * DAY, HOUR + DELAY - 1] {
        s.at(elapsed);
        assert_eq!(s.client.pending_rules(), Some(pending.clone()));
        assert_eq!(s.rules(), before);
    }
    s.at(HOUR + DELAY);
    assert_eq!(s.rules(), rules);
    assert_eq!(s.client.pending_rules(), None);
    s.at(365 * DAY);
    assert_eq!(s.rules(), rules);
}

/// Every part of the rules waits, not only the reporter.
#[test]
fn a_wider_band_or_other_sources_price_nothing_before_the_delay() {
    // 0.8% over the official value: refused with 0.50%, accepted with 1%.
    let s = Setup::with_prices(&[10_080_000; 3]);
    let mut rules = s.rules();
    rules.params.max_deviation_bps = 100;
    s.client.mock_all_auths().propose_rules(&rules);
    let refresh = |elapsed: u64| {
        s.at(elapsed);
        for oracle in &s.oracles {
            oracle.set_price(&10_080_000, &(START + elapsed));
        }
    };
    refresh(DELAY - 1);
    assert_rejected(s.client.try_mint_price(), Error::PriceDeviation);
    assert_rejected(s.client.try_redeem_price(), Error::PriceDeviation);
    refresh(DELAY);
    assert_eq!(s.client.mint_price(), 10_004_000);
    assert_eq!(s.client.redeem_price(), 10_080_000);
}

#[test]
fn cancelled_rules_never_apply() {
    let s = Setup::new();
    let before = s.rules();
    let client = s.client.mock_all_auths();
    client.propose_rules(&other_rules(&s));
    s.at(DELAY - 1);
    client.cancel_rules();
    let expected = [RulesCancelled {}.to_xdr(&s.env, &client.address)];
    assert_eq!(s.env.events().all(), expected);
    assert_eq!(client.pending_rules(), None);
    s.at(3 * DELAY);
    assert_eq!(s.rules(), before);
}

#[test]
fn there_is_nothing_to_cancel_before_a_proposal_or_after_its_effect() {
    let s = Setup::new();
    let client = s.client.mock_all_auths();
    assert_rejected(client.try_cancel_rules(), Error::NothingPending);
    let rules = other_rules(&s);
    client.propose_rules(&rules);
    s.at(DELAY);
    assert_rejected(client.try_cancel_rules(), Error::NothingPending);
    assert_eq!(s.rules(), rules);
}

/// A harmless proposal cannot be swapped for another at the last moment.
#[test]
fn proposing_again_starts_the_whole_delay_again() {
    let s = Setup::new();
    let before = s.rules();
    let client = s.client.mock_all_auths();
    client.propose_rules(&other_rules(&s));
    s.at(DELAY - 1);
    let second = other_rules(&s);
    client.propose_rules(&second);
    s.at(2 * DELAY - 2);
    assert_eq!(s.rules(), before);
    s.at(2 * DELAY - 1);
    assert_eq!(s.rules(), second);
}

/// Rules already in force stay so while the next ones wait or are cancelled.
#[test]
fn a_proposal_after_another_applied_does_not_undo_it() {
    let s = Setup::new();
    let client = s.client.mock_all_auths();
    let first = other_rules(&s);
    client.propose_rules(&first);
    s.at(DELAY);
    client.propose_rules(&other_rules(&s));
    assert_eq!(s.rules(), first);
    client.cancel_rules();
    assert_eq!(s.rules(), first);
    s.at(3 * DELAY);
    assert_eq!(s.rules(), first);
}

// ---- The admin ----

/// `accept_admin` with a signature from `signer` alone.
fn accept_signed_by(s: &Setup, signer: &Address) -> Outcome<()> {
    let invoke = MockAuthInvoke {
        contract: &s.client.address,
        fn_name: "accept_admin",
        args: Vec::new(&s.env),
        sub_invokes: &[],
    };
    let auth = MockAuth {
        address: signer,
        invoke: &invoke,
    };
    let client = s.client.mock_auths(core::slice::from_ref(&auth));
    client.try_accept_admin()
}

#[test]
fn a_new_admin_takes_over_in_two_steps_and_after_the_delay() {
    let s = Setup::new();
    let next = Address::generate(&s.env);
    s.client.mock_all_auths().propose_admin(&next);
    let event = AdminProposed {
        admin: next.clone(),
        effective_at: START + DELAY,
    };
    let expected = [event.to_xdr(&s.env, &s.client.address)];
    assert_eq!(s.env.events().all(), expected);
    let pending = PendingAdmin {
        admin: next.clone(),
        effective_at: START + DELAY,
    };
    assert_eq!(s.client.pending_admin(), Some(pending));
    s.at(DELAY - 1);
    assert_rejected(accept_signed_by(&s, &next), Error::TooEarly);
    s.at(DELAY);
    // It does not happen by itself, nor with anybody else's signature.
    assert_eq!(s.client.admin(), s.admin);
    assert_auth_failure(accept_signed_by(&s, &s.admin));
    assert_eq!(accept_signed_by(&s, &next), Ok(Ok(())));
    let event = AdminChanged {
        admin: next.clone(),
    };
    let expected = [event.to_xdr(&s.env, &s.client.address)];
    assert_eq!(s.env.events().all(), expected);
    assert_eq!(s.client.admin(), next);
    assert_eq!(s.client.pending_admin(), None);
    assert_rejected(accept_signed_by(&s, &next), Error::NothingPending);
}

#[test]
fn a_cancelled_admin_cannot_accept() {
    let s = Setup::new();
    let client = s.client.mock_all_auths();
    assert_rejected(client.try_cancel_admin(), Error::NothingPending);
    assert_rejected(client.try_accept_admin(), Error::NothingPending);
    client.propose_admin(&Address::generate(&s.env));
    // Even once the delay has passed, as long as nobody accepted.
    s.at(DELAY + 1);
    client.cancel_admin();
    let expected = [AdminCancelled {}.to_xdr(&s.env, &client.address)];
    assert_eq!(s.env.events().all(), expected);
    assert_eq!(client.pending_admin(), None);
    assert_rejected(client.try_accept_admin(), Error::NothingPending);
    assert_eq!(client.admin(), s.admin);
}

#[test]
fn proposing_another_admin_replaces_the_first_and_starts_the_delay_again() {
    let s = Setup::new();
    let client = s.client.mock_all_auths();
    let (first, second) = (Address::generate(&s.env), Address::generate(&s.env));
    client.propose_admin(&first);
    s.at(DELAY - 1);
    client.propose_admin(&second);
    s.at(DELAY);
    assert_rejected(client.try_accept_admin(), Error::TooEarly);
    s.at(2 * DELAY - 1);
    client.accept_admin();
    assert_eq!(client.admin(), second);
}

/// The old key loses its power with the change, and what it had proposed can
/// still be cancelled by the new one.
#[test]
fn the_new_admin_can_cancel_what_the_old_one_proposed() {
    let s = Setup::new();
    let client = s.client.mock_all_auths();
    let before = s.rules();
    let next = Address::generate(&s.env);
    client.propose_admin(&next);
    s.at(DELAY);
    client.propose_rules(&other_rules(&s));
    assert_eq!(accept_signed_by(&s, &next), Ok(Ok(())));
    let invoke = MockAuthInvoke {
        contract: &s.client.address,
        fn_name: "cancel_rules",
        args: Vec::new(&s.env),
        sub_invokes: &[],
    };
    let signed = |address: &Address| {
        let auth = MockAuth {
            address,
            invoke: &invoke,
        };
        let client = s.client.mock_auths(core::slice::from_ref(&auth));
        client.try_cancel_rules()
    };
    assert_auth_failure(signed(&s.admin));
    assert_eq!(signed(&next), Ok(Ok(())));
    s.at(3 * DELAY);
    assert_eq!(s.rules(), before);
}

/// Every change of the admin keeps the contract alive, like a report.
#[test]
fn a_proposal_outlives_its_delay_in_storage() {
    use soroban_sdk::testutils::storage::Instance as _;
    let calls: [fn(&PriceContractClient, &Rules, &Address); 6] = [
        |c, _, _| c.suspend_reporter(),
        |c, rules, _| c.propose_rules(rules),
        |c, _, _| c.cancel_rules(),
        |c, _, next| c.propose_admin(next),
        |c, _, _| c.cancel_admin(),
        |c, _, _| c.accept_admin(),
    ];
    let s = Setup::new();
    let client = s.client.mock_all_auths();
    let (rules, next) = (other_rules(&s), Address::generate(&s.env));
    let left = || {
        s.env
            .as_contract(&client.address, || s.env.storage().instance().get_ttl())
    };
    for (i, call) in calls.iter().enumerate() {
        if i == 5 {
            client.propose_admin(&next);
            s.at(DELAY);
        }
        // Fewer than 7 days remain.
        let ledger = s.env.ledger().sequence();
        s.env
            .ledger()
            .set_sequence_number(ledger + left().saturating_sub(100_000));
        call(&client, &rules, &next);
        assert_eq!(left(), 518_400, "call {i}");
    }
}

/// One step of a history: who does what, and how long after the last one.
#[derive(Clone, Copy, Debug)]
enum Step {
    ProposeRules,
    CancelRules,
    ProposeAdmin,
    CancelAdmin,
    AcceptAdmin,
    Report,
    Suspend,
}

proptest! {
    #![proptest_config(ProptestConfig {
        failure_persistence: None,
        ..ProptestConfig::with_cases(256)
    })]

    /// Whatever the admin and the reporter sign, in any order and at any time,
    /// the rules in force are the first ones or a set that was proposed at
    /// least five days before and neither cancelled nor replaced while it
    /// waited. The same for the admin, who also has to accept. A suspension of
    /// the reporter works at once, and lasts until rules come into force.
    #[test]
    fn no_sequence_of_calls_changes_a_rule_before_the_delay(
        steps in proptest::collection::vec(
            (
                prop_oneof![
                    3 => Just(Step::ProposeRules), 1 => Just(Step::CancelRules),
                    2 => Just(Step::ProposeAdmin), 1 => Just(Step::CancelAdmin),
                    3 => Just(Step::AcceptAdmin), 1 => Just(Step::Report),
                    1 => Just(Step::Suspend),
                ],
                prop_oneof![3 => 0..2 * DAY, 1 => Just(DELAY - 1), 1 => Just(DELAY), 1 => 0..2 * DELAY],
            ),
            1..30,
        )
    ) {
        let s = Setup::new();
        let client = s.client.mock_all_auths();
        let mut now = START;
        // The model: what is in force, and what waits since when.
        let (mut rules, mut admin) = (s.rules(), s.admin.clone());
        let mut waiting: Option<(Rules, u64)> = None;
        let mut heir: Option<(Address, u64)> = None;
        let mut suspended = false;
        for (step, wait) in steps {
            now += wait;
            s.env.ledger().set_timestamp(now);
            if let Some((next, since)) = waiting.clone() {
                if now - since >= DELAY {
                    rules = next;
                    waiting = None;
                    suspended = false;
                }
            }
            match step {
                Step::ProposeRules => {
                    let next = other_rules(&s);
                    client.propose_rules(&next);
                    waiting = Some((next, now));
                }
                Step::CancelRules => {
                    prop_assert_eq!(client.try_cancel_rules().is_ok(), waiting.is_some());
                    waiting = None;
                }
                Step::ProposeAdmin => {
                    let next = Address::generate(&s.env);
                    client.propose_admin(&next);
                    heir = Some((next, now));
                }
                Step::CancelAdmin => {
                    prop_assert_eq!(client.try_cancel_admin().is_ok(), heir.is_some());
                    heir = None;
                }
                Step::AcceptAdmin => {
                    let ready = heir.clone().filter(|(_, since)| now - since >= DELAY);
                    prop_assert_eq!(client.try_accept_admin().is_ok(), ready.is_some());
                    if let Some((next, _)) = ready {
                        admin = next;
                        heir = None;
                    }
                }
                Step::Report => {
                    let outcome = client.try_report_nav(&ONE, &now);
                    prop_assert!(!suspended || outcome == Err(Ok(Error::ReporterSuspended.into())));
                    prop_assert!(suspended || outcome != Err(Ok(Error::ReporterSuspended.into())));
                }
                Step::Suspend => {
                    client.suspend_reporter();
                    suspended = true;
                }
            }
            prop_assert_eq!(s.rules(), rules.clone());
            prop_assert_eq!(client.admin(), admin.clone());
            prop_assert_eq!(client.reporter_suspended(), suspended);
            let shown = client.pending_rules().map(|p| (p.rules, p.effective_at - DELAY));
            prop_assert_eq!(shown, waiting.clone());
            let shown = client.pending_admin().map(|p| (p.admin, p.effective_at - DELAY));
            prop_assert_eq!(shown, heir.clone());
        }
    }
}

#[test]
fn a_proposal_announces_the_whole_set() {
    let s = Setup::new();
    let rules = other_rules(&s);
    s.client.mock_all_auths().propose_rules(&rules);
    let event = RulesProposed {
        rules,
        effective_at: START + DELAY,
    };
    let expected = [event.to_xdr(&s.env, &s.client.address)];
    assert_eq!(s.env.events().all(), expected);
}
