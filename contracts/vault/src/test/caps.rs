//! Debt caps per account and in total.

use super::*;
use crate::Config;

const COLLATERAL: i128 = 1_000 * UNIT;

#[test]
fn the_account_cap_is_exact() {
    let s = Setup::with_caps(Config {
        account_cap: 100 * UNIT,
        total_cap: 0,
        ..NO_CAPS
    });
    let user = s.position(COLLATERAL, 0);
    s.reject(Op::Mint, &user, 100 * UNIT + 1, Error::AccountCapExceeded);
    s.accept(Op::Mint, &user, 60 * UNIT);
    s.reject(Op::Pay, &user, 40 * UNIT + 1, Error::AccountCapExceeded);
    s.accept(Op::Pay, &user, 40 * UNIT);
    s.reject(Op::Mint, &user, 1, Error::AccountCapExceeded);

    // Another account has its own room, and repaying gives it back.
    s.position(COLLATERAL, 100 * UNIT);
    s.accept(Op::Repay, &user, 1);
    s.accept(Op::Mint, &user, 1);
}

#[test]
fn the_total_cap_is_exact_and_shared() {
    let s = Setup::with_caps(Config {
        account_cap: 0,
        total_cap: 100 * UNIT,
        ..NO_CAPS
    });
    let alice = s.position(COLLATERAL, 60 * UNIT);
    let bob = s.position(COLLATERAL, 0);
    s.reject(Op::Mint, &bob, 40 * UNIT + 1, Error::TotalCapExceeded);
    s.reject(Op::Pay, &bob, 40 * UNIT + 1, Error::TotalCapExceeded);
    s.accept(Op::Mint, &bob, 40 * UNIT);
    s.reject(Op::Mint, &alice, 1, Error::TotalCapExceeded);
    s.accept(Op::Repay, &alice, 1);
    s.accept(Op::Pay, &bob, 1);
}

#[test]
fn the_collateral_limit_is_checked_before_the_caps() {
    let s = Setup::with_caps(Config {
        account_cap: 1,
        total_cap: 1,
        ..NO_CAPS
    });
    let user = s.position(COLLATERAL, 0);
    s.reject(Op::Mint, &user, LIMIT_1000 + 1, Error::AboveLimit);
    s.reject(Op::Mint, &user, LIMIT_1000, Error::AccountCapExceeded);
}

/// Sales count towards the total cap, and only towards that one.
#[test]
fn the_total_cap_covers_sales_too() {
    let s = Setup::with_caps(Config {
        account_cap: 1,
        total_cap: 100 * UNIT,
        ..NO_CAPS
    });
    let seller = s.user(COLLATERAL);
    let borrower = s.position(COLLATERAL, 1);
    // 92.3500000 bonds pay 99.9993505 PTSI: with the unit of debt, 6,494
    // units of the cap are left.
    s.accept(Op::Sell, &seller, 923_500_000);
    assert_eq!(s.vault.totals().sold, 999_993_505);
    // 5,997 bonds pay 6,493.7, that is 6,493. One more pays 6,494; two, 6,495.
    s.reject(Op::Sell, &seller, 5_999, Error::TotalCapExceeded);
    s.accept(Op::Sell, &seller, 5_998);
    assert_eq!(s.vault.totals().sold, 100 * UNIT - 1);
    s.reject(Op::Sell, &seller, 1, Error::TotalCapExceeded);
    s.accept(Op::Repay, &borrower, 1);
    s.accept(Op::Sell, &seller, 1);
    // `mint` and `pay` share the same room.
    s.reject(Op::Mint, &borrower, 1, Error::TotalCapExceeded);
    s.reject(Op::Pay, &borrower, 1, Error::TotalCapExceeded);
    // Redeeming gives it back.
    s.accept(Op::Redeem, &seller, 3);
    s.accept(Op::Mint, &borrower, 1);
}
