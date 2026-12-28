//! Smallest amounts, largest amounts, and many operations in a row.

use super::*;

#[test]
fn the_limit_rounds_down() {
    let s = Setup::new();
    let user = s.position(2, 0);
    // 2 units x 1.085 x 90% = 1.953: only one can be minted.
    s.reject(Op::Mint, &user, 2, Error::AboveLimit);
    s.accept(Op::Mint, &user, 1);
    // One unit of collateral allows 0.9765, that is nothing.
    s.reject(Op::Withdraw, &user, 1, Error::AboveLimit);
}

#[test]
fn one_unit_goes_through_every_operation() {
    let s = Setup::new();
    let user = s.user(3);
    for _ in 0..3 {
        s.accept(Op::Deposit, &user, 1);
    }
    // 3 units x 1.085 x 90% = 2.9295.
    s.accept(Op::Mint, &user, 1);
    s.accept(Op::Pay, &user, 1);
    s.reject(Op::Mint, &user, 1, Error::AboveLimit);
    s.accept(Op::Repay, &user, 1);
    s.accept(Op::Withdraw, &user, 1);
    s.reject(Op::Withdraw, &user, 1, Error::AboveLimit);
}

#[test]
fn huge_amounts_are_rejected_with_a_code() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 100 * UNIT);
    let expected = [
        (Op::Deposit, Error::InsufficientBalance),
        (Op::Mint, Error::AboveLimit),
        (Op::Pay, Error::AboveLimit),
        (Op::Withdraw, Error::InsufficientCollateral),
        // Their quotes come before the balance and do not fit in 128 bits.
        (Op::Sell, Error::MathOverflow),
        (Op::Redeem, Error::MathOverflow),
    ];
    for (op, error) in expected {
        for amount in [i128::MAX, i128::MAX - 1, i128::MAX / 2] {
            s.reject(op, &user, amount, error);
        }
    }
    // A repayment never takes more than the debt, so no amount is too large.
    assert_eq!(s.run(Op::Repay, &user, i128::MAX), Ok(()));
    assert_eq!(s.vault.position(&user).debt, 0);
    s.reject(Op::Repay, &user, i128::MAX, Error::RepayExceedsDebt);
}

/// Collateral so large that its value does not fit in 128 bits. It cannot
/// back debt, and it can still leave.
#[test]
fn huge_collateral_cannot_back_debt_but_is_not_trapped() {
    let s = Setup::new();
    let whale = s.user(i128::MAX);
    s.accept(Op::Deposit, &whale, i128::MAX);
    s.reject(Op::Mint, &whale, 1, Error::MathOverflow);
    s.reject(Op::Pay, &whale, i128::MAX, Error::MathOverflow);

    // The total overflows before anybody's position does.
    let second = s.user(1);
    s.reject(Op::Deposit, &second, 1, Error::MathOverflow);

    s.accept(Op::Withdraw, &whale, i128::MAX);
    s.accept(Op::Deposit, &second, 1);
}

#[test]
fn the_largest_collateral_that_can_back_debt() {
    let s = Setup::new();
    let largest = i128::MAX / (NAV * 9_000);
    let user = s.user(largest + 1);
    s.accept(Op::Deposit, &user, largest + 1);
    s.reject(Op::Mint, &user, 1, Error::MathOverflow);
    s.accept(Op::Withdraw, &user, 1);
    let limit = largest * NAV * 9_000 / (UNIT * 10_000);
    s.reject(Op::Mint, &user, limit + 1, Error::AboveLimit);
    s.accept(Op::Mint, &user, limit);
}

#[test]
fn two_thousand_small_operations_leak_nothing() {
    let s = Setup::new();
    let user = s.position(10 * UNIT, 5 * UNIT);
    let start = s.state(&user);
    for round in 0..500 {
        let amount = 1 + round % 7;
        s.accept(Op::Deposit, &user, amount + 1);
        s.accept(Op::Mint, &user, amount);
        s.accept(Op::Repay, &user, amount);
        s.accept(Op::Withdraw, &user, amount + 1);
    }
    assert_eq!(s.state(&user), start);
}
