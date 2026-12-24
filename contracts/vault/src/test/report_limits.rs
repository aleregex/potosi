//! What the holder of a stolen reporter key can take from the vault: finding
//! S-1 of docs/security.md, against the compiled price contract.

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
