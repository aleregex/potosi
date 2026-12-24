//! The Potosí vault: holds tokenized Treasury bonds as collateral and issues
//! PTSI against them. Rules, order of checks and invariants: `docs/vault.md`.
//!
//! Every function follows the same shape: authorization, checks, storage,
//! then the token call and the event. An error reverts the whole call.
#![no_std]

mod external;
mod math;
mod storage;
mod types;

#[cfg(test)]
mod test;

use soroban_sdk::{contract, contractimpl, panic_with_error, Address, Env};

use external::{issuance_terms, BondClient, PtsiClient};
use math::{add, max_debt, sub};

pub use types::{
    Config, Contracts, Deposited, Error, IssuancePaused, IssuanceResumed, Minted, Paid, Position,
    PositionState, Repaid, Totals, Withdrawn,
};

/// Decimals of the bond, of PTSI and of every amount here.
const DECIMALS: u32 = 7;

#[contract]
pub struct Vault;

#[contractimpl]
impl Vault {
    /// The bond, the PTSI token and the price contract must already exist, and
    /// can never be replaced. PTSI still has to name this vault afterwards.
    pub fn __constructor(
        env: Env,
        admin: Address,
        bond: Address,
        ptsi: Address,
        price: Address,
        config: Config,
    ) {
        let valid = config.account_cap >= 0
            && config.total_cap >= 0
            && bond != ptsi
            && BondClient::new(&env, &bond).decimals() == DECIMALS
            && PtsiClient::new(&env, &ptsi).decimals() == DECIMALS;
        if !valid {
            panic_with_error!(&env, Error::InvalidConfig);
        }
        let contracts = Contracts { bond, ptsi, price };
        storage::initialize(&env, &admin, &contracts, &config);
    }

    // ---- Users ----

    /// Moves bonds from the user's wallet into their position.
    pub fn deposit(env: Env, user: Address, amount: i128) -> Result<(), Error> {
        user.require_auth();
        require(amount > 0, Error::InvalidAmount)?;
        let mut position = storage::position(&env, &user);
        let bond = BondClient::new(&env, &storage::contracts(&env).bond);
        require_bonds_can_move(&env, &bond, &user, &position)?;
        require(bond.balance(&user) >= amount, Error::InsufficientBalance)?;

        let mut totals = storage::totals(&env);
        position.collateral = add(position.collateral, amount)?;
        totals.collateral = add(totals.collateral, amount)?;
        storage::save(&env, &user, &position, &totals);

        bond.transfer(&user, &env.current_contract_address(), &amount);
        let collateral = position.collateral;
        Deposited {
            user,
            amount,
            collateral,
        }
        .publish(&env);
        Ok(())
    }

    /// Issues PTSI to the user against their collateral.
    pub fn mint(env: Env, user: Address, amount: i128) -> Result<(), Error> {
        user.require_auth();
        let (debt, price) = issue(&env, &user, &user, amount)?;
        Minted {
            user,
            amount,
            debt,
            price,
        }
        .publish(&env);
        Ok(())
    }

    /// `mint`, delivered to `to` instead of the user.
    pub fn pay(env: Env, user: Address, to: Address, amount: i128) -> Result<(), Error> {
        user.require_auth();
        // PTSI sent to the vault could never be recovered.
        require(
            to != env.current_contract_address(),
            Error::InvalidRecipient,
        )?;
        let (debt, price) = issue(&env, &user, &to, amount)?;
        Paid {
            user,
            to,
            amount,
            debt,
            price,
        }
        .publish(&env);
        Ok(())
    }

    /// Burns the user's PTSI and lowers their debt. Never depends on the
    /// price, on a pause or on a freeze.
    pub fn repay(env: Env, user: Address, amount: i128) -> Result<(), Error> {
        user.require_auth();
        require(amount > 0, Error::InvalidAmount)?;
        let mut position = storage::position(&env, &user);
        require(amount <= position.debt, Error::RepayExceedsDebt)?;
        let ptsi = PtsiClient::new(&env, &storage::contracts(&env).ptsi);
        require(ptsi.balance(&user) >= amount, Error::InsufficientBalance)?;

        let mut totals = storage::totals(&env);
        position.debt = sub(position.debt, amount)?;
        totals.debt = sub(totals.debt, amount)?;
        storage::save(&env, &user, &position, &totals);

        ptsi.burn_from_vault(&user, &amount);
        let debt = position.debt;
        Repaid { user, amount, debt }.publish(&env);
        Ok(())
    }

    /// Returns bonds to the user's wallet. What stays must cover the debt.
    pub fn withdraw(env: Env, user: Address, amount: i128) -> Result<(), Error> {
        user.require_auth();
        require(amount > 0, Error::InvalidAmount)?;
        let mut position = storage::position(&env, &user);
        require(amount <= position.collateral, Error::InsufficientCollateral)?;
        let contracts = storage::contracts(&env);
        let bond = BondClient::new(&env, &contracts.bond);
        require_bonds_can_move(&env, &bond, &user, &position)?;

        position.collateral = sub(position.collateral, amount)?;
        if position.debt > 0 {
            let terms = issuance_terms(&env, &contracts.price)?;
            let limit = max_debt(position.collateral, &terms)?;
            require(position.debt <= limit, Error::AboveLimit)?;
        }
        let mut totals = storage::totals(&env);
        totals.collateral = sub(totals.collateral, amount)?;
        storage::save(&env, &user, &position, &totals);

        bond.transfer(&env.current_contract_address(), &user, &amount);
        let collateral = position.collateral;
        Withdrawn {
            user,
            amount,
            collateral,
        }
        .publish(&env);
        Ok(())
    }

    // ---- Admin ----

    /// Stops `mint` and `pay`. Never stops `repay` or `withdraw`.
    pub fn pause(env: Env) {
        storage::admin(&env).require_auth();
        storage::set_paused(&env, true);
        IssuancePaused {}.publish(&env);
    }

    pub fn unpause(env: Env) {
        storage::admin(&env).require_auth();
        storage::set_paused(&env, false);
        IssuanceResumed {}.publish(&env);
    }

    // ---- Views ----

    /// A user the bond issuer froze shows as `Frozen` right away.
    pub fn position(env: Env, user: Address) -> Position {
        let mut position = storage::position(&env, &user);
        let bond = BondClient::new(&env, &storage::contracts(&env).bond);
        if position.state == PositionState::Active && bond.is_frozen(&user) {
            position.state = PositionState::Frozen;
        }
        position
    }

    pub fn totals(env: Env) -> Totals {
        storage::totals(&env)
    }

    pub fn admin(env: Env) -> Address {
        storage::admin(&env)
    }

    pub fn contracts(env: Env) -> Contracts {
        storage::contracts(&env)
    }

    pub fn config(env: Env) -> Config {
        storage::config(&env)
    }

    pub fn paused(env: Env) -> bool {
        storage::paused(&env)
    }
}

/// Adds debt to `user` and creates the same PTSI in `to`. The caller has
/// already authorized `user`. Returns the new debt and the price used.
fn issue(env: &Env, user: &Address, to: &Address, amount: i128) -> Result<(i128, i128), Error> {
    require(amount > 0, Error::InvalidAmount)?;
    require(!storage::paused(env), Error::Paused)?;
    let mut position = storage::position(env, user);
    let contracts = storage::contracts(env);
    let bond = BondClient::new(env, &contracts.bond);
    require_bonds_can_move(env, &bond, user, &position)?;

    let terms = issuance_terms(env, &contracts.price)?;
    let limit = max_debt(position.collateral, &terms)?;
    // Same as `debt + amount <= limit`, in a form that cannot overflow.
    require(amount <= sub(limit, position.debt)?, Error::AboveLimit)?;

    let mut totals = storage::totals(env);
    position.debt = add(position.debt, amount)?;
    totals.debt = add(totals.debt, amount)?;
    let config = storage::config(env);
    require(
        within_cap(position.debt, config.account_cap),
        Error::AccountCapExceeded,
    )?;
    require(
        within_cap(totals.debt, config.total_cap),
        Error::TotalCapExceeded,
    )?;
    storage::save(env, user, &position, &totals);

    PtsiClient::new(env, &contracts.ptsi).mint(to, &amount);
    Ok((position.debt, terms.price))
}

/// Neither the vault nor the position is halted by the bond issuer.
fn require_bonds_can_move(
    env: &Env,
    bond: &BondClient,
    user: &Address,
    position: &Position,
) -> Result<(), Error> {
    let vault = env.current_contract_address();
    require(!bond.is_frozen(&vault), Error::VaultFrozen)?;
    let halted = position.state == PositionState::Frozen || bond.is_frozen(user);
    require(!halted, Error::PositionFrozen)
}

/// A cap of zero means no cap.
fn within_cap(debt: i128, cap: i128) -> bool {
    cap == 0 || debt <= cap
}

fn require(condition: bool, error: Error) -> Result<(), Error> {
    if condition {
        Ok(())
    } else {
        Err(error)
    }
}
