//! How long storage lives. The expected ledgers are written out here, and not
//! taken from `storage.rs`, so that a change there does not pass unnoticed.

use soroban_sdk::testutils::{
    storage::{Instance as _, Persistent as _},
    Ledger as _,
};

use super::*;
use crate::storage::DataKey;

/// 30 days of ledgers, at 5 seconds each.
const THIRTY_DAYS: u32 = 518_400;
/// 7 days.
const SEVEN_DAYS: u32 = 120_960;

/// Ledgers left for the instance and for one persistent entry.
fn ttls(s: &Setup, key: &DataKey) -> (u32, u32) {
    s.env.as_contract(&s.vault.address, || {
        let store = s.env.storage();
        (store.instance().get_ttl(), store.persistent().get_ttl(key))
    })
}

fn pass_ledgers(s: &Setup, ledgers: u32) {
    let sequence = s.env.ledger().sequence();
    s.env.ledger().set_sequence_number(sequence + ledgers);
}

#[test]
fn an_operation_extends_for_30_days_and_not_for_the_maximum() {
    let s = Setup::new();
    let user = s.position(UNIT, 0);
    let position = DataKey::Position(user.clone());
    assert_eq!(ttls(&s, &position), (THIRTY_DAYS, THIRTY_DAYS));
    let max = s
        .env
        .as_contract(&s.vault.address, || s.env.storage().max_ttl());
    assert!(max > 10 * THIRTY_DAYS);

    // Soon after, and until 7 days remain, nothing is extended.
    let soon = 100;
    pass_ledgers(&s, soon);
    s.accept(Op::Withdraw, &user, 1);
    let left = THIRTY_DAYS - soon;
    assert_eq!(ttls(&s, &position), (left, left));
    pass_ledgers(&s, left - SEVEN_DAYS - 1);
    s.accept(Op::Withdraw, &user, 1);
    let left = SEVEN_DAYS + 1;
    assert_eq!(ttls(&s, &position), (left, left));

    // With less than 7 days it is 30 again.
    pass_ledgers(&s, 2);
    s.accept(Op::Withdraw, &user, 1);
    assert_eq!(ttls(&s, &position), (THIRTY_DAYS, THIRTY_DAYS));
}

/// The clock of `close`, the mark of a clawback and the agent.
#[test]
fn every_other_entry_lives_as_long_as_the_position() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, LIMIT_1000);
    s.vault.set_agent(&user, &s.supplier, &LIMITS);
    s.fall_at(42 * HOUR);
    s.vault.close(&user, &user);
    s.bond.freeze(&user);
    s.bond.clawback(&s.vault.address, &1);
    s.vault.sync_freeze(&user);
    for key in [
        DataKey::OverLimitSince(user.clone()),
        DataKey::ClawedBack(user.clone()),
        DataKey::Agent(user.clone()),
    ] {
        assert_eq!(ttls(&s, &key), (THIRTY_DAYS, THIRTY_DAYS));
    }
}

/// A network with a lower maximum is not asked for more than it allows.
#[test]
fn a_lower_network_maximum_is_respected() {
    for max in [THIRTY_DAYS / 2, SEVEN_DAYS / 2] {
        let s = Setup::new();
        let user = s.user(UNIT);
        s.env.ledger().set_max_entry_ttl(max);
        s.accept(Op::Deposit, &user, UNIT);
        let allowed = s
            .env
            .as_contract(&s.vault.address, || s.env.storage().max_ttl());
        assert!(allowed <= max);
        let (_, position) = ttls(&s, &DataKey::Position(user));
        assert_eq!(position, allowed);
    }
}
