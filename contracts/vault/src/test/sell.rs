//! Selling bonds to the vault.

use super::*;
use crate::Config;

#[test]
fn a_sale_pays_the_mint_price_less_the_fee() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 100 * UNIT);
    let before = s.state(&user);
    s.accept(Op::Sell, &user, 1_000 * UNIT);
    let after = s.state(&user);
    // 1,085.00 less 2.17.
    assert_eq!(after.user_ptsi - before.user_ptsi, 10_828_300_000);
    assert_eq!(after.supply - before.supply, 10_828_300_000);
    assert_eq!(after.user_bonds, 0);
    assert_eq!(after.vault_bonds, 2_000 * UNIT);
    // The position stays as it was.
    assert_eq!(after.position, before.position);
    let totals = Totals {
        reserve: 1_000 * UNIT,
        sold: 10_828_300_000,
        ..before.totals
    };
    assert_eq!(after.totals, totals);
}

#[test]
fn one_unit_pays_one_unit() {
    let s = Setup::new();
    let user = s.user(1);
    s.accept(Op::Sell, &user, 1);
    assert_eq!(s.ptsi.balance(&user), 1);
    assert_eq!(s.vault.totals().reserve, 1);
}

#[test]
fn a_sale_worth_nothing_is_rejected() {
    let s = Setup::new();
    let user = s.user(2);
    // Below 1.0020040, one unit less the fee is worth less than one unit.
    s.move_nav(10_000_000);
    s.reject(Op::Sell, &user, 1, Error::AmountTooSmall);
    s.accept(Op::Sell, &user, 2);
    assert_eq!(s.ptsi.balance(&user), 1);
}

#[test]
fn takes_the_whole_balance_and_not_one_unit_more() {
    let s = Setup::new();
    let user = s.user(1_000 * UNIT);
    s.reject(
        Op::Sell,
        &user,
        1_000 * UNIT + 1,
        Error::InsufficientBalance,
    );
    s.accept(Op::Sell, &user, 1_000 * UNIT);
    s.reject(Op::Sell, &user, 1, Error::InsufficientBalance);
}

/// The vault buys at the lower of the official value and the market.
#[test]
fn a_lower_median_lowers_the_price_and_a_higher_one_does_not_raise_it() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 0);
    s.set_oracles(NAV - 50_000);
    assert_eq!(s.price.mint_price(), NAV - 50_000);
    s.accept(Op::Sell, &user, 500 * UNIT);
    // 540.00 less 0.2%.
    assert_eq!(s.ptsi.balance(&user), 5_389_200_000);
    s.set_oracles(NAV + 50_000);
    s.accept(Op::Sell, &user, 500 * UNIT);
    assert_eq!(s.ptsi.balance(&user), 5_389_200_000 + 5_414_150_000);
}

#[test]
fn the_price_accrues_with_time() {
    let s = Setup::new();
    let user = s.user(1_000 * UNIT);
    s.at(DAY);
    // 1.0850000 plus 0.008% in a day, while the oracles say a little more.
    s.set_oracles(NAV + 1_000);
    assert_eq!(s.price.nav_accrued(), 10_850_868);
    s.accept(Op::Sell, &user, 1_000 * UNIT);
    let expected = 1_000 * 10_850_868 * 9_980 / 10_000;
    assert_eq!(s.ptsi.balance(&user), expected);
}

/// Both fees are lost, whatever the amount.
#[test]
fn selling_and_redeeming_at_once_never_profits() {
    let mut amounts = std::vec![1, 2, 3, 5, 7, 9, 10, 11, 13, 99, 101, 999, 1_001, 12_345_677];
    amounts.extend([UNIT - 1, UNIT, UNIT + 1, 333_333_333, 1_000 * UNIT + 7]);
    for amount in amounts {
        let s = Setup::new();
        let user = s.user(amount);
        s.accept(Op::Sell, &user, amount);
        let ptsi = s.ptsi.balance(&user);
        match s.run(Op::Redeem, &user, ptsi) {
            Ok(()) => assert!(s.bond.balance(&user) < amount, "{amount}"),
            // Too little to redeem: nothing comes back.
            Err(error) => {
                assert_eq!(error, Error::AmountTooSmall.into(), "{amount}");
                assert_eq!(s.bond.balance(&user), 0);
            }
        }
    }
}

#[test]
fn a_free_sale_pays_the_full_value() {
    let s = Setup::with_caps(Config {
        sell_fee_bps: 0,
        ..NO_CAPS
    });
    let user = s.user(1_000 * UNIT);
    s.accept(Op::Sell, &user, 1_000 * UNIT);
    assert_eq!(s.ptsi.balance(&user), 1_085 * UNIT);
}

#[test]
fn needs_fresh_data() {
    let s = Setup::new();
    let user = s.user(10 * UNIT);
    s.at(96 * HOUR);
    s.accept(Op::Sell, &user, UNIT);
    s.at(96 * HOUR + 1);
    s.reject(Op::Sell, &user, UNIT, Error::StalePrice);
}

#[test]
fn needs_agreeing_oracles() {
    let s = Setup::new();
    let user = s.user(10 * UNIT);
    for price in [NAV * 102 / 100, NAV * 98 / 100] {
        s.set_oracles(price);
        s.reject(Op::Sell, &user, UNIT, Error::PriceDeviation);
    }
    s.set_oracles(0);
    s.reject(Op::Sell, &user, UNIT, Error::NotEnoughOracles);
    s.set_oracles(NAV);
    s.accept(Op::Sell, &user, UNIT);
}

#[test]
fn stops_while_paused() {
    let s = Setup::new();
    let user = s.user(UNIT);
    s.vault.pause();
    s.reject(Op::Sell, &user, UNIT, Error::Paused);
    s.vault.unpause();
    s.accept(Op::Sell, &user, UNIT);
}

#[test]
fn stops_while_the_user_or_the_vault_is_frozen() {
    let s = Setup::new();
    let user = s.user(UNIT);
    s.bond.freeze(&user);
    s.reject(Op::Sell, &user, UNIT, Error::PositionFrozen);
    s.bond.freeze(&s.vault.address);
    s.reject(Op::Sell, &user, UNIT, Error::VaultFrozen);
    s.bond.unfreeze(&user);
    s.bond.unfreeze(&s.vault.address);
    s.store_as_frozen(&user);
    s.reject(Op::Sell, &user, UNIT, Error::PositionFrozen);
}

/// The order documented in `docs/vault.md`, from the last check to the first.
#[test]
fn the_first_failing_check_decides_the_error() {
    let s = Setup::new();
    let user = s.user(0);
    s.move_nav(10_000_000);
    s.reject(Op::Sell, &user, 2, Error::InsufficientBalance);
    s.reject(Op::Sell, &user, 1, Error::AmountTooSmall);
    s.set_oracles(0);
    s.reject(Op::Sell, &user, 1, Error::NotEnoughOracles);
    s.at(1_000 * HOUR);
    s.reject(Op::Sell, &user, 1, Error::StalePrice);
    s.bond.freeze(&user);
    s.reject(Op::Sell, &user, 1, Error::PositionFrozen);
    s.bond.freeze(&s.vault.address);
    s.reject(Op::Sell, &user, 1, Error::VaultFrozen);
    s.vault.pause();
    s.reject(Op::Sell, &user, 1, Error::Paused);
    s.reject(Op::Sell, &user, 0, Error::InvalidAmount);
}
