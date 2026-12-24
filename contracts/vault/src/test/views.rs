//! Constructor, views and events.

use soroban_sdk::{
    testutils::{
        storage::{Instance as _, Persistent as _},
        Events as _, Ledger as _,
    },
    Event,
};

use super::*;
use crate::{
    Config, Contracts, Deposited, IssuancePaused, IssuanceResumed, Minted, Paid, Repaid, Vault,
    Withdrawn,
};

#[test]
fn starts_empty_and_open() {
    let config = Config {
        account_cap: 5,
        total_cap: 7,
    };
    let s = Setup::with_caps(config.clone());
    let nobody = s.user(0);
    let contracts = Contracts {
        bond: s.bond.address.clone(),
        ptsi: s.ptsi.address.clone(),
        price: s.price.address.clone(),
    };
    assert_eq!(s.vault.contracts(), contracts);
    assert_eq!(s.vault.config(), config);
    assert_eq!(s.vault.admin(), s.admin);
    assert!(!s.vault.paused());
    let state = s.state(&nobody);
    assert_eq!(state.totals.collateral, 0);
    assert_eq!(state.totals.debt, 0);
    assert_eq!(state.totals.reserve, 0);
    assert_eq!(state.position.collateral, 0);
    assert_eq!(state.position.debt, 0);
    assert_eq!(state.position.state, PositionState::Active);
}

fn deploy_with(config: Config, bond_twice: bool) {
    Setup::deploy(config, |env, (admin, bond, ptsi, price, config)| {
        let ptsi = if bond_twice { bond } else { ptsi };
        env.register(Vault, (admin, bond, ptsi, price, config))
    });
}

#[test]
#[should_panic(expected = "Error(Contract, #303)")]
fn a_negative_account_cap_is_refused() {
    let account_cap = -1;
    deploy_with(
        Config {
            account_cap,
            ..NO_CAPS
        },
        false,
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #303)")]
fn a_negative_total_cap_is_refused() {
    let total_cap = -1;
    deploy_with(
        Config {
            total_cap,
            ..NO_CAPS
        },
        false,
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #303)")]
fn the_bond_cannot_double_as_ptsi() {
    deploy_with(NO_CAPS, true);
}

#[track_caller]
fn assert_event(s: &Setup, event: impl Event) {
    let found = s.env.events().all().filter_by_contract(&s.vault.address);
    assert_eq!(found, [event.to_xdr(&s.env, &s.vault.address)]);
}

#[test]
fn every_operation_emits_one_event() {
    let s = Setup::new();
    let user = s.user(1_000 * UNIT);
    let to = s.supplier.clone();

    s.vault.deposit(&user, &(500 * UNIT));
    s.vault.deposit(&user, &(500 * UNIT));
    assert_event(
        &s,
        Deposited {
            user: user.clone(),
            amount: 500 * UNIT,
            collateral: 1_000 * UNIT,
        },
    );
    s.vault.mint(&user, &7);
    assert_event(
        &s,
        Minted {
            user: user.clone(),
            amount: 7,
            debt: 7,
            price: NAV,
        },
    );
    s.vault.pay(&user, &to, &3);
    assert_event(
        &s,
        Paid {
            user: user.clone(),
            to,
            amount: 3,
            debt: 10,
            price: NAV,
        },
    );
    s.vault.repay(&user, &4);
    assert_event(
        &s,
        Repaid {
            user: user.clone(),
            amount: 4,
            debt: 6,
        },
    );
    s.vault.withdraw(&user, &UNIT);
    assert_event(
        &s,
        Withdrawn {
            user,
            amount: UNIT,
            collateral: 999 * UNIT,
        },
    );
    s.vault.pause();
    assert_event(&s, IssuancePaused {});
    s.vault.unpause();
    assert_event(&s, IssuanceResumed {});
}

/// Every operation renews the position it touches and the vault itself.
#[test]
fn operations_extend_the_lifetime_of_the_storage() {
    let s = Setup::new();
    let user = s.position(UNIT, 0);
    let ttls = || {
        s.env.as_contract(&s.vault.address, || {
            let store = s.env.storage();
            let position = crate::storage::DataKey::Position(user.clone());
            let ttl = store.persistent().get_ttl(&position);
            (ttl, store.instance().get_ttl(), store.max_ttl())
        })
    };
    let (position, instance, max) = ttls();
    assert_eq!((position, instance), (max, max));

    // About 35 days later both are lower, and the next operation renews them.
    let later = s.env.ledger().sequence() + 600_000;
    s.env.ledger().set_sequence_number(later);
    assert_eq!(ttls(), (max - 600_000, max - 600_000, max));
    s.accept(Op::Withdraw, &user, 1);
    assert_eq!(ttls(), (max, max, max));
}
