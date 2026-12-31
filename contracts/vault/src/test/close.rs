//! Closing a position that stays over the close line.

use proptest::prelude::*;
use soroban_sdk::{testutils::Ledger as _, Address};

use super::*;
use crate::{AgentLimits, Config};

/// When the price falls in these tests.
const OVER: u64 = 42 * HOUR;

/// A full position, reported as over the line at `OVER`, and somebody with
/// enough PTSI to close it.
fn reported(s: &Setup) -> (Address, Address) {
    let user = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(LIMIT_1000);
    s.fall_at(OVER);
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert_eq!(s.vault.over_limit_since(&user), Some(START + OVER));
    (caller, user)
}

#[test]
fn a_healthy_position_does_not_change() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, LIMIT_1000);
    let empty = s.user(0);
    let caller = s.holder(LIMIT_1000);
    // The limit is still exactly the debt at 12 hours.
    for elapsed in [0, 12 * HOUR] {
        s.at(elapsed);
        for position in [&user, &empty] {
            let before = (s.state(&caller), s.state(position));
            assert_eq!(s.close(&caller, position), Ok(()));
            assert_eq!((s.state(&caller), s.state(position)), before);
        }
    }
}

#[test]
fn the_first_call_only_starts_the_clock() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(LIMIT_1000);
    s.fall_at(OVER);
    let before = (s.state(&caller), s.state(&user));
    assert_eq!(s.close(&caller, &user), Ok(()));
    let (caller_after, mut user_after) = (s.state(&caller), s.state(&user));
    assert_eq!(user_after.over_limit_since, Some(START + OVER));
    user_after.over_limit_since = None;
    assert_eq!((caller_after, user_after), before);
}

#[test]
fn executes_at_exactly_24_hours() {
    let s = Setup::new();
    let (caller, user) = reported(&s);
    s.reject_close(&caller, &user, Error::NotClosable);
    s.at(OVER + DAY - 1);
    s.reject_close(&caller, &user, Error::NotClosable);

    s.at(OVER + DAY);
    let before = s.state(&user);
    assert_eq!(s.close(&caller, &user), Ok(()));
    let after = s.state(&user);
    // The debt is worth 976.50 / 1.08 bonds, plus 2%.
    let seized = 9_222_500_000;
    let left = 1_000 * UNIT - seized;
    let position = Position {
        collateral: left,
        debt: 0,
        state: PositionState::Active,
    };
    assert_eq!(after.position, position);
    assert_eq!(after.over_limit_since, None);
    let totals = Totals {
        collateral: before.totals.collateral - seized,
        debt: before.totals.debt - LIMIT_1000,
        ..before.totals
    };
    assert_eq!(after.totals, totals);
    assert_eq!(after.supply, before.supply - LIMIT_1000);
    assert_eq!(after.vault_bonds, before.vault_bonds - seized);
    assert_eq!(after.user_ptsi, before.user_ptsi);
    assert_eq!(s.bond.balance(&caller), seized);
    assert_eq!(s.ptsi.balance(&caller), 0);

    // What was not seized is still the user's.
    let over = left + 1;
    s.reject(Op::Withdraw, &user, over, Error::InsufficientCollateral);
    s.accept(Op::Withdraw, &user, left);
}

/// Unlike sales and redemptions, bonds are seized at the mint price.
#[test]
fn seizes_at_the_mint_price() {
    let s = Setup::new();
    let (caller, user) = reported(&s);
    s.at(OVER + DAY);
    s.set_oracles(FALLEN - 50_000);
    assert_eq!(s.price.mint_price(), 10_750_000);
    assert_eq!(s.close(&caller, &user), Ok(()));
    // 976.5 x 1.02 / 1.075 = 926.53953488..., rounded down.
    assert_eq!(s.bond.balance(&caller), 9_265_395_348);
}

#[test]
fn the_caller_needs_ptsi_for_the_whole_debt() {
    let s = Setup::new();
    let (caller, user) = reported(&s);
    s.at(OVER + DAY);
    s.ptsi.transfer(&caller, &s.supplier, &1);
    s.reject_close(&caller, &user, Error::InsufficientBalance);
    s.ptsi.transfer(&s.supplier, &caller, &1);
    assert_eq!(s.close(&caller, &user), Ok(()));
}

#[test]
fn a_position_that_recovered_gets_its_clock_cleared() {
    let s = Setup::new();
    let (caller, user) = reported(&s);
    s.at(OVER + DAY);
    s.move_nav(NAV);
    let before = s.state(&user);
    assert_eq!(s.close(&caller, &user), Ok(()));
    let after = s.state(&user);
    assert_eq!(after.over_limit_since, None);
    assert_eq!(after.position, before.position);

    // The next time it starts from zero.
    s.fall_at(2 * OVER + DAY);
    assert_eq!(s.close(&caller, &user), Ok(()));
    s.reject_close(&caller, &user, Error::NotClosable);
}

/// Known limit (docs/security.md#s-2): nobody touched the position while it was
/// healthy, so a clock under three days old still counts.
#[test]
fn an_unnoticed_recovery_keeps_the_clock() {
    let s = Setup::new();
    let (caller, user) = reported(&s);
    s.move_nav(NAV);
    s.fall_at(2 * OVER);
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert_eq!(s.vault.position(&user).debt, 0);
}

/// Nothing can be borrowed against data this old, and the line still holds:
/// it uses the last official value, as long as the oracles agree with it.
#[test]
fn old_data_neither_stops_nor_causes_a_closing() {
    let s = Setup::new();
    let full = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(2 * LIMIT_1000);
    s.fall_at(OVER);
    // 971.50 of debt is under the line of 972.00.
    s.accept(Op::Repay, &full, 5 * UNIT);
    let user = s.position(1_000 * UNIT, 9_720_000_000);
    s.set_oracles(FALLEN - 10_000);
    s.at(OVER + 96 * HOUR + 1);
    assert_eq!(s.price.max_ltv_bps(), 0);
    s.reject(Op::Mint, &user, 1, Error::StalePrice);
    // At 1.0790000 the line is 971.10: both are over it now.
    for position in [&user, &full] {
        assert_eq!(s.close(&caller, position), Ok(()));
        s.reject_close(&caller, position, Error::NotClosable);
    }
    // Back at the last official value only one of them is.
    s.set_oracles(FALLEN);
    assert_eq!(s.close(&caller, &full), Ok(()));
    assert_eq!(s.vault.over_limit_since(&full), None);
    s.set_oracles(FALLEN - 10_000);
    s.at(OVER + 120 * HOUR + 1);
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert_eq!(s.vault.position(&user).debt, 0);
    assert_eq!(s.vault.position(&full).debt, 9_715_000_000);
}

#[test]
fn never_executes_without_a_trustworthy_price() {
    let s = Setup::new();
    let (caller, user) = reported(&s);
    s.at(OVER + DAY);
    s.set_oracles(NAV * 98 / 100);
    s.reject_close(&caller, &user, Error::PriceDeviation);
    s.set_oracles(0);
    s.reject_close(&caller, &user, Error::NotEnoughOracles);
}

/// After a fall of the official value the bonds do not cover the bonus.
#[test]
fn never_seizes_more_than_the_collateral() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(LIMIT_1000);
    // 976.50 of debt against 990.00 of bonds: 2% more would be 996.03.
    s.move_nav(9_900_000);
    assert_eq!(s.close(&caller, &user), Ok(()));
    s.env
        .ledger()
        .set_timestamp(s.env.ledger().timestamp() + DAY);
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert_eq!(s.bond.balance(&caller), 1_000 * UNIT);
    let position = s.vault.position(&user);
    assert_eq!((position.collateral, position.debt), (0, 0));
}

#[test]
fn works_while_paused() {
    let s = Setup::new();
    s.vault.pause();
    s.vault.unpause();
    let (caller, user) = reported(&s);
    s.vault.pause();
    s.at(OVER + DAY);
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert_eq!(s.vault.position(&user).debt, 0);
}

#[test]
fn stops_while_the_position_or_the_vault_is_frozen() {
    let s = Setup::new();
    let (caller, user) = reported(&s);
    s.at(OVER + DAY);
    s.bond.freeze(&user);
    s.reject_close(&caller, &user, Error::PositionFrozen);
    s.bond.freeze(&s.vault.address);
    s.reject_close(&caller, &user, Error::VaultFrozen);
    s.bond.unfreeze(&user);
    s.bond.unfreeze(&s.vault.address);
    s.store_as_frozen(&user);
    s.reject_close(&caller, &user, Error::PositionFrozen);
}

/// At every stage, and even when there is nothing to pay.
#[test]
fn a_frozen_caller_cannot_close() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(LIMIT_1000);
    s.bond.freeze(&caller);
    s.reject_close(&caller, &user, Error::PositionFrozen);
    s.fall_at(OVER);
    s.reject_close(&caller, &user, Error::PositionFrozen);
    s.bond.unfreeze(&caller);
    assert_eq!(s.close(&caller, &user), Ok(()));
    s.at(OVER + DAY);
    s.bond.freeze(&caller);
    s.reject_close(&caller, &user, Error::PositionFrozen);
    s.bond.unfreeze(&caller);
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert_eq!(s.vault.position(&user).debt, 0);
}

#[test]
fn a_user_can_close_their_own_position() {
    let s = Setup::new();
    let (_, user) = reported(&s);
    s.at(OVER + DAY);
    assert_eq!(s.close(&user, &user), Ok(()));
    let state = s.state(&user);
    assert_eq!(state.position.collateral, 777_500_000);
    assert_eq!(state.user_bonds, 19_222_500_000);
    assert_eq!(state.user_ptsi, 0);
}

/// At 90% of what the bonds are worth with 1% off, which is the least that any
/// rules of the price contract let `close` count them for: 1,000 bonds at
/// 1.0692000 carry 962.28. One unit more could be over the line.
const SURELY_HEALTHY: i128 = 9_622_800_000;

/// Until the debt is surely under the line, and then it does at once.
#[test]
fn a_part_of_the_debt_clears_the_clock_once_it_is_enough() {
    let s = Setup::new();
    let (caller, user) = reported(&s);
    s.accept(Op::Repay, &user, LIMIT_1000 - SURELY_HEALTHY - 1);
    assert_eq!(s.vault.over_limit_since(&user), Some(START + OVER));
    s.accept(Op::Repay, &user, 1);
    assert_eq!(s.vault.over_limit_since(&user), None);
    assert_eq!(s.vault.position(&user).debt, SURELY_HEALTHY);

    // A day after the report, over the line again: the owner has a new day.
    s.at(OVER + DAY - HOUR);
    s.move_nav(FALLEN * 98 / 100);
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert_eq!(
        s.vault.over_limit_since(&user),
        Some(START + OVER + DAY + 2 * HOUR)
    );
    s.reject_close(&caller, &user, Error::NotClosable);
}

#[test]
fn repaying_everything_clears_the_clock() {
    let s = Setup::new();
    let (caller, user) = reported(&s);
    s.accept(Op::Repay, &user, LIMIT_1000);
    assert_eq!(s.vault.over_limit_since(&user), None);
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert_eq!(s.vault.over_limit_since(&user), None);
}

/// 976.50 is 90% of 1,014.7774037 bonds at 1.0692000, rounded up.
#[test]
fn enough_new_bonds_clear_the_clock() {
    let needed = 10_147_774_037 - 1_000 * UNIT;
    for by_agent in [false, true] {
        let s = Setup::new();
        let (_, user) = reported(&s);
        let agent = s.user(0);
        s.approve(&user, needed);
        let limits = AgentLimits {
            max_per_op: needed,
            max_per_day: needed,
            ..LIMITS
        };
        assert_eq!(s.set_agent(&user, &agent, &limits), Ok(()));
        let add = |amount| match by_agent {
            true => s.agent_topup(&agent, &user, amount),
            false => s.run(Op::Deposit, &user, amount),
        };
        assert_eq!(add(needed - 1), Ok(()));
        assert_eq!(s.vault.over_limit_since(&user), Some(START + OVER));
        assert_eq!(add(1), Ok(()));
        assert_eq!(s.vault.over_limit_since(&user), None);
    }
}

#[test]
fn a_repayment_by_the_agent_clears_the_clock_too() {
    let s = Setup::new();
    let (_, user) = reported(&s);
    let agent = s.user(0);
    let limits = AgentLimits {
        max_per_op: 20 * UNIT,
        ..LIMITS
    };
    assert_eq!(s.set_agent(&user, &agent, &limits), Ok(()));
    assert_eq!(s.agent_repay(&agent, &user, 15 * UNIT), Ok(()));
    assert_eq!(s.vault.over_limit_since(&user), None);
}

/// Somebody else's redemption lowers the debt, and proves as much.
#[test]
fn being_redeemed_from_clears_the_clock_once_it_is_enough() {
    let s = Setup::new();
    let (caller, user) = reported(&s);
    assert_eq!(s.redeem_from(&caller, UNIT, &user), Ok(()));
    assert_eq!(s.vault.over_limit_since(&user), Some(START + OVER));
    assert_eq!(s.redeem_from(&caller, 200 * UNIT, &user), Ok(()));
    assert!(s.vault.position(&user).debt > 0);
    assert_eq!(s.vault.over_limit_since(&user), None);
}

/// The sources do not have to answer, or agree, for the clock to stop.
#[test]
fn the_clock_stops_without_asking_any_source() {
    let s = Setup::new();
    let (_, user) = reported(&s);
    s.set_oracles(0);
    s.accept(Op::Repay, &user, LIMIT_1000 - SURELY_HEALTHY);
    assert_eq!(s.vault.over_limit_since(&user), None);
}

/// A report can be used for two days once the first has passed. Then the next
/// call is a new report, and the owner has a new day.
#[test]
fn a_report_nobody_used_stops_counting() {
    let s = Setup::new();
    let (caller, user) = reported(&s);
    s.at(OVER + 3 * DAY);
    assert_eq!(s.vault.over_limit_since(&user), Some(START + OVER));
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert_eq!(s.vault.position(&user).debt, 0);

    let s = Setup::new();
    let (caller, user) = reported(&s);
    let late = OVER + 3 * DAY + 1;
    s.at(late);
    s.set_oracles(FALLEN);
    let before = s.state(&user);
    assert_eq!(s.close(&caller, &user), Ok(()));
    let after = s.state(&user);
    assert_eq!(after.position, before.position);
    assert_eq!(after.over_limit_since, Some(START + late));
    s.at(late + DAY - 1);
    s.reject_close(&caller, &user, Error::NotClosable);
    s.at(late + DAY);
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert_eq!(s.vault.position(&user).debt, 0);
}

/// The life of a report is counted from the end of the delay, however long.
#[test]
fn the_two_days_come_after_a_longer_delay() {
    let s = Setup::with_caps(Config {
        close_delay_secs: 7 * DAY,
        ..NO_CAPS
    });
    let (caller, user) = reported(&s);
    s.at(OVER + 9 * DAY);
    s.set_oracles(FALLEN);
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert_eq!(s.vault.position(&user).debt, 0);
}

proptest! {
    #![proptest_config(ProptestConfig {
        failure_persistence: None,
        ..ProptestConfig::with_cases(128)
    })]

    /// Repaying a part never takes away a clock that `close` would still need:
    /// whatever the market then says, inside the widest band there is, a
    /// position whose clock was cleared is not over the line.
    #[test]
    fn a_cleared_clock_is_never_one_that_close_would_start(
        repaid in 1..LIMIT_1000 / 20,
        band in 25u32..=100,
        below_bps in 0..=100i128,
    ) {
        let s = Setup::new();
        let (caller, user) = reported(&s);
        s.accept(Op::Repay, &user, repaid);
        if s.vault.over_limit_since(&user).is_none() {
            s.force_rules(|rules| rules.params.max_deviation_bps = band);
            let accrued = s.price.nav_accrued();
            s.set_oracles(accrued - accrued * below_bps.min(i128::from(band)) / 10_000);
            prop_assert_eq!(s.close(&caller, &user), Ok(()));
            prop_assert_eq!(s.vault.over_limit_since(&user), None);
        }
    }
}

/// No operation leaves a clock without debt, so the test stores one.
#[test]
fn a_deposit_clears_a_clock_without_debt() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 0);
    s.env.as_contract(&s.vault.address, || {
        crate::storage::start_clock(&s.env, &user, START);
    });
    s.accept(Op::Deposit, &user, 1);
    assert_eq!(s.vault.over_limit_since(&user), None);
}

/// Each of these proves the position is not over the line, so the next time it
/// is, the whole delay starts again.
#[test]
fn using_a_recovered_position_clears_its_clock() {
    for op in [Op::Mint, Op::Pay, Op::Withdraw] {
        let s = Setup::new();
        let (caller, user) = reported(&s);
        // A slightly higher value, so that there is room for one unit.
        s.move_nav(NAV + 10_000);
        assert!(s.vault.over_limit_since(&user).is_some());
        s.accept(op, &user, 1);
        assert_eq!(s.vault.over_limit_since(&user), None, "{op:?}");

        // The second time, well over 24 hours after the first report.
        s.ptsi.transfer(&s.holder(UNIT), &caller, &UNIT);
        s.fall_at(2 * OVER);
        assert_eq!(s.close(&caller, &user), Ok(()));
        let since = START + 2 * OVER;
        assert_eq!(s.vault.over_limit_since(&user), Some(since));
        s.at(2 * OVER + DAY - 1);
        s.reject_close(&caller, &user, Error::NotClosable);
        s.at(2 * OVER + DAY);
        assert_eq!(s.close(&caller, &user), Ok(()));
        assert_eq!(s.vault.position(&user).debt, 0);
    }
}

/// A rejected operation proves nothing.
#[test]
fn a_rejected_operation_keeps_the_clock() {
    let s = Setup::new();
    let (_, user) = reported(&s);
    for op in [Op::Mint, Op::Pay, Op::Withdraw] {
        s.reject(op, &user, 1, Error::AboveLimit);
    }
    assert_eq!(s.vault.over_limit_since(&user), Some(START + OVER));
}

/// Known limit (docs/security.md#s-7): in exit-only mode the owner cannot add
/// bonds, the clock goes on, and the position is closed a day later. More than
/// enough bonds are in their wallet all that time.
#[test]
fn exit_only_refuses_the_top_up_and_not_the_close() {
    let s = Setup::new();
    let (caller, user) = reported(&s);
    assert_eq!(s.bond.balance(&user), 1_000 * UNIT);
    s.vault.set_exit_only(&true);
    s.reject(Op::Deposit, &user, 1_000 * UNIT, Error::ExitOnly);
    s.at(OVER + DAY);
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert_eq!(s.vault.position(&user).debt, 0);
    assert!(s.vault.position(&user).collateral < 1_000 * UNIT);
}

// ---------- The line itself ----------

/// Borrowed to the limit on Friday. The official value ages and the price
/// does not move: nothing new can be borrowed, and nobody can be closed.
#[test]
fn a_weekend_closes_nobody() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(LIMIT_1000);
    for (elapsed, refusal) in [
        (42 * HOUR, Error::AboveLimit),
        (72 * HOUR, Error::AboveLimit),
        (100 * HOUR, Error::StalePrice),
        (30 * DAY, Error::StalePrice),
    ] {
        s.at(elapsed);
        s.reject(Op::Mint, &user, 1, refusal);
        s.reject(Op::Pay, &user, 1, refusal);
        s.reject(Op::Withdraw, &user, 1, refusal);
        let before = (s.state(&caller), s.state(&user));
        assert_eq!(before.1.over_limit_since, None);
        assert_eq!(s.close(&caller, &user), Ok(()));
        assert_eq!((s.state(&caller), s.state(&user)), before);
    }
}

/// 90% of 1,000 bonds at 1.0800000 is 972.0000000.
#[test]
fn exactly_at_the_line_is_not_over_it() {
    let s = Setup::new();
    let at_the_line = s.position(1_000 * UNIT, 9_720_000_000);
    let over_it = s.position(1_000 * UNIT, 9_720_000_001);
    let one_bond_unit_short = s.position(1_000 * UNIT - 1, 9_720_000_000);
    let caller = s.holder(UNIT);
    s.fall_at(OVER);
    for (user, since) in [
        (&at_the_line, None),
        (&over_it, Some(START + OVER)),
        (&one_bond_unit_short, Some(START + OVER)),
    ] {
        assert_eq!(s.close(&caller, user), Ok(()));
        assert_eq!(s.vault.over_limit_since(user), since);
    }
}

/// The closer gets the debt plus 2%, and the unit that does not divide stays
/// with the position.
#[test]
fn a_real_fall_closes_after_24_hours_and_rounds_against_the_caller() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(LIMIT_1000);
    let price = 10_700_000;
    s.move_nav(price);
    let start = s.env.ledger().timestamp() - START;
    assert_eq!(s.close(&caller, &user), Ok(()));
    s.at(start + DAY - 1);
    s.reject_close(&caller, &user, Error::NotClosable);
    s.at(start + DAY + 1);
    assert_eq!(s.close(&caller, &user), Ok(()));
    // 996.03 / 1.07 = 930.86915887850...
    let seized = s.bond.balance(&caller);
    assert_eq!(seized, 9_308_691_588);
    assert!(seized * price * 100 <= LIMIT_1000 * UNIT * 102);
    assert_eq!(
        s.vault.position(&user).collateral,
        1_000 * UNIT - 9_308_691_588
    );
}

/// Repaying a part, adding bonds or a higher price: `close` then finds the
/// position under the line and stops the clock.
#[test]
fn every_way_back_under_the_line_clears_the_clock() {
    type Recovery = fn(&Setup, &Address);
    let ways: [Recovery; 3] = [
        // Down to exactly 972.00.
        |s, user| s.accept(Op::Repay, user, LIMIT_1000 - 9_720_000_000),
        // 976.50 needs 1,004.6296297 bonds.
        |s, user| s.accept(Op::Deposit, user, 46_296_297),
        |s, _| s.move_nav(NAV),
    ];
    for recover in ways {
        let s = Setup::new();
        let (caller, user) = reported(&s);
        s.at(OVER + DAY);
        recover(&s, &user);
        let before = s.state(&user);
        assert!(before.over_limit_since.is_some());
        assert_eq!(s.close(&caller, &user), Ok(()));
        let after = State {
            over_limit_since: None,
            ..before
        };
        assert_eq!(s.state(&user), after);
    }
}

/// A close pays the whole bonus while the bonds are worth 102% of the debt.
/// From the line, that is a fall of 8.2%, and not one unit more.
#[test]
fn a_fall_of_8_2_percent_is_the_last_one_fully_covered() {
    for (price, missing) in [(9_960_300, false), (9_960_299, true)] {
        let s = Setup::new();
        let user = s.position(1_000 * UNIT, LIMIT_1000);
        let caller = s.holder(LIMIT_1000);
        s.move_nav(price);
        assert_eq!(s.close(&caller, &user), Ok(()));
        let now = s.env.ledger().timestamp() - START;
        s.at(now + DAY);
        assert_eq!(s.close(&caller, &user), Ok(()));
        let seized = s.bond.balance(&caller);
        assert_eq!(seized, 1_000 * UNIT);
        assert_eq!(seized * price * 100 < LIMIT_1000 * UNIT * 102, missing);
    }
}

/// The price contract cannot lend above the line any more. If another one did,
/// borrowing up to there would prove nothing about the line.
#[test]
fn borrowing_above_the_line_does_not_clear_the_clock() {
    for op in [Op::Mint, Op::Pay, Op::Withdraw] {
        let s = Setup::new();
        let (_, user) = reported(&s);
        s.force_rules(|rules| rules.params.ltv_fresh_bps = 9_500);
        s.accept(op, &user, 1);
        let since = s.vault.over_limit_since(&user);
        assert_eq!(since, Some(START + OVER), "{op:?}");
        // Back under the line it does, with or without debt.
        s.accept(Op::Repay, &user, 10 * UNIT);
        assert_eq!(s.vault.over_limit_since(&user), since);
        s.accept(op, &user, 1);
        assert_eq!(s.vault.over_limit_since(&user), None, "{op:?}");
    }
}

/// The line is the vault's own setting, not the borrowing limit.
#[test]
fn the_line_follows_the_configuration() {
    let config = Config {
        close_ltv_bps: 9_500,
        ..NO_CAPS
    };
    let s = Setup::with_caps(config);
    let user = s.position(1_000 * UNIT, LIMIT_1000);
    // 95% of 1,027.90 is 976.505, and of 1,027.80 it is 976.41.
    s.move_nav(10_279_000);
    assert_eq!(s.close(&user, &user), Ok(()));
    assert_eq!(s.vault.over_limit_since(&user), None);
    s.move_nav(10_278_000);
    assert_eq!(s.close(&user, &user), Ok(()));
    assert!(s.vault.over_limit_since(&user).is_some());
}

/// From an outside review of the contracts that testnet runs, where the first
/// call closed the loan. The owner is reported, gives a tenth back an hour
/// later and is healthy for a month. Then the bond falls: there is a new day.
#[test]
fn outside_an_owner_who_gave_a_part_back_gets_a_new_day() {
    let s = Setup::new();
    let (caller, user) = reported(&s);
    s.at(OVER + HOUR);
    s.accept(Op::Repay, &user, LIMIT_1000 / 10);
    // The payment itself stops the clock, and not only the age of the report.
    assert_eq!(s.vault.over_limit_since(&user), None);
    s.at(OVER + 30 * DAY);
    s.move_nav(9_400_000);
    let fallen = s.env.ledger().timestamp() - START;
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert!(s.vault.position(&user).debt > 0);
    s.at(fallen + DAY - 1);
    s.reject_close(&caller, &user, Error::NotClosable);
    s.at(fallen + DAY);
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert_eq!(s.vault.position(&user).debt, 0);
}

/// The control of the same review: the same loan and the same fall, with the
/// clock cleared by anybody while it was healthy, gets its day.
#[test]
fn outside_a_clock_cleared_in_time_gives_the_day() {
    let s = Setup::new();
    let (caller, user) = reported(&s);
    s.at(OVER + HOUR);
    s.accept(Op::Repay, &user, LIMIT_1000 / 10);
    assert_eq!(s.close(&caller, &user), Ok(()));
    s.at(OVER + 30 * DAY);
    s.move_nav(9_400_000);
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert!(s.vault.position(&user).debt > 0);
    s.reject_close(&caller, &user, Error::NotClosable);
}
