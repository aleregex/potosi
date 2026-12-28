//! Each operation on its own: valid, at the limit, one unit over, bad
//! amounts, paused, position frozen and vault frozen.

use soroban_sdk::Address;

use super::*;

/// 1,000 bonds of collateral, 1,000 in the wallet, 488.25 PTSI of debt.
const DEBT: i128 = LIMIT_1000 / 2;

fn indebted(s: &Setup) -> Address {
    s.position(1_000 * UNIT, DEBT)
}

#[test]
fn zero_and_negative_amounts_are_rejected() {
    let s = Setup::new();
    let user = indebted(&s);
    for op in ALL_OPS {
        for amount in [0, -1, -UNIT, i128::MIN] {
            s.reject(op, &user, amount, Error::InvalidAmount);
        }
    }
}

// ---------- Deposit ----------

#[test]
fn deposit_moves_bonds_into_the_vault() {
    let s = Setup::new();
    let user = s.user(1_000 * UNIT);
    s.accept(Op::Deposit, &user, 400 * UNIT);
    let state = s.state(&user);
    assert_eq!(
        state.position,
        Position {
            collateral: 400 * UNIT,
            debt: 0,
            state: PositionState::Active
        }
    );
    assert_eq!(
        state.totals,
        Totals {
            collateral: 400 * UNIT,
            debt: 0,
            reserve: 0,
            sold: 0,
            surplus: 0
        }
    );
    assert_eq!(state.user_bonds, 600 * UNIT);
    assert_eq!(state.vault_bonds, 400 * UNIT);
}

#[test]
fn deposit_takes_the_whole_balance_and_not_one_unit_more() {
    let s = Setup::new();
    let user = s.user(1_000 * UNIT);
    s.reject(
        Op::Deposit,
        &user,
        1_000 * UNIT + 1,
        Error::InsufficientBalance,
    );
    s.accept(Op::Deposit, &user, 1_000 * UNIT);
    s.reject(Op::Deposit, &user, 1, Error::InsufficientBalance);
}

#[test]
fn deposit_works_while_paused_and_on_stale_data() {
    let s = Setup::new();
    let user = s.user(UNIT);
    s.vault.pause();
    s.at(1_000 * HOUR);
    s.accept(Op::Deposit, &user, UNIT);
}

// ---------- Mint ----------

#[test]
fn mint_gives_ptsi_to_the_user() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 0);
    s.accept(Op::Mint, &user, 100 * UNIT);
    let state = s.state(&user);
    assert_eq!(state.position.debt, 100 * UNIT);
    assert_eq!(state.position.collateral, 1_000 * UNIT);
    assert_eq!(state.totals.debt, 100 * UNIT);
    assert_eq!(state.user_ptsi, 100 * UNIT);
    assert_eq!(state.supply, 100 * UNIT);
}

#[test]
fn mint_reaches_the_limit_exactly() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 0);
    s.reject(Op::Mint, &user, LIMIT_1000 + 1, Error::AboveLimit);
    s.accept(Op::Mint, &user, LIMIT_1000);
    s.reject(Op::Mint, &user, 1, Error::AboveLimit);
}

#[test]
fn mint_counts_existing_debt() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, LIMIT_1000 - 1);
    s.reject(Op::Mint, &user, 2, Error::AboveLimit);
    s.accept(Op::Mint, &user, 1);
}

#[test]
fn mint_without_collateral_is_rejected() {
    let s = Setup::new();
    let user = s.user(UNIT);
    s.reject(Op::Mint, &user, 1, Error::AboveLimit);
    s.reject(Op::Pay, &user, 1, Error::AboveLimit);
}

// ---------- Pay ----------

#[test]
fn pay_delivers_to_the_recipient_in_one_step() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 0);
    s.accept(Op::Pay, &user, 250 * UNIT);
    let state = s.state(&user);
    assert_eq!(state.position.debt, 250 * UNIT);
    assert_eq!(state.supplier_ptsi, 250 * UNIT);
    assert_eq!(state.user_ptsi, 0);
}

#[test]
fn pay_reaches_the_limit_exactly() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 0);
    s.reject(Op::Pay, &user, LIMIT_1000 + 1, Error::AboveLimit);
    s.accept(Op::Pay, &user, LIMIT_1000);
    assert_eq!(s.ptsi.balance(&s.supplier), LIMIT_1000);
}

#[test]
fn pay_rejects_the_vault_as_recipient_before_anything_else() {
    let s = Setup::new();
    let user = indebted(&s);
    let before = s.state(&user);
    for amount in [1, 0] {
        let outcome = s.vault.try_pay(&user, &s.vault.address, &amount);
        assert_eq!(outcome, Err(Ok(Error::InvalidRecipient)));
    }
    assert_eq!(s.state(&user), before);
}

/// This vault works with a PTSI that never named it, so the token refuses to
/// mint: the last step fails after the debt was already written.
#[test]
fn pay_and_mint_are_atomic_when_the_last_step_fails() {
    let s = Setup::deploy(NO_CAPS, |env, (admin, bond, _, price, config)| {
        let foreign: Address = env.register(ptsi_wasm::WASM, (admin,));
        env.register(crate::Vault, (admin, bond, foreign, price, config))
    });
    let user = s.position(1_000 * UNIT, 0);
    let before = s.state(&user);
    for op in [Op::Mint, Op::Pay] {
        // PTSI's own `VaultNotSet`.
        let refused = soroban_sdk::Error::from_contract_error(400);
        assert_eq!(s.run(op, &user, UNIT), Err(refused));
        assert_eq!(s.state(&user), before);
    }
}

// ---------- Repay ----------

#[test]
fn repay_burns_ptsi_and_lowers_the_debt() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 500 * UNIT);
    s.accept(Op::Repay, &user, 200 * UNIT);
    let state = s.state(&user);
    assert_eq!(state.position.debt, 300 * UNIT);
    assert_eq!(state.position.collateral, 1_000 * UNIT);
    assert_eq!(state.totals.debt, 300 * UNIT);
    assert_eq!(state.user_ptsi, 300 * UNIT);
    assert_eq!(state.supply, 300 * UNIT);
}

#[test]
fn repay_takes_the_whole_debt_and_not_one_unit_more() {
    let s = Setup::new();
    let user = indebted(&s);
    // Extra PTSI, so the debt is what stops it.
    s.vault.pay(&s.position(1_000 * UNIT, 0), &user, &UNIT);
    let before = s.state(&user);
    assert_eq!(s.run(Op::Repay, &user, DEBT + 1), Ok(()));
    let mut expected = before.clone();
    expected.position.debt = 0;
    expected.totals.debt -= DEBT;
    expected.user_ptsi -= DEBT;
    expected.supply -= DEBT;
    assert_eq!(s.state(&user), expected);
    s.reject(Op::Repay, &user, 1, Error::RepayExceedsDebt);
}

#[test]
fn repay_needs_the_ptsi_in_the_wallet() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 500 * UNIT);
    s.accept(Op::Pay, &user, 100 * UNIT);
    // Owes 600, holds 500.
    s.reject(Op::Repay, &user, 500 * UNIT + 1, Error::InsufficientBalance);
    s.accept(Op::Repay, &user, 500 * UNIT);
    s.reject(Op::Repay, &user, 100 * UNIT, Error::InsufficientBalance);
}

// ---------- Withdraw ----------

#[test]
fn withdraw_returns_everything_when_nothing_is_owed() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 0);
    let over = 1_000 * UNIT + 1;
    s.reject(Op::Withdraw, &user, over, Error::InsufficientCollateral);
    s.accept(Op::Withdraw, &user, 1_000 * UNIT);
    let state = s.state(&user);
    assert_eq!(state.position.collateral, 0);
    assert_eq!(state.totals.collateral, 0);
    assert_eq!(state.user_bonds, 2_000 * UNIT);
    assert_eq!(state.vault_bonds, 0);
}

#[test]
fn withdraw_leaves_exactly_what_covers_the_debt() {
    let s = Setup::new();
    let user = indebted(&s);
    s.reject(Op::Withdraw, &user, 500 * UNIT + 1, Error::AboveLimit);
    s.accept(Op::Withdraw, &user, 500 * UNIT);
    s.reject(Op::Withdraw, &user, 1, Error::AboveLimit);
    assert_eq!(s.vault.position(&user).collateral, 500 * UNIT);
}

#[test]
fn withdraw_never_reaches_another_users_collateral() {
    let s = Setup::new();
    let user = s.position(UNIT, 0);
    s.position(1_000 * UNIT, 0);
    s.reject(Op::Withdraw, &user, UNIT + 1, Error::InsufficientCollateral);
}

// ---------- Paused ----------

#[test]
fn a_pause_stops_mint_and_pay_only() {
    let s = Setup::new();
    let user = indebted(&s);
    s.vault.pause();
    s.reject(Op::Mint, &user, 1, Error::Paused);
    s.reject(Op::Pay, &user, 1, Error::Paused);
    s.accept(Op::Deposit, &user, 1);
    s.accept(Op::Withdraw, &user, 1);
    s.accept(Op::Repay, &user, DEBT);
    s.accept(Op::Withdraw, &user, 1_000 * UNIT);
    s.accept(Op::Deposit, &user, UNIT);
    s.vault.unpause();
    s.accept(Op::Mint, &user, 1);
    s.accept(Op::Pay, &user, 1);
}

// ---------- Frozen ----------

#[test]
fn a_frozen_user_can_only_repay() {
    let s = Setup::new();
    let user = indebted(&s);
    let other = indebted(&s);
    s.bond.freeze(&user);
    assert_eq!(s.vault.position(&user).state, PositionState::Frozen);
    for op in [Op::Deposit, Op::Mint, Op::Pay, Op::Withdraw] {
        s.reject(op, &user, 1, Error::PositionFrozen);
    }
    s.accept(Op::Repay, &user, DEBT);
    s.reject(Op::Withdraw, &user, 1, Error::PositionFrozen);

    // Nobody else notices.
    assert_eq!(s.vault.position(&other).state, PositionState::Active);
    for op in ALL_OPS {
        s.accept(op, &other, 10);
    }

    s.bond.unfreeze(&user);
    assert_eq!(s.vault.position(&user).state, PositionState::Active);
    s.accept(Op::Withdraw, &user, 1_000 * UNIT);
}

#[test]
fn a_frozen_vault_only_accepts_repayments() {
    let s = Setup::new();
    let user = indebted(&s);
    s.bond.freeze(&s.vault.address);
    for op in [Op::Deposit, Op::Mint, Op::Pay, Op::Withdraw] {
        s.reject(op, &user, 1, Error::VaultFrozen);
    }
    s.accept(Op::Repay, &user, DEBT);
    s.bond.unfreeze(&s.vault.address);
    s.accept(Op::Withdraw, &user, 1_000 * UNIT);
}

/// A position the vault itself marked as frozen, and nobody synced since,
/// is halted even though the bond issuer's flag is clear.
#[test]
fn a_position_stored_as_frozen_can_only_repay() {
    let s = Setup::new();
    let user = indebted(&s);
    s.store_as_frozen(&user);
    for op in [Op::Deposit, Op::Mint, Op::Pay, Op::Withdraw] {
        s.reject(op, &user, 1, Error::PositionFrozen);
    }
    s.accept(Op::Repay, &user, DEBT);
    assert_eq!(s.vault.position(&user).state, PositionState::Frozen);
}

// ---------- Order of checks, same as the mock ----------

#[test]
fn the_first_failing_check_decides_the_error() {
    let s = Setup::new();
    let user = indebted(&s);
    s.bond.freeze(&user);
    s.bond.freeze(&s.vault.address);
    s.vault.pause();
    s.at(97 * HOUR);
    let too_much = 1_000_000 * UNIT;

    for op in ALL_OPS {
        s.reject(op, &user, 0, Error::InvalidAmount);
    }
    s.reject(Op::Mint, &user, too_much, Error::Paused);
    s.reject(Op::Withdraw, &user, too_much, Error::InsufficientCollateral);
    // A repayment asks for none of that, and takes the debt at most.
    let debt = s.vault.position(&user).debt;
    s.ptsi.transfer(&user, &s.supplier, &1);
    s.reject(Op::Repay, &user, too_much, Error::InsufficientBalance);
    s.ptsi.transfer(&s.supplier, &user, &1);
    assert_eq!(s.vault.position(&user).debt, debt);
    s.vault.unpause();
    for op in [Op::Deposit, Op::Mint, Op::Pay] {
        s.reject(op, &user, too_much, Error::VaultFrozen);
    }
    s.bond.unfreeze(&s.vault.address);
    for op in [Op::Deposit, Op::Mint, Op::Pay] {
        s.reject(op, &user, too_much, Error::PositionFrozen);
    }
    s.bond.unfreeze(&user);
    s.reject(Op::Deposit, &user, too_much, Error::InsufficientBalance);
    s.reject(Op::Mint, &user, too_much, Error::StalePrice);
}

// ---------- Bond allowlist ----------

/// The bond can start requiring authorization. The bond itself then refuses
/// the transfer, and its code 1 means `NotAuthorized` here too.
#[test]
fn an_allowlist_on_the_bond_stops_transfers_without_side_effects() {
    let s = Setup::new();
    let user = indebted(&s);
    s.bond.set_auth_required(&true);
    for op in [Op::Deposit, Op::Withdraw] {
        s.reject(op, &user, 1, Error::NotAuthorized);
    }
    s.accept(Op::Repay, &user, DEBT);
    s.bond.set_authorized(&s.vault.address, &true);
    s.bond.set_authorized(&user, &true);
    s.accept(Op::Withdraw, &user, 1_000 * UNIT);
}
