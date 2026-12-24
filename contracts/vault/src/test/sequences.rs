//! Several operations in a row, checking everything after each one.

use super::*;

/// Collateral, debt, bonds in the wallet, PTSI in the wallet and PTSI paid to
/// the supplier, all in whole units.
type Expected = (i128, i128, i128, i128, i128);

fn play(steps: &[(Op, i128, Expected)]) {
    let s = Setup::new();
    let user = s.user(1_000 * UNIT);
    for (index, (op, amount, expected)) in steps.iter().enumerate() {
        s.accept(*op, &user, amount * UNIT);
        let state = s.state(&user);
        let found = (
            state.position.collateral / UNIT,
            state.position.debt / UNIT,
            state.user_bonds / UNIT,
            state.user_ptsi / UNIT,
            state.supplier_ptsi / UNIT,
        );
        assert_eq!(found, *expected, "step {index}: {op:?} {amount}");
        // One user, so the totals are that user's position.
        assert_eq!(state.totals.collateral, state.position.collateral);
        assert_eq!(state.totals.debt, state.position.debt);
        assert_eq!(state.vault_bonds, state.position.collateral);
        assert_eq!(state.supply, state.position.debt);
        assert_eq!(state.user_ptsi + state.supplier_ptsi, state.supply);
    }
}

#[test]
fn deposit_mint_repay_withdraw_pay() {
    play(&[
        (Op::Deposit, 800, (800, 0, 200, 0, 0)),
        (Op::Mint, 500, (800, 500, 200, 500, 0)),
        (Op::Repay, 200, (800, 300, 200, 300, 0)),
        (Op::Withdraw, 300, (500, 300, 500, 300, 0)),
        (Op::Pay, 100, (500, 400, 500, 300, 100)),
    ]);
}

#[test]
fn pay_first_then_mint_and_close_the_debt() {
    play(&[
        (Op::Deposit, 500, (500, 0, 500, 0, 0)),
        (Op::Pay, 100, (500, 100, 500, 0, 100)),
        (Op::Deposit, 500, (1_000, 100, 0, 0, 100)),
        (Op::Mint, 300, (1_000, 400, 0, 300, 100)),
        (Op::Withdraw, 400, (600, 400, 400, 300, 100)),
        (Op::Repay, 300, (600, 100, 400, 0, 100)),
        (Op::Withdraw, 400, (200, 100, 800, 0, 100)),
    ]);
}

#[test]
fn full_round_trip_twice() {
    play(&[
        (Op::Deposit, 1_000, (1_000, 0, 0, 0, 0)),
        (Op::Mint, 900, (1_000, 900, 0, 900, 0)),
        (Op::Repay, 900, (1_000, 0, 0, 0, 0)),
        (Op::Withdraw, 1_000, (0, 0, 1_000, 0, 0)),
        (Op::Deposit, 100, (100, 0, 900, 0, 0)),
        (Op::Mint, 50, (100, 50, 900, 50, 0)),
        (Op::Repay, 50, (100, 0, 900, 0, 0)),
        (Op::Withdraw, 100, (0, 0, 1_000, 0, 0)),
    ]);
}

/// PTSI received from someone else repays debt like any other.
#[test]
fn debt_can_be_repaid_with_ptsi_from_another_position() {
    let s = Setup::new();
    let alice = s.position(1_000 * UNIT, 500 * UNIT);
    let bob = s.position(1_000 * UNIT, 100 * UNIT);
    s.ptsi.transfer(&alice, &bob, &(50 * UNIT));
    s.vault.pay(&alice, &bob, &(25 * UNIT));
    s.accept(Op::Repay, &bob, 100 * UNIT);
    assert_eq!(s.ptsi.balance(&bob), 75 * UNIT);
    assert_eq!(s.vault.position(&bob).debt, 0);
    assert_eq!(s.vault.position(&alice).debt, 525 * UNIT);
    assert_eq!(s.vault.totals().debt, s.ptsi.total_supply());
}

/// Bonds held match the books, and so does the PTSI supply.
#[track_caller]
fn assert_books(s: &Setup, surplus: i128) {
    let (health, totals) = (s.vault.health(), s.vault.totals());
    assert_eq!(health.bonds_held, health.bonds_expected);
    let supply = s.ptsi.total_supply();
    assert_eq!(supply + totals.surplus, totals.debt + totals.sold);
    assert_eq!(totals.surplus, surplus);
}

#[test]
fn every_operation_in_one_life() {
    let s = Setup::new();
    let alice = s.user(2_000 * UNIT);
    let bob = s.user(2_000 * UNIT);
    let step = |op, user, amount| {
        s.accept(op, user, amount);
        assert_books(&s, 0);
    };
    step(Op::Deposit, &alice, 1_000 * UNIT);
    step(Op::Mint, &alice, 900 * UNIT);
    step(Op::Sell, &bob, 100 * UNIT);
    step(Op::Redeem, &bob, 50 * UNIT);
    step(Op::Pay, &alice, 70 * UNIT);
    s.ptsi.transfer(&alice, &bob, &(400 * UNIT));

    // The reserve holds about 54 bonds: the rest comes from Alice. The reserve
    // was worth more than the PTSI it issued, and the difference is surplus.
    let before = s.vault.totals();
    assert_eq!(s.redeem_from(&bob, 100 * UNIT, &alice), Ok(()));
    let after = s.vault.totals();
    assert_eq!(after.sold, 0);
    let surplus = 100 * UNIT - (before.debt - after.debt) - before.sold;
    assert!(surplus > 0);
    assert_books(&s, surplus);
    let step = |op, user, amount| {
        s.accept(op, user, amount);
        assert_books(&s, surplus);
    };
    step(Op::Repay, &alice, 10 * UNIT);
    step(Op::Withdraw, &alice, UNIT);

    // Six reports, one an hour.
    s.at(66 * HOUR);
    s.move_nav(10_300_000);
    assert_eq!(s.close(&bob, &alice), Ok(()));
    s.at(96 * HOUR);
    s.reject_close(&bob, &alice, Error::InsufficientBalance);
    step(Op::Sell, &bob, 1_000 * UNIT);
    assert_eq!(s.close(&bob, &alice), Ok(()));
    assert_books(&s, surplus);

    let left = s.vault.position(&alice);
    assert_eq!(left.debt, 0);
    step(Op::Withdraw, &alice, left.collateral);
    assert_eq!(s.vault.totals().collateral, 0);
    assert_eq!(s.vault.totals().debt, 0);
}

#[test]
fn redemptions_first_and_then_a_new_loan() {
    let s = Setup::new();
    let alice = s.user(2_000 * UNIT);
    let bob = s.position(1_000 * UNIT, LIMIT_1000);
    s.accept(Op::Sell, &alice, 10 * UNIT);
    assert_eq!(s.redeem_from(&bob, LIMIT_1000, &bob), Ok(()));
    let totals = s.vault.totals();
    // At most the fee of the sale, 0.20% of 10.85 PTSI, and one unit of
    // rounding.
    let surplus = totals.debt + totals.sold - s.ptsi.total_supply();
    assert!((1..=217_001).contains(&surplus), "{surplus}");
    s.accept(Op::Deposit, &alice, 500 * UNIT);
    s.accept(Op::Pay, &alice, 400 * UNIT);
    s.accept(Op::Sell, &alice, 400 * UNIT);
    s.accept(Op::Repay, &alice, 400 * UNIT);
    s.accept(Op::Withdraw, &alice, 500 * UNIT);
    s.accept(Op::Redeem, &alice, 30 * UNIT);
    assert_books(&s, surplus);
}
