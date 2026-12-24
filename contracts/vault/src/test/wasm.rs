//! The compiled vault behaves like the native one used by the other tests.

use super::*;

fn compiled() -> Setup {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/target/wasm32v1-none/release/potosi_vault.wasm"
    );
    let wasm = std::fs::read(path).expect("run `stellar contract build` first");
    Setup::deploy(NO_CAPS, |env, args| env.register(wasm.as_slice(), args))
}

/// Needs `stellar contract build` in this crate first.
#[test]
#[ignore = "needs the compiled vault"]
fn the_compiled_vault_runs_the_main_flow() {
    let s = compiled();
    let user = s.user(1_000 * UNIT);

    s.accept(Op::Deposit, &user, 1_000 * UNIT);
    s.reject(Op::Mint, &user, LIMIT_1000 + 1, Error::AboveLimit);
    s.accept(Op::Mint, &user, LIMIT_1000 / 2);
    s.reject(Op::Withdraw, &user, 500 * UNIT + 1, Error::AboveLimit);
    s.accept(Op::Withdraw, &user, 500 * UNIT);
    s.reject(Op::Pay, &user, 1, Error::AboveLimit);
    s.accept(Op::Repay, &user, UNIT);
    s.accept(Op::Pay, &user, UNIT);

    s.set_oracles(NAV * 102 / 100);
    s.reject(Op::Mint, &user, 1, Error::PriceDeviation);
    s.set_oracles(0);
    s.reject(Op::Mint, &user, 1, Error::NotEnoughOracles);
    s.at(96 * HOUR + 1);
    s.reject(Op::Mint, &user, 1, Error::StalePrice);
    s.vault.pause();
    s.reject(Op::Mint, &user, 1, Error::Paused);
    s.bond.freeze(&user);
    s.reject(Op::Withdraw, &user, 1, Error::PositionFrozen);
    s.accept(Op::Repay, &user, UNIT);
    s.bond.unfreeze(&user);
    s.bond.set_auth_required(&true);
    s.reject(Op::Deposit, &user, UNIT, Error::NotAuthorized);
}

/// Needs `stellar contract build` in this crate first.
#[test]
#[ignore = "needs the compiled vault"]
fn the_compiled_vault_sells_redeems_and_closes() {
    let s = compiled();
    let target = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(2_000 * UNIT);
    let seller = s.user(10 * UNIT);
    s.reject(Op::Redeem, &caller, UNIT, Error::NotEnoughBacking);
    s.accept(Op::Sell, &seller, 10 * UNIT);
    s.reject(Op::Redeem, &caller, 1, Error::AmountTooSmall);
    s.accept(Op::Redeem, &caller, UNIT);
    s.reject_from(&caller, UNIT, &target, Error::ReserveSufficient);
    s.reject_from(&caller, 100 * UNIT, &seller, Error::TargetNotEligible);
    assert_eq!(s.redeem_from(&caller, 100 * UNIT, &target), Ok(()));

    // Age alone reports nobody.
    s.at(39 * HOUR);
    assert_eq!(s.close(&caller, &target), Ok(()));
    assert_eq!(s.vault.over_limit_since(&target), None);
    // Three reports, one an hour.
    s.move_nav(10_600_000);
    assert_eq!(s.close(&caller, &target), Ok(()));
    assert_eq!(s.vault.over_limit_since(&target), Some(START + 42 * HOUR));
    s.reject_close(&caller, &target, Error::NotClosable);
    s.at(66 * HOUR);
    assert_eq!(s.close(&caller, &target), Ok(()));
    assert_eq!(s.vault.position(&target).debt, 0);
    let health = s.vault.health();
    assert_eq!(health.bonds_held, health.bonds_expected);
}

/// Needs `stellar contract build` in this crate first.
#[test]
#[ignore = "needs the compiled vault"]
fn the_compiled_vault_books_a_clawback_and_lets_people_leave() {
    let s = compiled();
    let user = s.position(1_000 * UNIT, 100 * UNIT);
    let other = s.position(1_000 * UNIT, 0);
    s.fund_reserve(10 * UNIT);
    s.bond.freeze(&user);
    s.bond.clawback(&s.vault.address, &(1_015 * UNIT));
    s.vault.sync_freeze(&user);
    s.reject(Op::Withdraw, &other, 1, Error::UnbookedLoss);
    s.vault.write_off_loss();
    let position = s.vault.position(&user);
    assert_eq!(position.collateral, 0);
    assert_eq!(position.state, PositionState::Frozen);
    let health = s.vault.health();
    assert_eq!(health.shortfall, 5 * UNIT);
    assert_eq!(health.bonds_expected, health.bonds_held + health.shortfall);

    s.bond.unfreeze(&user);
    s.vault.release_position(&user);
    assert_eq!(s.vault.position(&user).state, PositionState::Active);
    s.vault.set_exit_only(&true);
    s.reject(Op::Deposit, &other, 1, Error::ExitOnly);
    s.accept(Op::Repay, &user, 100 * UNIT);
    s.accept(Op::Withdraw, &other, 995 * UNIT);
}

/// Needs `stellar contract build` in this crate first.
#[test]
#[ignore = "needs the compiled vault"]
fn the_compiled_vault_obeys_the_agent_within_its_limits() {
    let s = compiled();
    let user = s.position(1_000 * UNIT, 100 * UNIT);
    let agent = s.user(0);
    s.vault.set_agent(&user, &agent, &LIMITS);
    let no_allowance = soroban_sdk::Error::from_contract_error(101);
    assert_eq!(s.agent_topup(&agent, &user, UNIT), Err(no_allowance));
    s.approve(&user, 50 * UNIT);
    assert_eq!(s.agent_topup(&agent, &user, UNIT), Ok(()));
    assert_eq!(s.agent_repay(&agent, &user, UNIT), Ok(()));
    let position = s.vault.position(&user);
    assert_eq!(position.collateral, 1_001 * UNIT);
    assert_eq!(position.debt, 99 * UNIT);
    let too_much = Err(Error::AgentLimitExceeded.into());
    assert_eq!(s.agent_repay(&agent, &user, 10 * UNIT + 1), too_much);
    s.vault.revoke_agent(&user);
    let revoked = Err(Error::NotAuthorized.into());
    assert_eq!(s.agent_repay(&agent, &user, 1), revoked);
}
