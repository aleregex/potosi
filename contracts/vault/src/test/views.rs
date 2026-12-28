//! Constructor, views and events.

use soroban_sdk::{testutils::Events as _, Event};

use super::*;
use crate::{
    Config, Contracts, Deposited, ExitOnlySet, Health, IssuancePaused, IssuanceResumed, Minted,
    OverLimitCleared, OverLimitStarted, Paid, PositionClosed, Redeemed, RedeemedFrom, Repaid, Sold,
    Vault, Withdrawn,
};

#[test]
fn starts_empty_and_open() {
    let config = Config {
        account_cap: 5,
        total_cap: 7,
        ..NO_CAPS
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
    assert_eq!(state.totals.sold, 0);
    assert_eq!(state.totals.surplus, 0);
    assert_eq!(state.over_limit_since, None);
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

/// Each number of the configuration has a lowest and a highest value, written
/// out here, and not one more.
macro_rules! is_bounded {
    ($name:ident, $field:ident, $lowest:expr, $highest:expr) => {
        mod $name {
            use super::*;

            fn deploy($field: impl TryInto<u64>) {
                let value: u64 = $field.try_into().ok().unwrap();
                let $field = value.try_into().unwrap();
                deploy_with(Config { $field, ..NO_CAPS }, false);
            }

            #[test]
            fn accepts_both_ends() {
                deploy($lowest);
                deploy($highest);
            }

            #[test]
            #[should_panic(expected = "Error(Contract, #303)")]
            fn refuses_one_more() {
                deploy($highest + 1);
            }

            #[test]
            #[should_panic(expected = "Error(Contract, #303)")]
            fn refuses_one_less() {
                // Zero has nothing below it: a value far too high instead.
                deploy(if $lowest == 0 { 10_001 } else { $lowest - 1 });
            }
        }
    };
}
is_bounded!(sell_fee, sell_fee_bps, 0u64, 100u64);
is_bounded!(redeem_fee, redeem_fee_bps, 0u64, 100u64);
is_bounded!(
    redeem_from_min_ltv,
    redeem_from_min_ltv_bps,
    8_000u64,
    10_000u64
);
is_bounded!(close_bonus, close_bonus_bps, 0u64, 500u64);
is_bounded!(close_delay, close_delay_secs, DAY, 7 * DAY);

/// The share of the close line, with whatever bonus.
fn deploy_with_line(close_ltv_bps: u32, close_bonus_bps: u32) {
    let config = Config {
        close_ltv_bps,
        close_bonus_bps,
        ..NO_CAPS
    };
    deploy_with(config, false);
}

mod close_line {
    use super::*;

    #[test]
    fn accepts_the_whole_value_without_a_bonus() {
        deploy_with_line(10_000, 0);
    }

    #[test]
    #[should_panic(expected = "Error(Contract, #303)")]
    fn refuses_zero() {
        deploy_with_line(0, 0);
    }

    /// The price contract lends up to 90%, so a lower line would put full
    /// loans over it from the first second.
    #[test]
    fn accepts_what_the_price_contract_lends_at_most() {
        deploy_with_line(9_000, 200);
    }

    #[test]
    #[should_panic(expected = "Error(Contract, #303)")]
    fn refuses_one_point_less_than_that() {
        deploy_with_line(8_999, 200);
    }

    #[test]
    #[should_panic(expected = "Error(Contract, #303)")]
    fn refuses_more_than_the_value() {
        deploy_with_line(10_001, 0);
    }

    /// 98.03% x 1.02 is 99.99%, and 98.04% x 1.02 is 100.0008%.
    #[test]
    fn accepts_the_last_share_with_room_for_the_bonus() {
        deploy_with_line(9_803, 200);
    }

    #[test]
    #[should_panic(expected = "Error(Contract, #303)")]
    fn refuses_a_share_without_room_for_the_bonus() {
        deploy_with_line(9_804, 200);
    }

    /// 95.23% x 1.05 is 99.99%, and 95.24% x 1.05 is 100.002%.
    #[test]
    fn accepts_the_last_share_with_room_for_the_largest_bonus() {
        deploy_with_line(9_523, 500);
    }

    #[test]
    #[should_panic(expected = "Error(Contract, #303)")]
    fn refuses_a_share_without_room_for_the_largest_bonus() {
        deploy_with_line(9_524, 500);
    }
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
    s.vault.set_exit_only(&true);
    assert_event(&s, ExitOnlySet { on: true });
}

#[test]
fn sales_and_redemptions_emit_one_event() {
    let s = Setup::new();
    let seller = s.user(1_000 * UNIT);
    s.vault.sell(&seller, &(1_000 * UNIT));
    assert_event(
        &s,
        Sold {
            user: seller.clone(),
            amount: 1_000 * UNIT,
            paid: 10_828_300_000,
            fee: 21_700_000,
            price: NAV,
        },
    );
    s.vault.redeem(&seller, &(100 * UNIT));
    assert_event(
        &s,
        Redeemed {
            caller: seller.clone(),
            amount: 100 * UNIT,
            bonds: 920_737_327,
            fee: 921_659,
            price: NAV,
        },
    );
}

#[test]
fn redeeming_from_a_position_emits_what_it_lost() {
    let s = Setup::new();
    let target = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(100 * UNIT);
    s.fund_reserve(UNIT);
    s.vault.redeem_from(&caller, &(100 * UNIT), &target);
    let collateral_taken = 921_658_986 - UNIT;
    assert_event(
        &s,
        RedeemedFrom {
            caller,
            target,
            amount: 100 * UNIT,
            bonds: 920_737_327,
            fee: 921_659,
            price: NAV,
            collateral_taken,
            debt_lowered: collateral_taken * NAV / UNIT,
        },
    );
}

#[test]
fn closing_emits_one_event_per_stage() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(LIMIT_1000);
    let none: [soroban_sdk::xdr::ContractEvent; 0] = [];
    let start = || OverLimitStarted {
        user: user.clone(),
        since: s.env.ledger().timestamp(),
    };

    s.vault.close(&caller, &user);
    let events = s.env.events().all().filter_by_contract(&s.vault.address);
    assert_eq!(events, none, "nothing to clear");
    s.fall_at(42 * HOUR);
    s.vault.close(&caller, &user);
    assert_event(&s, start());
    s.move_nav(NAV);
    s.vault.close(&caller, &user);
    assert_event(&s, OverLimitCleared { user: user.clone() });

    s.fall_at(100 * HOUR);
    s.vault.close(&caller, &user);
    assert_event(&s, start());
    s.at(124 * HOUR);
    s.vault.close(&caller, &user);
    let closed = PositionClosed {
        user: user.clone(),
        caller,
        debt: LIMIT_1000,
        seized: 9_222_500_000,
        price: FALLEN,
    };
    let vault = &s.vault.address;
    let found = s.env.events().all().filter_by_contract(vault);
    let cleared = OverLimitCleared { user };
    assert_eq!(
        found,
        [cleared.to_xdr(&s.env, vault), closed.to_xdr(&s.env, vault)]
    );
}

/// Whatever operation clears the clock says so, once.
#[test]
fn every_operation_that_clears_the_clock_emits_it() {
    for op in [Op::Mint, Op::Pay, Op::Withdraw, Op::Repay] {
        let s = Setup::new();
        let user = s.position(1_000 * UNIT, LIMIT_1000);
        s.fall_at(42 * HOUR);
        s.vault.close(&user, &user);
        s.move_nav(NAV + 10_000);
        let amount = if op == Op::Repay { LIMIT_1000 } else { 1 };
        let clears = |expected: usize| {
            s.accept(op, &user, amount);
            let cleared = OverLimitCleared { user: user.clone() };
            let vault = &s.vault.address;
            let cleared = cleared.to_xdr(&s.env, vault);
            let found = s.env.events().all().filter_by_contract(vault);
            let count = found.events().iter().filter(|e| **e == cleared).count();
            assert_eq!(count, expected, "{op:?}");
        };
        clears(1);
        if op != Op::Repay {
            clears(0);
        }
    }
}

#[test]
fn health_compares_the_books_with_the_bonds_held() {
    let s = Setup::new();
    let healthy = |bonds| Health {
        bonds_expected: bonds,
        bonds_held: bonds,
        shortfall: 0,
        frozen: false,
    };
    assert_eq!(s.vault.health(), healthy(0));
    s.position(1_000 * UNIT, 0);
    s.fund_reserve(10 * UNIT);
    assert_eq!(s.vault.health(), healthy(1_010 * UNIT));

    s.bond.clawback(&s.vault.address, &(3 * UNIT));
    s.bond.freeze(&s.vault.address);
    let expected = Health {
        bonds_held: 1_007 * UNIT,
        frozen: true,
        ..healthy(1_010 * UNIT)
    };
    assert_eq!(s.vault.health(), expected);
}
