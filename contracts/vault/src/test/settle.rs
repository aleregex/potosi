//! Paying debt with collateral, for the debt that no PTSI exists to repay.

use soroban_sdk::Address;

use super::*;

/// The sale at the start of every scene issues 1,082.83 PTSI and redeeming the
/// same bonds burns 1,085.00.
const MISSING: i128 = 21_700_000;
/// 2.17 PTSI at 1.0850000 are 2 bonds, and the fee takes 0.2% of what they
/// pay: 2 / 0.998, rounded up.
const PRICE_OF_MISSING: i128 = 20_040_081;

/// A borrower with 2,000 bonds who owes 500 PTSI, when only 497.83 exist. The
/// borrower holds all of them.
fn last_borrower() -> (Setup, Address) {
    let s = Setup::new();
    let user = s.position(2_000 * UNIT, 500 * UNIT);
    let seller = s.user(1_000 * UNIT);
    s.accept(Op::Sell, &seller, 1_000 * UNIT);
    s.ptsi.transfer(&user, &seller, &(3 * UNIT));
    s.accept(Op::Redeem, &seller, 1_085 * UNIT);
    let rest = s.ptsi.balance(&seller);
    s.ptsi.transfer(&seller, &user, &rest);
    let totals = s.vault.totals();
    assert_eq!((totals.surplus, totals.sold), (MISSING, 0));
    assert_eq!(s.ptsi.balance(&user), s.ptsi.total_supply());
    assert_eq!(s.ptsi.total_supply(), 500 * UNIT - MISSING);
    (s, user)
}

#[track_caller]
fn reject(s: &Setup, user: &Address, amount: i128, expected: Error) {
    let before = s.state(user);
    assert_eq!(s.settle(user, amount), Err(expected.into()));
    assert_eq!(s.state(user), before);
}

/// S-3 of docs/security.md: exit-only, and an official value so old that not
/// even `withdraw` with debt works.
#[test]
fn the_last_borrower_can_leave_while_issuance_is_stopped() {
    let (s, user) = last_borrower();
    s.accept(Op::Repay, &user, s.ptsi.balance(&user));
    s.vault.set_exit_only(&true);
    s.vault.pause();
    s.at(97 * HOUR);
    assert_eq!(s.vault.position(&user).debt, MISSING);
    s.reject(Op::Sell, &user, 10 * UNIT, Error::ExitOnly);
    s.reject(Op::Withdraw, &user, 1, Error::StalePrice);

    assert_eq!(s.settle(&user, MISSING), Ok(()));
    let position = s.vault.position(&user);
    assert_eq!(position.debt, 0);
    s.accept(Op::Withdraw, &user, position.collateral);
    let totals = s.vault.totals();
    assert_eq!((totals.debt, totals.surplus, totals.sold), (0, 0, 0));
    assert_eq!(totals.collateral, 0);
    assert_eq!(s.ptsi.total_supply(), 0);
    assert_eq!(s.bond.balance(&s.vault.address), totals.reserve);
}

#[test]
fn the_exact_price_and_the_books() {
    let (s, user) = last_borrower();
    let before = s.state(&user);
    assert_eq!(s.settle(&user, MISSING), Ok(()));
    let mut expected = before.clone();
    expected.position.collateral -= PRICE_OF_MISSING;
    expected.position.debt -= MISSING;
    expected.totals.collateral -= PRICE_OF_MISSING;
    expected.totals.reserve += PRICE_OF_MISSING;
    expected.totals.debt -= MISSING;
    expected.totals.surplus = 0;
    assert_eq!(s.state(&user), expected);
    // Never cheaper than selling the same bonds.
    let seller = s.user(PRICE_OF_MISSING);
    s.accept(Op::Sell, &seller, PRICE_OF_MISSING);
    assert!(s.ptsi.balance(&seller) >= MISSING);
    let seller = s.user(PRICE_OF_MISSING - 1);
    s.accept(Op::Sell, &seller, PRICE_OF_MISSING - 1);
    assert!(s.ptsi.balance(&seller) < MISSING);
}

/// Anyone else's PTSI, even one unit that is lost for good, changes nothing:
/// what counts is how much exists, not who holds it.
#[test]
fn only_what_no_ptsi_can_repay() {
    let (s, user) = last_borrower();
    s.ptsi.transfer(&user, &s.supplier, &1);
    // One unit more settles exactly that much.
    let before = s.vault.position(&user);
    assert_eq!(s.settle(&user, MISSING + 1), Ok(()));
    let after = s.vault.position(&user);
    assert_eq!(before.debt - after.debt, MISSING);
    assert_eq!(before.collateral - after.collateral, PRICE_OF_MISSING);
    reject(&s, &user, 1, Error::PtsiExists);
}

/// PTSI issued by a sale can be bought, so it counts against the difference.
#[test]
fn a_later_sale_takes_the_place_of_settling() {
    let (s, user) = last_borrower();
    let seller = s.user(3 * UNIT);
    s.accept(Op::Sell, &seller, UNIT);
    let left = MISSING - s.ptsi.balance(&seller);
    let debt = s.vault.position(&user).debt;
    assert_eq!(s.settle(&user, left + 1), Ok(()));
    assert_eq!(s.vault.position(&user).debt, debt - left);
    s.accept(Op::Sell, &seller, 2 * UNIT);
    reject(&s, &user, 1, Error::PtsiExists);
}

#[test]
fn an_ordinary_borrower_has_nothing_to_settle() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 500 * UNIT);
    reject(&s, &user, 0, Error::InvalidAmount);
    reject(&s, &user, -1, Error::InvalidAmount);
    reject(&s, &user, 500 * UNIT + 1, Error::PtsiExists);
    reject(&s, &user, 1, Error::PtsiExists);
    let free = s.position(UNIT, 0);
    reject(&s, &free, 1, Error::RepayExceedsDebt);
}

#[test]
fn a_position_without_enough_bonds_is_refused() {
    let (s, _) = last_borrower();
    let small = s.position(UNIT, 9 * UNIT / 10);
    // The bonds are worth less than what is owed.
    s.move_nav(8_000_000);
    reject(&s, &small, 9 * UNIT / 10, Error::InsufficientCollateral);
}

#[test]
fn freezes_and_an_unbooked_loss_stop_it() {
    let (s, user) = last_borrower();
    s.bond.freeze(&user);
    reject(&s, &user, 1, Error::PositionFrozen);
    s.bond.freeze(&s.vault.address);
    reject(&s, &user, 1, Error::VaultFrozen);
    s.bond.unfreeze(&s.vault.address);
    s.bond.unfreeze(&user);
    s.bond.clawback(&s.vault.address, &1);
    reject(&s, &user, 1, Error::UnbookedLoss);
    s.vault.write_off_loss();
    assert_eq!(s.settle(&user, 1), Ok(()));
}

#[test]
fn it_needs_no_oracle() {
    let (s, user) = last_borrower();
    s.set_oracles(NAV / 2);
    s.reject(Op::Mint, &user, 1, Error::NotEnoughOracles);
    assert_eq!(s.settle(&user, MISSING), Ok(()));
}

#[test]
fn settling_the_whole_debt_stops_the_clock() {
    let (s, _) = last_borrower();
    let user = s.position(UNIT, LIMIT_1000 / 1_000);
    s.fall_at(42 * HOUR);
    let caller = s.holder(UNIT);
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert!(s.vault.over_limit_since(&user).is_some());
    assert_eq!(s.settle(&user, 1_000_000), Ok(()));
    assert!(s.vault.over_limit_since(&user).is_some());
    assert_eq!(s.settle(&user, 8_765_000), Ok(()));
    assert_eq!(s.vault.over_limit_since(&user), None);
}

/// The debt of the position is the limit when others owe the rest.
#[test]
fn it_takes_no_more_than_the_debt_of_the_position() {
    let (s, _) = last_borrower();
    let user = s.position(2 * UNIT, UNIT);
    let totals = s.vault.totals();
    assert_eq!(s.settle(&user, 2 * UNIT), Ok(()));
    assert_eq!(s.vault.position(&user).debt, 0);
    assert_eq!(s.vault.totals().surplus, totals.surplus - UNIT);
}

/// Known limit (docs/security.md#s-13): one unit of PTSI, issued by a sale of
/// one unit of bond, is enough for the whole debt not to be settled. What was
/// signed for all of it goes through, and that unit stays.
#[test]
fn a_dust_sale_leaves_one_unit_of_debt_that_holds_the_collateral() {
    let (s, user) = last_borrower();
    s.accept(Op::Repay, &user, s.ptsi.balance(&user));
    assert_eq!(s.ptsi.total_supply(), 0);
    assert_eq!(s.vault.position(&user).debt, MISSING);

    let somebody = s.user(1);
    s.accept(Op::Sell, &somebody, 1);
    assert_eq!(s.settle(&user, MISSING), Ok(()));
    assert_eq!(s.vault.position(&user).debt, 1);
    reject(&s, &user, 1, Error::PtsiExists);
    // With old data, that unit keeps every bond in the vault.
    s.at(97 * HOUR);
    s.reject(Op::Withdraw, &user, 1, Error::StalePrice);
    s.reject(Op::Sell, &user, 1, Error::StalePrice);
    // Whoever has the unit can end it.
    s.ptsi.transfer(&somebody, &user, &1);
    s.accept(Op::Repay, &user, 1);
    s.accept(Op::Withdraw, &user, s.vault.position(&user).collateral);
}
