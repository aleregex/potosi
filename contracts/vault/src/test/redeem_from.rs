//! Redeeming PTSI when the reserve is not enough.

use super::*;

/// 100 PTSI at 1.0850000: bonds taken, and bonds received after the fee.
const GROSS: i128 = 921_658_986;
const OUT: i128 = 920_737_327;
/// 80% of what 1,000 bonds are worth.
const DEBT_AT_80: i128 = 8_680_000_000;
/// The least PTSI that redeems anything at 1.0850000: two units of bond, one
/// of them for the fee.
const DUST: i128 = 3;

#[test]
fn an_empty_reserve_takes_everything_from_the_target() {
    let s = Setup::new();
    let target = s.position(1_000 * UNIT, LIMIT_1000);
    let other = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(100 * UNIT);
    let (before, untouched) = (s.state(&target), s.vault.position(&other));
    assert_eq!(s.redeem_from(&caller, 100 * UNIT, &target), Ok(()));
    let after = s.state(&target);

    // 92.1658986 bonds are worth 99.9999999 PTSI.
    let lowered = 100 * UNIT - 1;
    assert_eq!(after.position.collateral, 1_000 * UNIT - GROSS);
    assert_eq!(after.position.debt, LIMIT_1000 - lowered);
    assert_eq!(after.user_bonds, before.user_bonds);
    assert_eq!(after.user_ptsi, before.user_ptsi);
    assert_eq!(s.vault.position(&other), untouched);
    let totals = Totals {
        collateral: before.totals.collateral - GROSS,
        debt: before.totals.debt - lowered,
        reserve: GROSS - OUT,
        sold: 0,
        surplus: 1,
    };
    assert_eq!(after.totals, totals);
    assert_eq!(s.bond.balance(&caller), OUT);
    assert_eq!(s.ptsi.balance(&caller), 0);
    assert_eq!(after.supply, before.supply - 100 * UNIT);
}

#[test]
fn the_reserve_goes_first() {
    let s = Setup::new();
    let target = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(100 * UNIT);
    s.fund_reserve(50 * UNIT);
    let before = s.vault.totals();
    let supply = s.ptsi.total_supply();
    assert_eq!(s.redeem_from(&caller, 100 * UNIT, &target), Ok(()));
    assert_eq!(s.ptsi.total_supply(), supply - 100 * UNIT);

    let taken = GROSS - 50 * UNIT;
    let lowered = taken * NAV / UNIT;
    let position = s.vault.position(&target);
    assert_eq!(position.collateral, 1_000 * UNIT - taken);
    assert_eq!(position.debt, LIMIT_1000 - lowered);
    let totals = Totals {
        collateral: before.collateral - taken,
        debt: before.debt - lowered,
        reserve: GROSS - OUT,
        // The sale paid less than its bonds are worth, so cancelling all of
        // it does not make up for what did not cancel debt.
        sold: 0,
        surplus: 100 * UNIT - lowered - before.sold,
    };
    assert_eq!(s.vault.totals(), totals);
    assert_eq!(s.bond.balance(&caller), OUT);
}

#[test]
fn is_only_for_when_the_reserve_is_not_enough() {
    let s = Setup::new();
    let target = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(200 * UNIT);
    s.fund_reserve(GROSS);
    s.reject_from(&caller, 100 * UNIT, &target, Error::ReserveSufficient);
    s.fund_reserve(1);
    s.reject_from(&caller, 100 * UNIT, &target, Error::ReserveSufficient);
}

#[test]
fn a_reserve_one_unit_short_takes_one_unit_from_the_target() {
    let s = Setup::new();
    let target = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(100 * UNIT);
    s.fund_reserve(GROSS - 1);
    s.reject(Op::Redeem, &caller, 100 * UNIT, Error::NotEnoughBacking);
    assert_eq!(s.redeem_from(&caller, 100 * UNIT, &target), Ok(()));
    let position = s.vault.position(&target);
    assert_eq!(position.collateral, 1_000 * UNIT - 1);
    assert_eq!(position.debt, LIMIT_1000 - 1);
}

#[test]
fn a_target_at_exactly_80_percent_is_not_eligible() {
    let s = Setup::new();
    let target = s.position(1_000 * UNIT, DEBT_AT_80);
    let caller = s.holder(100 * UNIT);
    s.reject_from(&caller, 100 * UNIT, &target, Error::TargetNotEligible);
    s.accept(Op::Mint, &target, 1);
    assert_eq!(s.redeem_from(&caller, 100 * UNIT, &target), Ok(()));
}

/// Eligibility uses the price of the redemption, which the oracles never lower.
#[test]
fn a_lower_median_does_not_make_a_target_eligible() {
    let s = Setup::new();
    let target = s.position(1_000 * UNIT, DEBT_AT_80);
    let caller = s.holder(100 * UNIT);
    s.set_oracles(NAV - 50_000);
    s.reject_from(&caller, 100 * UNIT, &target, Error::TargetNotEligible);
}

/// A higher market price makes the same debt a smaller share of the bonds.
#[test]
fn a_higher_median_protects_a_target_just_over_the_line() {
    let s = Setup::new();
    let target = s.position(1_000 * UNIT, DEBT_AT_80 + UNIT);
    let caller = s.holder(100 * UNIT);
    s.set_oracles(NAV + 50_000);
    s.reject_from(&caller, 100 * UNIT, &target, Error::TargetNotEligible);
    s.set_oracles(NAV);
    assert_eq!(s.redeem_from(&caller, 100 * UNIT, &target), Ok(()));
}

#[test]
fn a_target_without_debt_or_position_is_not_eligible() {
    let s = Setup::new();
    let caller = s.holder(100 * UNIT);
    for target in [s.position(1_000 * UNIT, 0), s.user(UNIT)] {
        s.reject_from(&caller, 100 * UNIT, &target, Error::TargetNotEligible);
    }
}

#[test]
fn a_halted_target_is_not_eligible() {
    let s = Setup::new();
    let caller = s.holder(100 * UNIT);
    let target = s.position(1_000 * UNIT, LIMIT_1000);
    s.bond.freeze(&target);
    s.reject_from(&caller, 100 * UNIT, &target, Error::TargetNotEligible);
    s.bond.unfreeze(&target);
    s.store_as_frozen(&target);
    s.reject_from(&caller, 100 * UNIT, &target, Error::TargetNotEligible);
}

#[test]
fn never_takes_more_than_the_debt_is_worth() {
    let s = Setup::new();
    // The debt is worth exactly 900 of the 1,000 bonds.
    let target = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(2_000 * UNIT);
    s.reject_from(&caller, LIMIT_1000 + 2, &target, Error::NotEnoughBacking);
    assert_eq!(s.redeem_from(&caller, LIMIT_1000, &target), Ok(()));
    let position = s.vault.position(&target);
    assert_eq!((position.collateral, position.debt), (100 * UNIT, 0));
    s.accept(Op::Withdraw, &target, 100 * UNIT);
}

/// After a fall in the official value the debt is worth more than the bonds.
#[test]
fn never_takes_more_than_the_collateral() {
    let s = Setup::new();
    let target = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(2_000 * UNIT);
    s.long_after_moving_to(9_000_000);
    s.reject_from(&caller, 900 * UNIT + 1, &target, Error::NotEnoughBacking);
    assert_eq!(s.redeem_from(&caller, 900 * UNIT, &target), Ok(()));
    let position = s.vault.position(&target);
    assert_eq!(position.collateral, 0);
    assert_eq!(position.debt, LIMIT_1000 - 900 * UNIT);
    // Debt without collateral has nothing to give.
    s.reject_from(&caller, 100 * UNIT, &target, Error::TargetNotEligible);
}

#[test]
fn a_caller_can_name_their_own_position() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, LIMIT_1000);
    assert_eq!(s.redeem_from(&user, 100 * UNIT, &user), Ok(()));
    let state = s.state(&user);
    assert_eq!(state.position.collateral, 1_000 * UNIT - GROSS);
    assert_eq!(state.position.debt, LIMIT_1000 - 100 * UNIT + 1);
    assert_eq!(state.user_bonds, 1_000 * UNIT + OUT);
    assert_eq!(state.user_ptsi, LIMIT_1000 - 100 * UNIT);
}

/// An old official value and a pause do not stop it. Silent oracles do.
#[test]
fn needs_oracles_but_neither_fresh_data_nor_an_open_vault() {
    let s = Setup::new();
    let target = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(100 * UNIT);
    s.at(100 * HOUR);
    s.set_oracles(0);
    s.vault.pause();
    s.reject_from(&caller, 100 * UNIT, &target, Error::NotEnoughOracles);
    s.set_oracles(NAV * 102 / 100);
    s.reject_from(&caller, 100 * UNIT, &target, Error::PriceDeviation);
    s.set_oracles(NAV);
    assert_eq!(s.redeem_from(&caller, 100 * UNIT, &target), Ok(()));
}

#[test]
fn stops_while_the_caller_or_the_vault_is_frozen() {
    let s = Setup::new();
    let target = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(100 * UNIT);
    s.bond.freeze(&caller);
    s.reject_from(&caller, UNIT, &target, Error::PositionFrozen);
    s.bond.freeze(&s.vault.address);
    s.reject_from(&caller, UNIT, &target, Error::VaultFrozen);
}

#[test]
fn bad_amounts_are_rejected() {
    let s = Setup::new();
    let target = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(100 * UNIT);
    for amount in [0, -1, i128::MIN] {
        s.reject_from(&caller, amount, &target, Error::InvalidAmount);
    }
    s.reject_from(&caller, 1, &target, Error::AmountTooSmall);
    let over = 100 * UNIT + 1;
    s.reject_from(&caller, over, &target, Error::InsufficientBalance);
    s.reject_from(&caller, i128::MAX, &target, Error::MathOverflow);
}

/// Only the part that did not cancel debt is taken from `sold`.
#[test]
fn what_cancels_debt_does_not_cancel_sales() {
    let s = Setup::new();
    let target = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(200 * UNIT);
    // A lower price than the one the reserve was bought at, so that the
    // reserve is worth less than the PTSI it issued.
    s.fund_reserve(50 * UNIT);
    let sold = s.vault.totals().sold;
    s.long_after_moving_to(10_000_000);
    assert_eq!(s.redeem_from(&caller, 100 * UNIT, &target), Ok(()));
    let totals = s.vault.totals();
    assert_eq!((totals.sold, totals.surplus), (sold - 50 * UNIT, 0));
    assert_eq!(s.ptsi.total_supply(), totals.debt + totals.sold);
}

/// The clock only stops when no debt is left.
#[test]
fn the_close_clock_of_the_target_stops_without_debt() {
    let s = Setup::new();
    let target = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(2_000 * UNIT);
    s.fall_at(42 * HOUR);
    assert_eq!(s.close(&caller, &target), Ok(()));
    let since = s.vault.over_limit_since(&target);
    assert_eq!(since, Some(START + 42 * HOUR));
    assert_eq!(s.redeem_from(&caller, 100 * UNIT, &target), Ok(()));
    assert_eq!(s.vault.over_limit_since(&target), since);

    let s = Setup::new();
    let target = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(2_000 * UNIT);
    s.long_after_moving_to(10_000_000);
    assert_eq!(s.close(&caller, &target), Ok(()));
    assert!(s.vault.over_limit_since(&target).is_some());
    assert_eq!(s.redeem_from(&caller, LIMIT_1000, &target), Ok(()));
    assert_eq!(s.vault.position(&target).debt, 0);
    assert_eq!(s.vault.over_limit_since(&target), None);
}

/// A clawback took every bond of the position and the admin released it: debt
/// without collateral has nothing to redeem from.
#[test]
fn a_position_with_debt_and_no_collateral_is_no_target() {
    let s = Setup::new();
    let target = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(100 * UNIT);
    s.bond.freeze(&target);
    s.bond.clawback(&s.vault.address, &(1_000 * UNIT));
    s.vault.sync_freeze(&target);
    s.bond.unfreeze(&target);
    s.vault.release_position(&target);
    let empty = Position {
        collateral: 0,
        debt: LIMIT_1000,
        state: PositionState::Active,
    };
    assert_eq!(s.vault.position(&target), empty);
    s.reject_from(&caller, 100 * UNIT, &target, Error::TargetNotEligible);
}

/// Known limit (docs/security.md#s-12): a repayment of the whole debt names an
/// amount, and any redemption from the position before it makes that too much.
#[test]
fn a_dust_redemption_makes_a_repayment_of_the_whole_debt_fail() {
    let s = Setup::new();
    let user = s.position(10 * UNIT, LIMIT_1000 / 100);
    let agent = s.user(0);
    assert_eq!(s.set_agent(&user, &agent, &LIMITS), Ok(()));
    let somebody = s.holder(100);
    let signed = s.vault.position(&user).debt;
    assert_eq!(s.redeem_from(&somebody, DUST, &user), Ok(()));
    assert_eq!(s.vault.position(&user).debt, signed - 2);
    s.reject(Op::Repay, &user, signed, Error::RepayExceedsDebt);
    let outcome = s.agent_repay(&agent, &user, signed);
    assert_eq!(outcome, Err(Error::RepayExceedsDebt.into()));
    // It works again on the new debt, for as long as the target is above 80%.
    let signed = s.vault.position(&user).debt;
    assert_eq!(s.redeem_from(&somebody, DUST, &user), Ok(()));
    s.reject(Op::Repay, &user, signed, Error::RepayExceedsDebt);
    // The way out: a part first.
    s.accept(Op::Repay, &user, 2 * UNIT);
    s.reject_from(&somebody, DUST, &user, Error::TargetNotEligible);
    s.accept(Op::Repay, &user, s.vault.position(&user).debt);
}
