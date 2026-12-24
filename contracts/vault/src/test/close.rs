//! Closing a position that stays over the close line.

use soroban_sdk::{testutils::Ledger as _, Address};

use super::*;

/// When the price falls in these tests.
const OVER: u64 = 42 * HOUR;

/// A full position, reported as over the line at `OVER`, and somebody with
/// enough PTSI to close it.
fn reported(s: &Setup) -> (Address, Address) {
    let user = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(LIMIT_1000);
    s.fall_at(OVER);
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert_eq!(s.vault.over_limit_since(&user), Some(START + OVER));
    (caller, user)
}

#[test]
fn a_healthy_position_does_not_change() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, LIMIT_1000);
    let empty = s.user(0);
    let caller = s.holder(LIMIT_1000);
    // The limit is still exactly the debt at 12 hours.
    for elapsed in [0, 12 * HOUR] {
        s.at(elapsed);
        for position in [&user, &empty] {
            let before = (s.state(&caller), s.state(position));
            assert_eq!(s.close(&caller, position), Ok(()));
            assert_eq!((s.state(&caller), s.state(position)), before);
        }
    }
}

#[test]
fn the_first_call_only_starts_the_clock() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(LIMIT_1000);
    s.fall_at(OVER);
    let before = (s.state(&caller), s.state(&user));
    assert_eq!(s.close(&caller, &user), Ok(()));
    let (caller_after, mut user_after) = (s.state(&caller), s.state(&user));
    assert_eq!(user_after.over_limit_since, Some(START + OVER));
    user_after.over_limit_since = None;
    assert_eq!((caller_after, user_after), before);
}

#[test]
fn executes_at_exactly_24_hours() {
    let s = Setup::new();
    let (caller, user) = reported(&s);
    s.reject_close(&caller, &user, Error::NotClosable);
    s.at(OVER + DAY - 1);
    s.reject_close(&caller, &user, Error::NotClosable);

    s.at(OVER + DAY);
    let before = s.state(&user);
    assert_eq!(s.close(&caller, &user), Ok(()));
    let after = s.state(&user);
    // The debt is worth 976.50 / 1.08 bonds, plus 2%.
    let seized = 9_222_500_000;
    let left = 1_000 * UNIT - seized;
    let position = Position {
        collateral: left,
        debt: 0,
        state: PositionState::Active,
    };
    assert_eq!(after.position, position);
    assert_eq!(after.over_limit_since, None);
    let totals = Totals {
        collateral: before.totals.collateral - seized,
        debt: before.totals.debt - LIMIT_1000,
        ..before.totals
    };
    assert_eq!(after.totals, totals);
    assert_eq!(after.supply, before.supply - LIMIT_1000);
    assert_eq!(after.vault_bonds, before.vault_bonds - seized);
    assert_eq!(after.user_ptsi, before.user_ptsi);
    assert_eq!(s.bond.balance(&caller), seized);
    assert_eq!(s.ptsi.balance(&caller), 0);

    // What was not seized is still the user's.
    let over = left + 1;
    s.reject(Op::Withdraw, &user, over, Error::InsufficientCollateral);
    s.accept(Op::Withdraw, &user, left);
}

/// Unlike sales and redemptions, bonds are seized at the mint price.
#[test]
fn seizes_at_the_mint_price() {
    let s = Setup::new();
    let (caller, user) = reported(&s);
    s.at(OVER + DAY);
    s.set_oracles(FALLEN - 50_000);
    assert_eq!(s.price.mint_price(), 10_750_000);
    assert_eq!(s.close(&caller, &user), Ok(()));
    // 976.5 x 1.02 / 1.075 = 926.53953488..., rounded down.
    assert_eq!(s.bond.balance(&caller), 9_265_395_348);
}

#[test]
fn the_caller_needs_ptsi_for_the_whole_debt() {
    let s = Setup::new();
    let (caller, user) = reported(&s);
    s.at(OVER + DAY);
    s.ptsi.transfer(&caller, &s.supplier, &1);
    s.reject_close(&caller, &user, Error::InsufficientBalance);
    s.ptsi.transfer(&s.supplier, &caller, &1);
    assert_eq!(s.close(&caller, &user), Ok(()));
}

#[test]
fn a_position_that_recovered_gets_its_clock_cleared() {
    let s = Setup::new();
    let (caller, user) = reported(&s);
    s.at(OVER + DAY);
    s.move_nav(NAV);
    let before = s.state(&user);
    assert_eq!(s.close(&caller, &user), Ok(()));
    let after = s.state(&user);
    assert_eq!(after.over_limit_since, None);
    assert_eq!(after.position, before.position);

    // The next time it starts from zero.
    s.fall_at(2 * OVER + DAY);
    assert_eq!(s.close(&caller, &user), Ok(()));
    s.reject_close(&caller, &user, Error::NotClosable);
}

/// Documented limit: nobody touched the position while it was healthy, so the
/// old clock still counts.
#[test]
fn an_unnoticed_recovery_keeps_the_clock() {
    let s = Setup::new();
    let (caller, user) = reported(&s);
    s.move_nav(NAV);
    s.fall_at(2 * OVER);
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert_eq!(s.vault.position(&user).debt, 0);
}

/// Nothing can be borrowed against data this old, and the line still holds:
/// it uses the last official value, as long as the oracles agree with it.
#[test]
fn old_data_neither_stops_nor_causes_a_closing() {
    let s = Setup::new();
    let full = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(2 * LIMIT_1000);
    s.fall_at(OVER);
    // 971.50 of debt is under the line of 972.00.
    s.accept(Op::Repay, &full, 5 * UNIT);
    let user = s.position(1_000 * UNIT, 9_720_000_000);
    s.set_oracles(FALLEN - 10_000);
    s.at(OVER + 96 * HOUR + 1);
    assert_eq!(s.price.max_ltv_bps(), 0);
    s.reject(Op::Mint, &user, 1, Error::StalePrice);
    // At 1.0790000 the line is 971.10: both are over it now.
    for position in [&user, &full] {
        assert_eq!(s.close(&caller, position), Ok(()));
        s.reject_close(&caller, position, Error::NotClosable);
    }
    // Back at the last official value only one of them is.
    s.set_oracles(FALLEN);
    assert_eq!(s.close(&caller, &full), Ok(()));
    assert_eq!(s.vault.over_limit_since(&full), None);
    s.set_oracles(FALLEN - 10_000);
    s.at(OVER + 120 * HOUR + 1);
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert_eq!(s.vault.position(&user).debt, 0);
    assert_eq!(s.vault.position(&full).debt, 9_715_000_000);
}

#[test]
fn never_executes_without_a_trustworthy_price() {
    let s = Setup::new();
    let (caller, user) = reported(&s);
    s.at(OVER + DAY);
    s.set_oracles(NAV * 98 / 100);
    s.reject_close(&caller, &user, Error::PriceDeviation);
    s.set_oracles(0);
    s.reject_close(&caller, &user, Error::NotEnoughOracles);
}

/// After a fall of the official value the bonds do not cover the bonus.
#[test]
fn never_seizes_more_than_the_collateral() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(LIMIT_1000);
    // 976.50 of debt against 990.00 of bonds: 2% more would be 996.03.
    s.move_nav(9_900_000);
    assert_eq!(s.close(&caller, &user), Ok(()));
    s.env
        .ledger()
        .set_timestamp(s.env.ledger().timestamp() + DAY);
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert_eq!(s.bond.balance(&caller), 1_000 * UNIT);
    let position = s.vault.position(&user);
    assert_eq!((position.collateral, position.debt), (0, 0));
}

#[test]
fn works_while_paused() {
    let s = Setup::new();
    s.vault.pause();
    s.vault.unpause();
    let (caller, user) = reported(&s);
    s.vault.pause();
    s.at(OVER + DAY);
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert_eq!(s.vault.position(&user).debt, 0);
}

#[test]
fn stops_while_the_position_or_the_vault_is_frozen() {
    let s = Setup::new();
    let (caller, user) = reported(&s);
    s.at(OVER + DAY);
    s.bond.freeze(&user);
    s.reject_close(&caller, &user, Error::PositionFrozen);
    s.bond.freeze(&s.vault.address);
    s.reject_close(&caller, &user, Error::VaultFrozen);
    s.bond.unfreeze(&user);
    s.bond.unfreeze(&s.vault.address);
    s.store_as_frozen(&user);
    s.reject_close(&caller, &user, Error::PositionFrozen);
}

/// At every stage, and even when there is nothing to pay.
#[test]
fn a_frozen_caller_cannot_close() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(LIMIT_1000);
    s.bond.freeze(&caller);
    s.reject_close(&caller, &user, Error::PositionFrozen);
    s.fall_at(OVER);
    s.reject_close(&caller, &user, Error::PositionFrozen);
    s.bond.unfreeze(&caller);
    assert_eq!(s.close(&caller, &user), Ok(()));
    s.at(OVER + DAY);
    s.bond.freeze(&caller);
    s.reject_close(&caller, &user, Error::PositionFrozen);
    s.bond.unfreeze(&caller);
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert_eq!(s.vault.position(&user).debt, 0);
}

#[test]
fn a_user_can_close_their_own_position() {
    let s = Setup::new();
    let (_, user) = reported(&s);
    s.at(OVER + DAY);
    assert_eq!(s.close(&user, &user), Ok(()));
    let state = s.state(&user);
    assert_eq!(state.position.collateral, 777_500_000);
    assert_eq!(state.user_bonds, 19_222_500_000);
    assert_eq!(state.user_ptsi, 0);
}

#[test]
fn repaying_everything_clears_the_clock_and_a_part_does_not() {
    let s = Setup::new();
    let (caller, user) = reported(&s);
    s.accept(Op::Repay, &user, LIMIT_1000 - 1);
    s.accept(Op::Deposit, &user, 1);
    assert_eq!(s.vault.over_limit_since(&user), Some(START + OVER));
    s.accept(Op::Repay, &user, 1);
    assert_eq!(s.vault.over_limit_since(&user), None);
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert_eq!(s.vault.over_limit_since(&user), None);
}

/// No operation leaves a clock without debt, so the test stores one.
#[test]
fn a_deposit_clears_a_clock_without_debt() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 0);
    s.env.as_contract(&s.vault.address, || {
        crate::storage::start_clock(&s.env, &user, START);
    });
    s.accept(Op::Deposit, &user, 1);
    assert_eq!(s.vault.over_limit_since(&user), None);
}

/// Each of these proves the position is not over the line, so the next time it
/// is, the whole delay starts again.
#[test]
fn using_a_recovered_position_clears_its_clock() {
    for op in [Op::Mint, Op::Pay, Op::Withdraw] {
        let s = Setup::new();
        let (caller, user) = reported(&s);
        // A slightly higher value, so that there is room for one unit.
        s.move_nav(NAV + 10_000);
        assert!(s.vault.over_limit_since(&user).is_some());
        s.accept(op, &user, 1);
        assert_eq!(s.vault.over_limit_since(&user), None, "{op:?}");

        // The second time, well over 24 hours after the first report.
        s.ptsi.transfer(&s.holder(UNIT), &caller, &UNIT);
        s.fall_at(2 * OVER);
        assert_eq!(s.close(&caller, &user), Ok(()));
        let since = START + 2 * OVER;
        assert_eq!(s.vault.over_limit_since(&user), Some(since));
        s.at(2 * OVER + DAY - 1);
        s.reject_close(&caller, &user, Error::NotClosable);
        s.at(2 * OVER + DAY);
        assert_eq!(s.close(&caller, &user), Ok(()));
        assert_eq!(s.vault.position(&user).debt, 0);
    }
}

/// A rejected operation proves nothing.
#[test]
fn a_rejected_operation_keeps_the_clock() {
    let s = Setup::new();
    let (_, user) = reported(&s);
    for op in [Op::Mint, Op::Pay, Op::Withdraw] {
        s.reject(op, &user, 1, Error::AboveLimit);
    }
    assert_eq!(s.vault.over_limit_since(&user), Some(START + OVER));
}
