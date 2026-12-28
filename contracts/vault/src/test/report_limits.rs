//! What the holder of a stolen reporter key, or of the price admin's, can take
//! from the vault: findings S-1, S-14 and S-15 of docs/security.md and its table
//! of who can do what, against the compiled price contract.

use proptest::prelude::*;
use soroban_sdk::{vec, Address, IntoVal};

use super::*;

/// What the price contract answers.
const INVALID_REPORT: u32 = 18;
const REPORT_TOO_SOON: u32 = 19;
const INVALID_PARAMS: u32 = 100;
/// Between a proposal of the price admin and its effect.
const DELAY: u64 = 5 * DAY;

#[track_caller]
fn refused(s: &Setup, nav: i128, timestamp: u64, code: u32) {
    let error = soroban_sdk::Error::from_contract_error(code);
    assert_eq!(s.price.try_report_nav(&nav, &timestamp), Err(Ok(error)));
}

/// Takes the 1% limit away. No key can: this shows what the rest still stops.
fn lift_the_limit(s: &Setup) {
    s.force_rules(|rules| rules.params.max_nav_jump_bps = 10_000);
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
    // And 1% is already more than the market agrees with: not one bond leaves.
    s.reject(Op::Redeem, &thief, 20 * UNIT, Error::PriceDeviation);
    s.reject_from(&thief, 20 * UNIT, &victim, Error::PriceDeviation);
    assert_eq!(s.bond.balance(&thief), 0);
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

/// Upwards nobody gets bonds or PTSI for nothing, and whoever redeems used to
/// get half. Now the oracles stop that too. The limit is lifted here to show
/// what many steps up would do.
#[test]
fn a_value_doubled_does_not_halve_what_a_redemption_pays() {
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
    s.reject(Op::Redeem, &holder, 100 * UNIT, Error::NotEnoughOracles);
    assert_eq!(s.ptsi.balance(&holder), 100 * UNIT);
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
/// and takes two hours. The oracles tell the truth all the time. Returns what
/// the redemption at the bottom answered.
#[track_caller]
fn sell_high_and_redeem_low(s: &Setup, thief: &Address, hour: u64) -> Outcome {
    if s.bond.balance(thief) > 0 {
        s.accept(Op::Sell, thief, s.bond.balance(thief));
    }
    s.at((hour + 1) * HOUR);
    s.price.report_nav(&DIP, &(START + (hour + 1) * HOUR));
    let outcome = s.run(Op::Redeem, thief, s.ptsi.balance(thief));
    s.at((hour + 2) * HOUR);
    s.price.report_nav(&NAV, &(START + (hour + 2) * HOUR));
    outcome
}

/// Finding S-14 (docs/security.md#s-14): the same six turns took 425 of the 500
/// bonds. Now the redemption at the bottom is refused, and once the value is
/// back it costs the two fees.
#[test]
fn a_stolen_reporter_key_takes_nothing_by_going_down_and_up() {
    let s = Setup::new();
    s.fund_reserve(500 * UNIT);
    let capital = 10_000 * UNIT;
    let thief = s.user(capital);
    for cycle in 0..6 {
        let outcome = sell_high_and_redeem_low(&s, &thief, 2 * cycle);
        assert_eq!(outcome, Err(Error::PriceDeviation.into()), "turn {cycle}");
        assert_eq!(s.bond.balance(&thief), 0);
        assert_eq!(s.vault.totals().reserve, 500 * UNIT + capital);
    }
    s.accept(Op::Redeem, &thief, s.ptsi.balance(&thief));
    // 0.2% and then 0.1% of the capital, and an hour of accrual.
    assert_eq!(s.bond.balance(&thief), 99_699_869_198);
    let kept = s.vault.totals().reserve - 500 * UNIT;
    assert_eq!(kept, capital - 99_699_869_198);
}

/// The same six turns with sources that repeat whatever the official value is,
/// as the app's own did until this release: 425 bonds again without the memory
/// of the price contract. With it, every turn costs the thief the two fees.
#[test]
fn a_stolen_reporter_key_takes_nothing_when_the_sources_copy_it() {
    let s = Setup::new();
    s.fund_reserve(500 * UNIT);
    let thief = s.user(10_000 * UNIT);
    let mut reserve = s.vault.totals().reserve;
    for cycle in 0..6u64 {
        let bonds = s.bond.balance(&thief);
        s.accept(Op::Sell, &thief, bonds);
        for (hour, nav) in [(1, DIP), (2, NAV)] {
            let elapsed = (2 * cycle + hour) * HOUR;
            s.at(elapsed);
            s.price.report_nav(&nav, &(START + elapsed));
            s.set_oracles(nav);
            if nav == DIP {
                assert_eq!(s.price.mint_price(), DIP);
                s.accept(Op::Redeem, &thief, s.ptsi.balance(&thief));
            }
        }
        let left = s.bond.balance(&thief);
        assert!(left * 10_000 < bonds * 9_971, "turn {cycle}: {left}");
        assert_eq!(s.vault.totals().reserve, reserve + bonds - left);
        reserve += bonds - left;
    }
}

/// `settle` asks no oracle, and with the value 1% up it used to cost 1% fewer
/// bonds, every two hours, for as long as there was a debt to settle.
#[test]
fn a_higher_value_does_not_make_settling_cheaper() {
    let s = Setup::new();
    let user = s.position(2_000 * UNIT, 500 * UNIT);
    // Redeeming everything a sale left burns PTSI that others owe.
    s.fund_reserve(1_000 * UNIT);
    let holder = s.holder(1_085 * UNIT);
    s.accept(Op::Redeem, &holder, 1_085 * UNIT);
    let collateral = s.vault.position(&user).collateral;
    assert_eq!(s.settle(&user, UNIT), Ok(()));
    let fair = collateral - s.vault.position(&user).collateral;
    let mut nav = NAV;
    for day in 0..5 {
        s.at(day * 25 * HOUR + HOUR);
        nav += nav / 100;
        s.price.report_nav(&nav, &(START + day * 25 * HOUR + HOUR));
        let collateral = s.vault.position(&user).collateral;
        assert_eq!(s.settle(&user, UNIT / 10), Ok(()), "day {day}");
        let paid = collateral - s.vault.position(&user).collateral;
        assert!(paid * 10 >= fair, "day {day}: {paid}");
    }
}

/// A dip small enough for the oracles to agree with is worth nothing either:
/// the vault asks for the market price then.
#[test]
fn a_dip_inside_the_band_takes_nothing() {
    let s = Setup::new();
    s.fund_reserve(500 * UNIT);
    let capital = 10_000 * UNIT;
    let thief = s.user(capital);
    s.accept(Op::Sell, &thief, capital);
    s.at(HOUR);
    // The market is 0.49% above it.
    s.price
        .report_nav(&(NAV - NAV * 49 / 10_000), &(START + HOUR));
    // An hour of accrual at the old value counts too.
    assert_eq!(s.price.redeem_price(), NAV + 36);
    s.accept(Op::Redeem, &thief, s.ptsi.balance(&thief));
    assert_eq!(s.bond.balance(&thief), 99_699_869_198);
}

/// The vault admin can stop the next sale. The redemption at the bottom is
/// refused without anybody's help.
#[test]
fn a_pause_stops_the_sale_of_the_cycle_and_the_oracles_its_redemption() {
    let s = Setup::new();
    s.fund_reserve(500 * UNIT);
    let thief = s.user(1_000 * UNIT);
    s.accept(Op::Sell, &thief, 1_000 * UNIT);
    s.at(HOUR);
    s.price.report_nav(&DIP, &(START + HOUR));
    s.vault.pause();
    s.vault.set_exit_only(&true);
    let all = s.ptsi.balance(&thief);
    s.reject(Op::Redeem, &thief, all, Error::PriceDeviation);
    assert_eq!(s.bond.balance(&thief), 0);
    s.at(2 * HOUR);
    s.price.report_nav(&NAV, &(START + 2 * HOUR));
    s.reject(Op::Sell, &thief, UNIT, Error::ExitOnly);
    s.vault.set_exit_only(&false);
    s.reject(Op::Sell, &thief, UNIT, Error::Paused);
}

proptest! {
    #![proptest_config(ProptestConfig {
        failure_persistence: None,
        ..ProptestConfig::with_cases(256)
    })]

    /// The reporter's key signs any values at any times, and its holder sells
    /// and redeems in between, also from a borrower. While the oracles tell the
    /// truth, nothing they do is worth anything: valued at the market, what
    /// they have never grows and what the vault owns never shrinks.
    #[test]
    fn no_sequence_of_reports_and_trades_takes_anything(
        steps in proptest::collection::vec(
            (-110i128..=110, 0u64..26, 0u8..3, 1i128..=10_000), 1..25
        )
    ) {
        let s = Setup::new();
        s.set_oracles(NAV);
        s.fund_reserve(500 * UNIT);
        let borrower = s.position(1_000 * UNIT, LIMIT_1000);
        let thief = s.user(2_000 * UNIT);
        let mut elapsed = 0;
        // Both at the market price, times 10^7.
        let theirs = |s: &Setup| s.bond.balance(&thief) * NAV + s.ptsi.balance(&thief) * UNIT;
        let vaults = |s: &Setup| {
            let totals = s.vault.totals();
            totals.reserve * NAV - totals.sold * UNIT
        };
        let borrowers = |s: &Setup| {
            let position = s.vault.position(&borrower);
            position.collateral * NAV - position.debt * UNIT
        };
        for (bps, hours, trade, share) in steps {
            elapsed += hours * HOUR;
            s.at(elapsed);
            let nav = s.price.last_report().nav * (10_000 + bps) / 10_000;
            let _ = s.price.try_report_nav(&nav, &(START + elapsed));
            let before = (theirs(&s), vaults(&s), borrowers(&s));
            let (bonds, ptsi) = (s.bond.balance(&thief), s.ptsi.balance(&thief));
            let _ = match trade {
                0 => s.run(Op::Sell, &thief, bonds * share / 10_000),
                1 => s.run(Op::Redeem, &thief, ptsi * share / 10_000),
                _ => s.redeem_from(&thief, ptsi * share / 10_000, &borrower),
            };
            prop_assert!(theirs(&s) <= before.0);
            // A redemption from a position cancels its debt instead of sales.
            // One unit of each token is what rounding can move.
            prop_assert!(borrowers(&s) >= before.2 - NAV - UNIT);
            if trade < 2 {
                prop_assert!(vaults(&s) >= before.1);
            }
        }
    }
}

proptest! {
    #![proptest_config(ProptestConfig {
        failure_persistence: None,
        ..ProptestConfig::with_cases(256)
    })]

    /// The same thief, with every source under control as well: for thirty days,
    /// nothing they sell and redeem in any order brings a bond more than they
    /// had. What they hold is counted at the price of a redemption.
    #[test]
    fn no_sequence_takes_anything_in_thirty_days_even_with_every_source(
        steps in proptest::collection::vec(
            (-110i128..=110, 0u64..36, -60i128..=60, 0u8..4, 1i128..=10_000), 1..25
        )
    ) {
        let s = Setup::new();
        s.set_oracles(NAV);
        s.fund_reserve(5_000 * UNIT);
        let borrower = s.position(5_000 * UNIT, 5 * LIMIT_1000);
        let thief = s.user(2_000 * UNIT);
        let mut elapsed = 0;
        for (bps, hours, gap, trade, share) in steps {
            elapsed = (elapsed + hours * HOUR).min(30 * DAY);
            s.at(elapsed);
            let nav = s.price.last_report().nav * (10_000 + bps) / 10_000;
            let _ = s.price.try_report_nav(&nav, &(START + elapsed));
            s.set_oracles(s.price.last_report().nav * (10_000 + gap) / 10_000);
            let (bonds, ptsi) = (s.bond.balance(&thief), s.ptsi.balance(&thief));
            let _ = match trade {
                0 => s.run(Op::Sell, &thief, bonds * share / 10_000),
                1 => s.run(Op::Redeem, &thief, ptsi * share / 10_000),
                2 => s.redeem_from(&thief, ptsi * share / 10_000, &borrower),
                _ => s.exit(&thief, ptsi * share / 10_000, None),
            };
            // The least a bond can cost now, half a percent under `exit`.
            let price = s.price.exit_price() * 1_000 / 1_005;
            let theirs = s.bond.balance(&thief) + s.ptsi.balance(&thief) * UNIT / price;
            prop_assert!(theirs <= 2_000 * UNIT, "{theirs}");
        }
    }
}

// ---------- The price admin's key ----------

/// The two copied keys at their worst: the reporter's stops `redeem` with a
/// value the market contradicts, for as long as the rules of the price admin's
/// wait. `exit` asks nobody, so whoever holds PTSI and owes nothing leaves too,
/// from the reserve or from a borrower, to the last second and after it.
#[test]
fn whoever_holds_ptsi_can_leave_while_both_keys_are_stolen() {
    let s = Setup::new();
    let borrower = s.position(1_000 * UNIT, LIMIT_1000);
    s.fund_reserve(600 * UNIT);
    let holder = s.holder(1_200 * UNIT);
    s.vault.pause();
    s.vault.set_exit_only(&true);
    let dead = || s.env.register(TestOracle, (1i128,));
    let mut rules = s.rules();
    rules.reporter = holder.clone();
    rules.oracles = vec![&s.env, dead(), dead()];
    s.price.propose_rules(&rules);
    let mut value = NAV;
    for day in 0..5 {
        s.at(day * 24 * HOUR + (day + 1) * HOUR);
        value += value / 100;
        let _ = s.price.try_report_nav(&value, &s.env.ledger().timestamp());
        let error = Error::PriceDeviation;
        let known = [Err(error.into()), Err(Error::NotEnoughOracles.into())];
        assert!(known.contains(&s.run(Op::Redeem, &holder, UNIT)), "{day}");
        let bonds = s.bond.balance(&holder);
        assert_eq!(s.exit(&holder, 100 * UNIT, None), Ok(()), "day {day}");
        // Up to 1% a day dearer, 0.5% for not asking and the fee.
        let received = s.bond.balance(&holder) - bonds;
        let least = 10_000 - 60 - 100 * (i128::from(day) + 1) - 10;
        assert!(received * NAV * 10_000 >= 100 * UNIT * UNIT * least);
    }
    s.at(DELAY);
    assert_eq!(s.price.reporter(), holder);
    s.reject(Op::Redeem, &holder, UNIT, Error::NotEnoughOracles);
    assert_eq!(s.exit(&holder, 100 * UNIT, None), Ok(()));
    // The reserve is short of the rest, and the borrower owes more than 80%.
    s.reject_exit(&holder, 600 * UNIT, None, Error::NotEnoughBacking);
    let owed = s.vault.position(&borrower).debt;
    assert_eq!(s.exit(&holder, 600 * UNIT, Some(&borrower)), Ok(()));
    assert!(s.vault.position(&borrower).debt < owed);
}

/// The reporter's key alone, with honest sources: it walks the value down for
/// twelve days and is stopped. The new reporter starts five days later and
/// walks it back. `exit`, which asks no source, never gives more bonds than the
/// thief sold.
#[test]
fn walking_the_value_down_for_twelve_days_does_not_make_leaving_cheap() {
    let s = Setup::new();
    s.fund_reserve(500 * UNIT);
    let thief = s.user(10_000 * UNIT);
    s.accept(Op::Sell, &thief, 10_000 * UNIT);
    let part = s.ptsi.balance(&thief) / 40;
    let fair = 10_000 * UNIT / 40;
    let mut value = NAV;
    for day in 1..=36u64 {
        s.at(day * DAY);
        if day <= 12 {
            value = value * 99 / 100 + 1;
        } else if day == 13 {
            s.price.suspend_reporter();
            let mut rules = s.rules();
            rules.reporter = s.user(0);
            s.price.propose_rules(&rules);
        } else if day >= 18 {
            value = (value * 101 / 100).min(NAV);
        }
        if !(13..18).contains(&day) {
            s.price.report_nav(&value, &(START + day * DAY));
        }
        let before = s.bond.balance(&thief);
        assert_eq!(s.exit(&thief, part, None), Ok(()), "day {day}");
        let received = s.bond.balance(&thief) - before;
        assert!(received * 1_000 < fair * 993, "day {day}: {received}");
    }
    assert_eq!(value, NAV);
}

/// A false value 1% higher raises what `exit` costs. It must not also put the
/// loans it could redeem from under the 80% that `redeem_from` asks for.
#[test]
fn a_higher_value_does_not_leave_the_exit_without_loans() {
    let s = Setup::new();
    let borrower = s.position(1_000 * UNIT, 1_000 * NAV * 81 / 100);
    let safe = s.position(1_000 * UNIT, 1_000 * NAV * 79 / 100);
    let holder = s.holder(100 * UNIT);
    s.at(HOUR);
    s.price.report_nav(&(NAV * 101 / 100), &(START + HOUR));
    s.set_oracles(NAV * 101 / 100);
    // At the price of a redemption the loan is at 80.2%, and at that of the
    // exit at 79.8%.
    s.reject_exit(&holder, UNIT, Some(&safe), Error::TargetNotEligible);
    let before = s.vault.position(&borrower);
    let price = s.price.exit_price();
    assert_eq!(s.exit(&holder, 100 * UNIT, Some(&borrower)), Ok(()));
    let after = s.vault.position(&borrower);
    // What the borrower loses pays its debt at the price of the exit.
    let (taken, paid) = (
        before.collateral - after.collateral,
        before.debt - after.debt,
    );
    assert_eq!(paid, taken * price / UNIT);
}

/// The oracles are silent and the value is old: only `exit` goes on, and it is
/// refused for the same reasons as `redeem`.
#[test]
fn the_exit_follows_the_other_rules_of_a_redemption() {
    let s = Setup::new();
    let target = s.position(1_000 * UNIT, LIMIT_1000);
    let safe = s.position(1_000 * UNIT, 100 * UNIT);
    let holder = s.holder(1_000 * UNIT);
    s.fund_reserve(100 * UNIT);
    s.set_oracles(0);
    s.at(97 * HOUR);
    s.reject_exit(&holder, 0, None, Error::InvalidAmount);
    s.reject_exit(&holder, 1, None, Error::AmountTooSmall);
    s.reject_exit(&holder, 100 * UNIT, Some(&target), Error::ReserveSufficient);
    s.reject_exit(&holder, 200 * UNIT, None, Error::NotEnoughBacking);
    s.reject_exit(&holder, 200 * UNIT, Some(&safe), Error::TargetNotEligible);
    s.reject_exit(&safe, 101 * UNIT, None, Error::InsufficientBalance);
    s.bond.freeze(&holder);
    s.reject_exit(&holder, UNIT, None, Error::PositionFrozen);
    s.bond.unfreeze(&holder);
    let price = s.price.exit_price();
    assert_eq!(s.exit(&holder, 100 * UNIT, None), Ok(()));
    let gross = 100 * UNIT * UNIT / price;
    // The fee is rounded up.
    assert_eq!(s.bond.balance(&holder), gross - (gross + 999) / 1_000);
    s.env.set_auths(&[]);
    let args = (&holder, UNIT, None::<Address>).into_val(&s.env);
    assert!(s.invoke("exit", args).is_err());
}

/// Finding S-15 (docs/security.md#s-15): with the same steps the key took
/// 1,498.9995 of the 1,500 bonds for 0.15 PTSI, in an hour. Here the thief has
/// the reporter's key as well.
#[test]
fn a_stolen_price_admin_key_takes_nothing_and_borrowers_can_leave() {
    let s = Setup::new();
    // Owes 9% of what the bonds are worth.
    let borrower = s.position(1_000 * UNIT, 100 * UNIT);
    s.fund_reserve(500 * UNIT);
    let thief = s.holder(UNIT);
    s.vault.pause();
    s.vault.set_exit_only(&true);

    // The limit cannot be lifted, neither now nor later.
    let mut rules = s.rules();
    rules.params.max_nav_jump_bps = 10_000;
    let refusal = soroban_sdk::Error::from_contract_error(INVALID_PARAMS);
    assert_eq!(s.price.try_propose_rules(&rules), Err(Ok(refusal)));
    // Another reporter, other sources and the widest limits wait.
    let before = s.rules();
    let own = |price: i128| s.env.register(TestOracle, (price,));
    let worst = price_wasm::Rules {
        params: price_wasm::Params {
            max_nav_jump_bps: 200,
            max_deviation_bps: 100,
            ..before.params.clone()
        },
        reporter: thief.clone(),
        oracles: vec![&s.env, own(1_000), own(1_000)],
        asset: before.asset.clone(),
    };
    s.price.propose_rules(&worst);
    let pending = s.price.pending_rules().unwrap();
    assert_eq!(pending.effective_at, START + DELAY);

    // 0.0001 dollars per bond, and then the most a report can do.
    for elapsed in [HOUR, 2 * DAY, DELAY - 1] {
        s.at(elapsed);
        assert_eq!(s.rules(), before);
        refused(&s, 1_000, START + elapsed, INVALID_REPORT);
        let lowest = (s.price.last_report().nav * 99 + 99) / 100;
        s.price.report_nav(&lowest, &(START + elapsed));
        s.reject(Op::Redeem, &thief, 500_000, Error::PriceDeviation);
        s.reject_from(&thief, 1_000_500, &borrower, Error::PriceDeviation);
    }
    assert_eq!(s.bond.balance(&thief), 0);
    assert_eq!(s.ptsi.balance(&thief), UNIT);
    // To the last second, whoever pays back leaves with every bond.
    s.accept(Op::Repay, &borrower, 100 * UNIT);
    s.accept(Op::Withdraw, &borrower, 1_000 * UNIT);
    assert_eq!(s.vault.position(&borrower).collateral, 0);
}

/// Known limit (docs/security.md#s-15): a proposal nobody cancels does come
/// into force, and then one key signs the value and the sources. The turn of
/// S-14 still takes nothing in an hour. It needs the value held down for more
/// than thirty days, in sight of everybody.
#[test]
fn rules_nobody_stopped_give_the_thief_one_turn_in_thirty_days() {
    let s = Setup::new();
    s.fund_reserve(500 * UNIT);
    let thief = s.user(10_000 * UNIT);
    let source = || {
        let address = s.env.register(TestOracle, (NAV,));
        TestOracleClient::new(&s.env, &address)
    };
    let own = [source(), source()];
    let mut rules = s.rules();
    rules.params.max_nav_jump_bps = 200;
    rules.oracles = vec![&s.env, own[0].address.clone(), own[1].address.clone()];
    s.price.propose_rules(&rules);
    s.at(DELAY);
    s.price.report_nav(&NAV, &(START + DELAY));
    s.accept(Op::Sell, &thief, 10_000 * UNIT);
    let lower = |elapsed: u64, nav: i128| {
        s.at(elapsed);
        s.price.report_nav(&nav, &(START + elapsed));
        own.iter().for_each(|oracle| oracle.set_price(&nav));
    };
    let dip = NAV * 98 / 100;
    lower(DELAY + HOUR, dip);
    let ptsi = s.ptsi.balance(&thief);
    s.accept(Op::Redeem, &thief, ptsi / 2);
    let half = s.bond.balance(&thief);
    assert!(half < 5_000 * UNIT * 9_971 / 10_000, "{half}");
    lower(DELAY + 31 * DAY, dip);
    lower(DELAY + 32 * DAY, dip);
    s.accept(Op::Redeem, &thief, s.ptsi.balance(&thief));
    let gain = s.bond.balance(&thief) - half - 5_000 * UNIT;
    // At most 2% of what is turned over, less the fees and what the low value
    // grew in the month.
    assert!(gain > 74 * UNIT && gain < 75 * UNIT, "{gain}");
}

/// `exit` counts what the bond grew in a silence. The first report after it used
/// to forget that growth, and 500 PTSI took bonds worth 0.82% more after 180
/// days, 2.34% after a year, and 1.38% if that report was 1% higher.
#[test]
fn the_first_report_after_a_long_silence_does_not_make_the_exit_cheap() {
    for (days, step_bps) in [(90, 0), (180, 0), (365, 0), (365, 100)] {
        let s = Setup::new();
        s.fund_reserve(1_000 * UNIT);
        let holder = s.holder(500 * UNIT);
        // 0.0000827 a day, what USTRY grew on average (docs/accrual.md).
        let real = NAV + NAV * 827 * i128::from(days) / UNIT;
        s.at(days * DAY);
        s.set_oracles(real);
        s.price
            .report_nav(&(NAV + NAV * step_bps / 10_000), &(START + days * DAY));
        assert_eq!(s.exit(&holder, 500 * UNIT, None), Ok(()));
        let worth = s.bond.balance(&holder) * real / UNIT;
        assert!(worth < 499 * UNIT, "{days} days: {worth}");
    }
}

/// `exit` measures a loan at the lowest value of thirty days, so it reaches a
/// little under the line of `redeem_from`. The loan loses no value, and nobody
/// can use that to stop its repayment.
#[test]
fn the_exit_reaches_a_loan_just_under_the_line_and_it_can_still_be_repaid() {
    let s = Setup::new();
    for day in 1..=29u64 {
        s.at(day * DAY);
        let nav = NAV + NAV * 827 * i128::from(day) / UNIT;
        s.price.report_nav(&nav, &(START + day * DAY));
        s.set_oracles(nav);
    }
    let price = s.price.mint_price();
    let borrow = |bps: i128| s.position(1_000 * UNIT, 1_000 * price * bps / 10_000);
    let (user, lower) = (borrow(7_985), borrow(7_975));
    let somebody = s.holder(UNIT);
    s.reject_from(&somebody, 3, &user, Error::TargetNotEligible);
    s.reject_exit(&somebody, 3, Some(&lower), Error::TargetNotEligible);
    let before = s.vault.position(&user);
    assert_eq!(s.exit(&somebody, 3, Some(&user)), Ok(()));
    let after = s.vault.position(&user);
    let (bonds, debt) = (
        before.collateral - after.collateral,
        before.debt - after.debt,
    );
    assert!(debt > 0 && bonds * price / UNIT <= debt);
    // What was signed before still pays everything.
    assert_eq!(s.run(Op::Repay, &user, before.debt), Ok(()));
    s.accept(Op::Withdraw, &user, after.collateral);
}
