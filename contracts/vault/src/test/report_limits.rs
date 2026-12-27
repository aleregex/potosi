//! What the holder of a stolen reporter key, or of the price admin's, can take
//! from the vault: findings S-1 and S-14 of docs/security.md and its table of
//! who can do what, against the compiled price contract.

use soroban_sdk::Address;

use super::*;

/// What the price contract answers.
const INVALID_REPORT: u32 = 18;
const REPORT_TOO_SOON: u32 = 19;

#[track_caller]
fn refused(s: &Setup, nav: i128, timestamp: u64, code: u32) {
    let error = soroban_sdk::Error::from_contract_error(code);
    assert_eq!(s.price.try_report_nav(&nav, &timestamp), Err(Ok(error)));
}

/// The admin takes the 1% limit away. The least time between reports stays.
fn lift_the_limit(s: &Setup) {
    let mut params = s.price.params();
    params.max_nav_jump_bps = 10_000;
    s.price.set_params(&params);
}

/// Before the limits, 459 reports dated one second apart took the value to 1%
/// of itself, and 16.16 PTSI took 1,499 of the 1,500 bonds.
#[test]
fn a_stolen_reporter_key_cannot_drain_the_vault() {
    let s = Setup::new();
    let victim = s.position(1_000 * UNIT, LIMIT_1000);
    s.fund_reserve(500 * UNIT);
    let thief = s.holder(20 * UNIT);
    s.at(HOUR);
    // The first report of the series: 1% lower, dated now.
    let first = NAV - NAV / 100;
    s.price.report_nav(&first, &(START + HOUR));
    // The second one, at once or an hour later.
    let second = first - first / 100;
    refused(&s, second, START + HOUR + 1, INVALID_REPORT);
    refused(&s, second, START + HOUR, INVALID_REPORT);
    for hour in 2..=24 {
        s.at(hour * HOUR);
        refused(&s, second, START + hour * HOUR, INVALID_REPORT);
    }
    // So a day after the first one, 20 PTSI buy at most 1% more bonds.
    let honest = 20 * UNIT * UNIT / NAV;
    s.accept(Op::Redeem, &thief, 20 * UNIT);
    assert!(s.bond.balance(&thief) * 100 <= honest * 101);
    assert_eq!(s.vault.position(&victim).collateral, 1_000 * UNIT);
    assert_eq!(s.vault.position(&victim).debt, LIMIT_1000);
}

/// The attack exactly as it was: every time is already in the past, and the
/// first report is dated a second after the last honest one.
#[test]
fn the_reports_of_the_attack_are_refused() {
    let s = Setup::new();
    s.at(HOUR);
    let lower = NAV - NAV / 100;
    refused(&s, lower, START + 1, REPORT_TOO_SOON);
    s.at(2 * HOUR);
    s.price.report_nav(&lower, &(START + HOUR));
    let lower = lower - lower / 100;
    refused(&s, lower, START + HOUR + 1, REPORT_TOO_SOON);
    refused(&s, lower, START + 2 * HOUR, REPORT_TOO_SOON);
}

/// Upwards nobody gets bonds or PTSI for nothing, but whoever redeems loses:
/// redemptions have no oracle check. The admin lifts the limit here to show
/// what many steps up would do.
#[test]
fn a_value_doubled_would_halve_what_a_redemption_pays() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 100 * UNIT);
    s.fund_reserve(500 * UNIT);
    let holder = s.holder(100 * UNIT);
    lift_the_limit(&s);
    s.at(HOUR);
    s.price.report_nav(&(2 * NAV), &(START + HOUR));
    // Whatever issues PTSI or lets collateral go compares with the oracles.
    for op in [Op::Mint, Op::Pay, Op::Sell, Op::Withdraw] {
        s.reject(op, &user, UNIT, Error::NotEnoughOracles);
    }
    s.reject_close(&holder, &user, Error::NotEnoughOracles);
    // 100 PTSI at 2.17 instead of 1.085, less the fee.
    s.accept(Op::Redeem, &holder, 100 * UNIT);
    let honest = 100 * UNIT * UNIT / NAV;
    assert!(s.bond.balance(&holder) * 2 <= honest);
}

/// With the limit in place, the rise stops at 1% in a day too.
#[test]
fn the_value_rises_by_at_most_one_percent_in_24_hours() {
    let s = Setup::new();
    s.at(HOUR);
    let higher = NAV + NAV / 100;
    s.price.report_nav(&higher, &(START + HOUR));
    for hour in 2..=24 {
        s.at(hour * HOUR);
        refused(&s, higher + 1, START + hour * HOUR, INVALID_REPORT);
    }
    s.at(25 * HOUR);
    s.price
        .report_nav(&(higher + higher / 100), &(START + 25 * HOUR));
}

// ---------- Down and back up, inside the limit ----------

/// The lowest value from which one report can go back to `NAV`.
const DIP: i128 = NAV * 100 / 101 + 1;

/// Starts `hour` hours after the deployment, with the official value at `NAV`,
/// and takes two hours. The oracles tell the truth all the time.
#[track_caller]
fn sell_high_and_redeem_low(s: &Setup, thief: &Address, hour: u64) {
    s.accept(Op::Sell, thief, s.bond.balance(thief));
    s.at((hour + 1) * HOUR);
    s.price.report_nav(&DIP, &(START + (hour + 1) * HOUR));
    s.accept(Op::Redeem, thief, s.ptsi.balance(thief));
    s.at((hour + 2) * HOUR);
    s.price.report_nav(&NAV, &(START + (hour + 2) * HOUR));
}

/// Known limit (docs/security.md#s-14): the 1% says how far the value may be
/// from the others of the day, not how often it may turn around.
#[test]
fn a_stolen_reporter_key_drains_the_reserve_by_going_down_and_up() {
    let s = Setup::new();
    s.fund_reserve(500 * UNIT);
    let capital = 10_000 * UNIT;
    let thief = s.user(capital);
    let mut gains = std::vec![];
    for cycle in 0..6 {
        sell_high_and_redeem_low(&s, &thief, 2 * cycle);
        gains.push(s.bond.balance(&thief) - capital);
        assert_eq!(s.ptsi.balance(&thief), 0);
        // All of it comes out of what others sold to the vault.
        let left = 500 * UNIT - gains.last().unwrap();
        assert_eq!(s.vault.totals().reserve, left);
    }
    let expected = [
        697_195_038,
        1_399_250_885,
        2_106_201_431,
        2_818_080_801,
        3_534_923_359,
        4_256_763_707,
    ];
    assert_eq!(gains, expected);
}

/// The vault admin can stop the next cycle, not the end of this one.
#[test]
fn a_pause_stops_the_sale_of_the_cycle_and_not_its_redemption() {
    let s = Setup::new();
    s.fund_reserve(500 * UNIT);
    let thief = s.user(1_000 * UNIT);
    s.accept(Op::Sell, &thief, 1_000 * UNIT);
    s.at(HOUR);
    s.price.report_nav(&DIP, &(START + HOUR));
    s.vault.pause();
    s.vault.set_exit_only(&true);
    s.accept(Op::Redeem, &thief, s.ptsi.balance(&thief));
    assert!(s.bond.balance(&thief) > 1_000 * UNIT);
    s.at(2 * HOUR);
    s.price.report_nav(&NAV, &(START + 2 * HOUR));
    s.reject(Op::Sell, &thief, UNIT, Error::ExitOnly);
    s.vault.set_exit_only(&false);
    s.reject(Op::Sell, &thief, UNIT, Error::Paused);
}

// ---------- The price admin's key ----------

/// Known limit (docs/security.md#who-can-do-what): no delay and no other
/// signature stand between this key and the bonds, and nothing the vault admin
/// has stops a redemption.
#[test]
fn a_stolen_price_admin_key_takes_the_reserve_and_a_safe_loans_collateral() {
    let s = Setup::new();
    // Owes 9% of what the bonds are worth.
    let borrower = s.position(1_000 * UNIT, 100 * UNIT);
    s.fund_reserve(500 * UNIT);
    let thief = s.holder(UNIT);
    s.vault.pause();
    s.vault.set_exit_only(&true);

    s.price.set_reporter(&thief);
    lift_the_limit(&s);
    s.at(HOUR);
    // 0.0001 dollars per bond.
    s.price.report_nav(&1_000, &(START + HOUR));
    s.accept(Op::Redeem, &thief, 500_000);
    // The fee, half a bond, is in the reserve again.
    assert_eq!(s.redeem_from(&thief, 1_000_500, &borrower), Ok(()));

    // 1,498.9995 of the 1,500 bonds, for 0.15005 PTSI.
    assert_eq!(s.bond.balance(&thief), 14_989_995_000);
    assert_eq!(s.ptsi.balance(&thief), UNIT - 1_500_500);
    // The borrower has no bonds left and still owes 99.9 PTSI.
    let position = s.vault.position(&borrower);
    assert_eq!((position.collateral, position.debt), (0, 999_000_000));
}
