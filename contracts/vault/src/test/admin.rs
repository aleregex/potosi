//! Replacing the vault's admin, in two steps and after a delay.

use soroban_sdk::{
    testutils::{storage::Instance as _, Events as _, Ledger as _, MockAuth, MockAuthInvoke},
    Address, IntoVal, Val, Vec,
};

use super::*;
use crate::{AdminCancelled, AdminChanged, AdminProposed, PendingAdmin};

/// Written out so that a change is noticed.
const DELAY: u64 = 432_000;

/// Calls a function of the vault with a signature from `signer` alone.
fn signed_by(s: &Setup, signer: &Address, function: &'static str, args: Vec<Val>) -> Outcome {
    let invoke = MockAuthInvoke {
        contract: &s.vault.address,
        fn_name: function,
        args: args.clone(),
        sub_invokes: &[],
    };
    s.env.mock_auths(&[MockAuth {
        address: signer,
        invoke: &invoke,
    }]);
    let outcome = s.invoke(function, args);
    s.env.mock_all_auths();
    outcome
}

fn none(s: &Setup) -> Vec<Val> {
    Vec::new(&s.env)
}

#[track_caller]
fn assert_event(s: &Setup, event: impl soroban_sdk::Event) {
    let found = s.env.events().all().filter_by_contract(&s.vault.address);
    assert_eq!(found, [event.to_xdr(&s.env, &s.vault.address)]);
}

#[test]
fn a_new_admin_takes_over_in_two_steps_and_after_the_delay() {
    let s = Setup::new();
    let next = s.user(0);
    s.vault.propose_admin(&next);
    let effective_at = START + DELAY;
    assert_event(
        &s,
        AdminProposed {
            admin: next.clone(),
            effective_at,
        },
    );
    let pending = PendingAdmin {
        admin: next.clone(),
        effective_at,
    };
    assert_eq!(s.vault.pending_admin(), Some(pending));
    s.at(DELAY - 1);
    let outcome = signed_by(&s, &next, "accept_admin", none(&s));
    assert_eq!(outcome, Err(Error::TooEarly.into()));
    s.at(DELAY);
    assert_eq!(s.vault.admin(), s.admin);
    // Not with the old admin's signature.
    assert!(signed_by(&s, &s.admin, "accept_admin", none(&s)).is_err());
    assert_eq!(s.vault.admin(), s.admin);
    assert_eq!(signed_by(&s, &next, "accept_admin", none(&s)), Ok(()));
    assert_event(
        &s,
        AdminChanged {
            admin: next.clone(),
        },
    );
    assert_eq!(s.vault.admin(), next);
    assert_eq!(s.vault.pending_admin(), None);
    // The old key has no power left, and the new one has all of it.
    assert!(signed_by(&s, &s.admin, "pause", none(&s)).is_err());
    assert_eq!(signed_by(&s, &next, "pause", none(&s)), Ok(()));
}

#[test]
fn only_the_admin_proposes_and_cancels() {
    let s = Setup::new();
    let (next, stranger) = (s.user(0), s.user(0));
    let args: Vec<Val> = (next.clone(),).into_val(&s.env);
    assert!(signed_by(&s, &stranger, "propose_admin", args.clone()).is_err());
    assert_eq!(s.vault.pending_admin(), None);
    assert_eq!(signed_by(&s, &s.admin, "propose_admin", args), Ok(()));
    assert!(signed_by(&s, &next, "cancel_admin", none(&s)).is_err());
    assert!(s.vault.pending_admin().is_some());
    assert_eq!(signed_by(&s, &s.admin, "cancel_admin", none(&s)), Ok(()));
    assert_eq!(s.vault.pending_admin(), None);
}

#[test]
fn a_cancelled_admin_cannot_accept() {
    let s = Setup::new();
    let nothing = Err(Error::NothingPending.into());
    assert_eq!(s.invoke("cancel_admin", none(&s)), nothing);
    assert_eq!(s.invoke("accept_admin", none(&s)), nothing);
    s.vault.propose_admin(&s.user(0));
    // Even once the delay has passed, as long as nobody accepted.
    s.at(DELAY + 1);
    s.vault.cancel_admin();
    assert_event(&s, AdminCancelled {});
    assert_eq!(s.invoke("accept_admin", none(&s)), nothing);
    assert_eq!(s.vault.admin(), s.admin);
}

#[test]
fn proposing_another_admin_starts_the_delay_again() {
    let s = Setup::new();
    let (first, second) = (s.user(0), s.user(0));
    s.vault.propose_admin(&first);
    s.at(DELAY - 1);
    s.vault.propose_admin(&second);
    s.at(DELAY);
    let early = Err(Error::TooEarly.into());
    assert_eq!(s.invoke("accept_admin", none(&s)), early);
    s.at(2 * DELAY - 1);
    s.vault.accept_admin();
    assert_eq!(s.vault.admin(), second);
}

/// A proposal has to outlive its delay, so it renews the contract's lifetime.
#[test]
fn every_step_keeps_the_vault_alive() {
    let calls: [fn(&Setup, &Address); 3] = [
        |s, next| s.vault.propose_admin(next),
        |s, _| s.vault.cancel_admin(),
        |s, _| s.vault.accept_admin(),
    ];
    let s = Setup::new();
    let next = s.user(0);
    let left = || {
        s.env
            .as_contract(&s.vault.address, || s.env.storage().instance().get_ttl())
    };
    for (i, call) in calls.iter().enumerate() {
        if i == 2 {
            s.vault.propose_admin(&next);
            s.at(DELAY);
        }
        let ledger = s.env.ledger().sequence();
        let later = ledger + left().saturating_sub(100_000);
        s.env.ledger().set_sequence_number(later);
        call(&s, &next);
        assert_eq!(left(), 518_400, "call {i}");
    }
}
