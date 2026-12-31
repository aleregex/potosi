//! The vault of a bond that one source quotes: the price contract lends less
//! (`docs/parameters.md`) and the vault needs nothing new.

use super::*;

/// 70% of 1,000 bonds at 1.0850000.
const LIMIT: i128 = 7_595_000_000;

/// The rules take effect as they would for real: proposed, and five days later.
fn one_feed() -> Setup {
    let s = Setup::new();
    let mut rules = s.rules();
    rules.oracles = rules.oracles.slice(..1);
    rules.params = price_wasm::Params {
        ltv_fresh_bps: 7_000,
        ltv_aged_bps: 6_000,
        min_oracles: 1,
        max_nav_jump_bps: 50,
        accrual_rate_per_day: 0,
        ..default_params()
    };
    s.price.propose_rules(&rules);
    s.at(5 * DAY);
    s.price.report_nav(&NAV, &(START + 5 * DAY));
    // The other sources say something else, and nobody asks them.
    s.set_oracles(2 * NAV);
    s.oracles[0].set_price(&NAV);
    s
}

#[test]
fn a_loan_goes_up_to_70_percent_and_comes_back() {
    let s = one_feed();
    let user = s.user(1_000 * UNIT);
    s.accept(Op::Deposit, &user, 1_000 * UNIT);
    s.reject(Op::Mint, &user, LIMIT + 1, Error::AboveLimit);
    s.accept(Op::Mint, &user, LIMIT);
    s.reject(Op::Withdraw, &user, 1, Error::AboveLimit);
    s.accept(Op::Repay, &user, LIMIT);
    s.accept(Op::Withdraw, &user, 1_000 * UNIT);
    assert_eq!(s.state(&user).user_bonds, 1_000 * UNIT);
}

/// Both numbers stopped, and the bond then lost 30%: what was lent meanwhile
/// is still covered, to the unit.
#[test]
fn a_fall_of_30_percent_that_nobody_saw_leaves_the_loan_covered() {
    let s = one_feed();
    let user = s.position(1_000 * UNIT, LIMIT);
    let position = s.vault.position(&user);
    let worth = |price: i128| position.collateral * price / UNIT;
    assert_eq!(worth(NAV * 70 / 100), position.debt);
}

#[test]
fn the_only_source_stops_what_needs_a_price_and_nothing_else() {
    let s = one_feed();
    let user = s.position(1_000 * UNIT, LIMIT);
    s.fund_reserve(100 * UNIT);
    s.oracles[0].set_price(&(NAV * 99 / 100));
    for op in [Op::Mint, Op::Pay, Op::Sell, Op::Withdraw, Op::Redeem] {
        s.reject(op, &user, 1_000, Error::PriceDeviation);
    }
    s.reject_close(&user, &user, Error::PriceDeviation);
    assert_eq!(s.exit(&user, UNIT, None), Ok(()));
    s.accept(Op::Repay, &user, LIMIT - UNIT);
}

/// Known limit (docs/parameters.md#a-bond-with-one-price-feed): no loan is born
/// over 80%, so with an empty reserve there is nobody to redeem from.
#[test]
fn with_an_empty_reserve_no_new_loan_can_be_redeemed_from() {
    let s = one_feed();
    let target = s.position(1_000 * UNIT, LIMIT);
    let caller = s.holder(UNIT);
    s.reject_from(&caller, UNIT, &target, Error::TargetNotEligible);
    s.reject_exit(&caller, UNIT, Some(&target), Error::TargetNotEligible);
}
