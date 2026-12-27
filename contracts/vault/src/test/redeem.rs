//! Redeeming PTSI for bonds of the reserve.

use super::*;

#[test]
fn at_a_price_of_one_the_fee_is_a_tenth_of_a_percent() {
    let s = Setup::new();
    s.move_nav(10_000_000);
    s.fund_reserve(1_000 * UNIT);
    let caller = s.holder(150 * UNIT);
    let before = s.state(&caller);
    s.accept(Op::Redeem, &caller, 100 * UNIT);
    let after = s.state(&caller);
    assert_eq!(after.user_bonds, 999_000_000);
    assert_eq!(after.user_ptsi, 50 * UNIT);
    assert_eq!(after.supply, before.supply - 100 * UNIT);
    assert_eq!(after.vault_bonds, before.vault_bonds - 999_000_000);
    // 100 bonds leave the reserve and 0.1 come back.
    let totals = Totals {
        reserve: 1_000 * UNIT - 999_000_000,
        sold: before.totals.sold - 100 * UNIT,
        ..before.totals
    };
    assert_eq!(after.totals, totals);
    assert_eq!(after.position, before.position);
}

#[test]
fn the_smallest_amounts_round_against_the_caller() {
    let s = Setup::new();
    s.fund_reserve(UNIT);
    let caller = s.holder(10);
    // 1 and 2 units are worth 0.92 and 1.84 bonds: nothing after the fee.
    s.reject(Op::Redeem, &caller, 1, Error::AmountTooSmall);
    s.reject(Op::Redeem, &caller, 2, Error::AmountTooSmall);
    // 3 units: 2.76 bonds, 2 gross, 1 out.
    s.accept(Op::Redeem, &caller, 3);
    assert_eq!(s.bond.balance(&caller), 1);
    assert_eq!(s.vault.totals().reserve, UNIT - 1);
}

#[test]
fn the_reserve_must_cover_it_all() {
    let s = Setup::new();
    let caller = s.holder(2_000 * UNIT);
    // 100 PTSI are 92.1658986 bonds.
    s.fund_reserve(921_658_985);
    s.reject(Op::Redeem, &caller, 100 * UNIT, Error::NotEnoughBacking);
    s.fund_reserve(1);
    s.accept(Op::Redeem, &caller, 100 * UNIT);
    // Only the fee is left.
    assert_eq!(s.vault.totals().reserve, 921_659);
    s.reject(Op::Redeem, &caller, 100 * UNIT, Error::NotEnoughBacking);
}

#[test]
fn never_reaches_the_collateral() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, LIMIT_1000);
    s.reject(Op::Redeem, &user, 10 * UNIT, Error::NotEnoughBacking);
}

#[test]
fn needs_the_ptsi_in_the_wallet() {
    let s = Setup::new();
    s.fund_reserve(1_000 * UNIT);
    let caller = s.holder(100 * UNIT);
    let over = 100 * UNIT + 1;
    s.reject(Op::Redeem, &caller, over, Error::InsufficientBalance);
    s.accept(Op::Redeem, &caller, 100 * UNIT);
    s.reject(Op::Redeem, &caller, UNIT, Error::InsufficientBalance);
}

/// Stale data, no oracles and a pause at the same time.
#[test]
fn is_always_available() {
    let s = Setup::new();
    s.fund_reserve(1_000 * UNIT);
    let caller = s.holder(100 * UNIT);
    s.at(100 * HOUR);
    s.set_oracles(0);
    s.vault.pause();
    s.reject(Op::Sell, &caller, 1, Error::Paused);
    let price = s.price.nav_accrued();
    s.accept(Op::Redeem, &caller, 100 * UNIT);
    let gross = 100 * UNIT * UNIT / price;
    assert_eq!(s.bond.balance(&caller), gross * 9_990 / 10_000);
}

#[test]
fn stops_while_the_caller_or_the_vault_is_frozen() {
    let s = Setup::new();
    s.fund_reserve(1_000 * UNIT);
    let caller = s.holder(100 * UNIT);
    s.bond.freeze(&caller);
    s.reject(Op::Redeem, &caller, UNIT, Error::PositionFrozen);
    s.bond.freeze(&s.vault.address);
    s.reject(Op::Redeem, &caller, UNIT, Error::VaultFrozen);
    s.bond.unfreeze(&caller);
    s.bond.unfreeze(&s.vault.address);
    s.accept(Op::Redeem, &caller, UNIT);
}

/// The reserve is worth more than the PTSI its sales issued, so redeeming all
/// of it burns PTSI that belongs to debt. `sold` stops at zero.
#[test]
fn redeeming_more_than_was_sold_becomes_surplus() {
    let s = Setup::new();
    s.fund_reserve(1_000 * UNIT);
    let caller = s.holder(1_085 * UNIT);
    let debt = s.vault.totals().debt;
    s.accept(Op::Redeem, &caller, 1_085 * UNIT);
    let totals = s.vault.totals();
    assert_eq!((totals.sold, totals.debt), (0, debt));
    // 1,085.00 burned less 1,082.83 sold: the fee of the sale.
    assert_eq!(totals.surplus, 21_700_000);
    assert_eq!(s.ptsi.total_supply(), debt - 21_700_000);

    // It only grows. A new sale does not lower it.
    s.fund_reserve(UNIT);
    assert_eq!(s.vault.totals().surplus, 21_700_000);
}

/// The order documented in `docs/vault.md`, from the last check to the first.
#[test]
fn the_first_failing_check_decides_the_error() {
    let s = Setup::new();
    let caller = s.holder(100 * UNIT);
    s.reject(Op::Redeem, &caller, UNIT, Error::NotEnoughBacking);
    let over = 100 * UNIT + 1;
    s.reject(Op::Redeem, &caller, over, Error::InsufficientBalance);
    let nobody = s.user(0);
    s.reject(Op::Redeem, &nobody, 1, Error::AmountTooSmall);
    s.bond.freeze(&nobody);
    s.reject(Op::Redeem, &nobody, 1, Error::PositionFrozen);
    s.bond.freeze(&s.vault.address);
    s.reject(Op::Redeem, &nobody, 1, Error::VaultFrozen);
    s.reject(Op::Redeem, &nobody, 0, Error::InvalidAmount);
}

/// Known limit (docs/security.md#s-5): accrual stops after 7 days without a
/// report and redemptions go on. The bond is taken to grow at the average that
/// USTRY had, 0.0000827 a day (docs/accrual.md).
#[test]
fn after_a_long_silence_a_redemption_pays_too_many_bonds() {
    let s = Setup::new();
    s.fund_reserve(1_000 * UNIT);
    let holder = s.holder(200 * UNIT);
    let worth = |days: i128| {
        s.at(days as u64 * DAY);
        let before = s.bond.balance(&holder);
        s.accept(Op::Redeem, &holder, 100 * UNIT);
        let value = NAV + NAV * 827 * days / UNIT;
        (s.bond.balance(&holder) - before) * value / UNIT
    };
    // A week: the fee still covers the difference.
    assert_eq!(worth(7), 999_018_863);
    // 90 days: bonds worth 100.59 for 100 PTSI.
    assert_eq!(worth(90), 1_005_872_216);
}
