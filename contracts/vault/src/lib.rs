//! The Potosí vault: holds tokenized Treasury bonds as collateral and issues
//! PTSI against them. Rules, order of checks and invariants: `docs/vault.md`.
//!
//! Every function follows the same shape: authorization, checks, storage,
//! then the token call and the event. An error reverts the whole call.
#![no_std]

mod admin;
mod agent;
mod external;
mod freeze;
mod math;
mod storage;
mod types;

#[cfg(test)]
mod test;

use soroban_sdk::{contract, contractimpl, panic_with_error, Address, Env};

use external::{
    answers, exit_price, floor_price, is_frozen, issuance_terms, least_mint_price, mint_price,
    redeem_price, BondClient, PtsiClient, Terms,
};
use math::{
    add, bonds_for, bonds_to_raise, bonds_with_bonus, debt_above, less_fee, max_debt,
    sale_proceeds, sub, value_of, BPS,
};

pub use types::{
    AdminCancelled, AdminChanged, AdminProposed, AgentGrant, AgentLimits, AgentRepaid,
    AgentRevoked, AgentSet, AgentToppedUp, Config, Contracts, DailyUse, Deposited, Error,
    ExcessBooked, ExitOnlySet, Health, IssuancePaused, IssuanceResumed, LossBooked, LossWrittenOff,
    Minted, OverLimitCleared, OverLimitStarted, Paid, PendingAdmin, Position, PositionClosed,
    PositionFrozen, PositionReleased, PositionState, PositionUnfrozen, Redeemed, RedeemedFrom,
    Repaid, Settled, ShortfallCovered, Sold, Totals, VaultFrozen, VaultUnfrozen, Withdrawn,
};

/// Decimals of the bond, of PTSI and of every amount here.
const DECIMALS: u32 = 7;

const SECS_PER_DAY: u64 = 86_400;

// Bounds of the configuration, which nothing can change afterwards. Each one is
// explained in `docs/parameters.md`.

/// Fees of a sale and of a redemption.
const MAX_FEE_BPS: u32 = 100;
/// Below this share of its collateral a position is never redeemed from.
const MIN_REDEEM_FROM_LTV_BPS: u32 = 8_000;
/// The most the price contract ever lends, so a loan is never born over the line.
const MIN_CLOSE_LTV_BPS: u32 = 9_000;
const MAX_CLOSE_BONUS_BPS: u32 = 500;
/// How long a report can be used to close, once `close_delay_secs` has passed.
const REPORT_LIFE_SECS: u64 = 2 * SECS_PER_DAY;
const MIN_CLOSE_DELAY_SECS: u64 = SECS_PER_DAY;
const MAX_CLOSE_DELAY_SECS: u64 = 7 * SECS_PER_DAY;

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
            && config.sell_fee_bps <= MAX_FEE_BPS
            && config.redeem_fee_bps <= MAX_FEE_BPS
            && config.redeem_from_min_ltv_bps >= MIN_REDEEM_FROM_LTV_BPS
            && i128::from(config.redeem_from_min_ltv_bps) <= BPS
            && close_line_valid(&config)
            && bond != ptsi
            && BondClient::new(&env, &bond).decimals() == DECIMALS
            && PtsiClient::new(&env, &ptsi).decimals() == DECIMALS
            && answers(&env, &price);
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
        let collateral = add_collateral(&env, &user, amount)?;
        let vault = env.current_contract_address();
        bond_client(&env).transfer(&user, &vault, &amount);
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
    /// price, on a pause or on a freeze. More than what is owed pays what is
    /// owed, so nobody can make it fail by lowering the debt first.
    pub fn repay(env: Env, user: Address, amount: i128) -> Result<(), Error> {
        user.require_auth();
        let amount = up_to_debt(&env, &user, amount);
        let debt = burn_debt(&env, &user, amount)?;
        Repaid { user, amount, debt }.publish(&env);
        Ok(())
    }

    /// Pays debt with the user's own collateral, as if they sold those bonds
    /// to the vault and repaid with the PTSI: same fee, and the lowest official
    /// value of the last thirty days as the price. Only for
    /// debt that no PTSI exists to repay, so it never replaces `repay`. It is
    /// the way out of such a debt, so it does not depend on the oracles, on the
    /// age of the data or on a pause. A larger amount settles all of that debt
    /// that this position has.
    pub fn settle(env: Env, user: Address, amount: i128) -> Result<(), Error> {
        user.require_auth();
        require(amount > 0, Error::InvalidAmount)?;
        let mut position = storage::position(&env, &user);
        require(position.debt > 0, Error::RepayExceedsDebt)?;
        let contracts = storage::contracts(&env);
        let bond = BondClient::new(&env, &contracts.bond);
        require_bonds_can_move(&env, &bond, &user, &position)?;
        freeze::require_no_unbooked_loss(&env, &bond)?;

        let mut totals = storage::totals(&env);
        // Total debt less the PTSI supply.
        let unpayable = sub(totals.surplus, totals.sold)?;
        require(unpayable > 0, Error::PtsiExists)?;
        let amount = amount.min(position.debt).min(unpayable);
        let price = floor_price(&env, &contracts.price);
        let bonds = bonds_to_raise(amount, price, storage::config(&env).sell_fee_bps)?;
        require(bonds <= position.collateral, Error::InsufficientCollateral)?;

        position.collateral = sub(position.collateral, bonds)?;
        position.debt = sub(position.debt, amount)?;
        totals.collateral = sub(totals.collateral, bonds)?;
        totals.reserve = add(totals.reserve, bonds)?;
        totals.debt = sub(totals.debt, amount)?;
        totals.surplus = sub(totals.surplus, amount)?;
        storage::save(&env, &user, &position, &totals);
        clear_clock_if_healthy(&env, &user, &position);
        Settled {
            user,
            amount,
            bonds,
            collateral: position.collateral,
            debt: position.debt,
            price,
        }
        .publish(&env);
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
        freeze::require_no_unbooked_loss(&env, &bond)?;

        position.collateral = sub(position.collateral, amount)?;
        let mut stops_clock = true;
        if position.debt > 0 {
            let terms = issuance_terms(&env, &contracts.price)?;
            let limit = max_debt(position.collateral, terms.price, terms.ltv_bps)?;
            require(position.debt <= limit, Error::AboveLimit)?;
            stops_clock = within_close_line(&env, &position, &terms)?;
        }
        let mut totals = storage::totals(&env);
        totals.collateral = sub(totals.collateral, amount)?;
        storage::save(&env, &user, &position, &totals);
        if stops_clock {
            clear_clock(&env, &user);
        }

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

    /// Sells bonds from the user's wallet to the vault for new PTSI, at the
    /// mint price less the fee: the lower of the official value and the market.
    /// The user's position does not change.
    pub fn sell(env: Env, user: Address, bond_amount: i128) -> Result<(), Error> {
        user.require_auth();
        require(bond_amount > 0, Error::InvalidAmount)?;
        require(!storage::exit_only(&env), Error::ExitOnly)?;
        require(!storage::paused(&env), Error::Paused)?;
        let contracts = storage::contracts(&env);
        let bond = BondClient::new(&env, &contracts.bond);
        require_bonds_can_move(&env, &bond, &user, &storage::position(&env, &user))?;
        freeze::require_no_unbooked_loss(&env, &bond)?;

        // Fresh data, agreeing oracles and the lower price, like any issuance.
        let price = issuance_terms(&env, &contracts.price)?.price;
        let config = storage::config(&env);
        let paid = sale_proceeds(bond_amount, price, config.sell_fee_bps)?;
        require(paid > 0, Error::AmountTooSmall)?;
        let fee = sub(value_of(bond_amount, price)?, paid)?;
        let balance = bond.balance(&user);
        require(balance >= bond_amount, Error::InsufficientBalance)?;

        let mut totals = storage::totals(&env);
        totals.reserve = add(totals.reserve, bond_amount)?;
        totals.sold = add(totals.sold, paid)?;
        require_total_cap(&totals, &config)?;
        storage::save_totals(&env, &totals);

        bond.transfer(&user, &env.current_contract_address(), &bond_amount);
        PtsiClient::new(&env, &contracts.ptsi).mint(&user, &paid);
        Sold {
            user,
            amount: bond_amount,
            paid,
            fee,
            price,
        }
        .publish(&env);
        Ok(())
    }

    /// Exchanges PTSI for bonds of the reserve, at the higher of the market and
    /// the highest official value of the last thirty days. It needs oracles that
    /// agree with the official value, and does not depend on the age of that
    /// value or on a pause. `exit` needs no oracle.
    pub fn redeem(env: Env, caller: Address, ptsi_amount: i128) -> Result<(), Error> {
        caller.require_auth();
        let quote = quote_redemption(&env, &caller, ptsi_amount, redeem_price)?;
        redeem_from_reserve(&env, &caller, ptsi_amount, quote)
    }

    /// `redeem` for when the reserve is not enough. It uses up the reserve and
    /// takes the rest from the position of `target`, whose debt falls by the
    /// same value.
    pub fn redeem_from(
        env: Env,
        caller: Address,
        ptsi_amount: i128,
        target: Address,
    ) -> Result<(), Error> {
        caller.require_auth();
        let quote = quote_redemption(&env, &caller, ptsi_amount, redeem_price)?;
        redeem_from_position(&env, &caller, ptsi_amount, &target, quote)
    }

    /// `redeem`, or `redeem_from` with a target, without asking the oracles. It
    /// costs up to `max_deviation_bps` more, and no reporter, source or price
    /// admin can stop it: it is the way out when they fail or lie.
    pub fn exit(
        env: Env,
        caller: Address,
        ptsi_amount: i128,
        target: Option<Address>,
    ) -> Result<(), Error> {
        caller.require_auth();
        let mut quote = quote_redemption(&env, &caller, ptsi_amount, exit_price)?;
        // At the higher price a false official value would put every loan under
        // the line and leave nobody to redeem from. The target loses nothing by
        // it: its bonds still go at the price of the exit.
        quote.target_price = floor_price(&env, &storage::contracts(&env).price);
        match target {
            None => redeem_from_reserve(&env, &caller, ptsi_amount, quote),
            Some(target) => redeem_from_position(&env, &caller, ptsi_amount, &target, quote),
        }
    }

    /// Reports a position over the close line, and closes it if it was already
    /// reported at least `close_delay_secs` ago: the caller pays the whole
    /// debt and receives bonds of the same value plus the bonus. On a position
    /// at or under the line it only resets the clock. A report that nobody used
    /// for `REPORT_LIFE_SECS` after that delay no longer counts, and this call
    /// is a new one: the position may have recovered in between without anybody
    /// noticing. The line does not move
    /// with the age of the official value, so time alone puts nobody over it.
    pub fn close(env: Env, caller: Address, user: Address) -> Result<(), Error> {
        caller.require_auth();
        let mut position = storage::position(&env, &user);
        let contracts = storage::contracts(&env);
        let bond = BondClient::new(&env, &contracts.bond);
        require_bonds_can_move(&env, &bond, &user, &position)?;
        require(!is_frozen(&bond, &caller), Error::PositionFrozen)?;
        freeze::require_no_unbooked_loss(&env, &bond)?;
        let price = mint_price(&env, &contracts.price)?;
        let config = storage::config(&env);

        if position.debt <= max_debt(position.collateral, price, config.close_ltv_bps)? {
            clear_clock(&env, &user);
            return Ok(());
        }
        let now = env.ledger().timestamp();
        let last_moment = |since: u64| since + config.close_delay_secs + REPORT_LIFE_SECS;
        let reported = storage::over_limit_since(&env, &user);
        let Some(since) = reported.filter(|since| now <= last_moment(*since)) else {
            storage::start_clock(&env, &user, now);
            OverLimitStarted { user, since: now }.publish(&env);
            return Ok(());
        };
        let elapsed = now.saturating_sub(since);
        require(elapsed >= config.close_delay_secs, Error::NotClosable)?;

        let debt = position.debt;
        let ptsi = PtsiClient::new(&env, &contracts.ptsi);
        require(ptsi.balance(&caller) >= debt, Error::InsufficientBalance)?;
        let earned = bonds_with_bonus(debt, price, config.close_bonus_bps)?;
        let seized = earned.min(position.collateral);

        let mut totals = storage::totals(&env);
        position.debt = 0;
        position.collateral = sub(position.collateral, seized)?;
        totals.debt = sub(totals.debt, debt)?;
        totals.collateral = sub(totals.collateral, seized)?;
        storage::save(&env, &user, &position, &totals);
        clear_clock(&env, &user);

        ptsi.burn_from_vault(&caller, &debt);
        bond.transfer(&env.current_contract_address(), &caller, &seized);
        PositionClosed {
            user,
            caller,
            debt,
            seized,
            price,
        }
        .publish(&env);
        Ok(())
    }

    /// Books what the bond issuer did: freezes, and bonds taken from or
    /// returned to the vault. Anyone can call it. Missing bonds come out of
    /// the position of `user` if the issuer froze that user, and otherwise
    /// stay unbooked.
    pub fn sync_freeze(env: Env, user: Address) -> Result<(), Error> {
        freeze::sync(&env, &user)
    }

    // ---- Agent ----

    /// Lets `agent` call `agent_topup` and `agent_repay` for the user, within
    /// the limits. Replaces any earlier agent and starts counting from zero.
    pub fn set_agent(
        env: Env,
        user: Address,
        agent: Address,
        limits: AgentLimits,
    ) -> Result<(), Error> {
        user.require_auth();
        agent::set(&env, user, agent, limits)
    }

    /// Takes the permission back. Without an agent it does nothing.
    pub fn revoke_agent(env: Env, user: Address) {
        user.require_auth();
        agent::revoke(&env, user);
    }

    /// `deposit` for the user, signed by their agent. The bonds come from the
    /// user's wallet, out of the allowance the user gave the vault at the bond.
    pub fn agent_topup(env: Env, agent: Address, user: Address, amount: i128) -> Result<(), Error> {
        agent.require_auth();
        agent::use_topup(&env, &agent, &user, amount)?;
        let collateral = add_collateral(&env, &user, amount)?;
        let vault = env.current_contract_address();
        bond_client(&env).transfer_from(&vault, &user, &vault, &amount);
        AgentToppedUp {
            user,
            agent,
            amount,
            collateral,
        }
        .publish(&env);
        Ok(())
    }

    /// `repay` for the user, signed by their agent. Burns the user's PTSI
    /// against the user's own debt, and never anything else. The limits count
    /// what is paid, which is never more than what is owed.
    pub fn agent_repay(env: Env, agent: Address, user: Address, amount: i128) -> Result<(), Error> {
        agent.require_auth();
        let amount = up_to_debt(&env, &user, amount);
        agent::use_repayment(&env, &agent, &user, amount)?;
        let debt = burn_debt(&env, &user, amount)?;
        AgentRepaid {
            user,
            agent,
            amount,
            debt,
        }
        .publish(&env);
        Ok(())
    }

    // ---- Admin ----

    /// Stops `mint`, `pay` and `sell`, and nothing else.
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

    /// While on, value only leaves the vault: no `deposit`, `mint`, `pay` or
    /// `sell`. For the case where the issuer starts requiring authorization.
    pub fn set_exit_only(env: Env, on: bool) {
        storage::admin(&env).require_auth();
        storage::set_exit_only(&env, on);
        ExitOnlySet { on }.publish(&env);
    }

    /// Accepts the loss nobody has paid for: out of the reserve, and then as
    /// shortfall. It cannot be undone, so `sync_freeze` the frozen holder
    /// first. Without an unbooked loss it does nothing.
    pub fn write_off_loss(env: Env) -> Result<(), Error> {
        storage::admin(&env).require_auth();
        freeze::write_off(&env)
    }

    /// Reopens a position that lost collateral to a clawback, once the issuer
    /// has unfrozen the user. On any other position it does nothing.
    pub fn release_position(env: Env, user: Address) -> Result<(), Error> {
        storage::admin(&env).require_auth();
        freeze::release(&env, user)
    }

    /// Proposes another admin, in place of any other still waiting. Nothing
    /// changes until they accept, five days from now at the soonest.
    pub fn propose_admin(env: Env, admin: Address) {
        storage::admin(&env).require_auth();
        admin::propose(&env, admin);
    }

    /// The current admin takes the proposal back. Possible until it is accepted.
    pub fn cancel_admin(env: Env) -> Result<(), Error> {
        storage::admin(&env).require_auth();
        admin::cancel(&env)
    }

    /// The proposed admin takes over. The signature proves the address works.
    pub fn accept_admin(env: Env) -> Result<(), Error> {
        admin::accept(&env)
    }

    // ---- Views ----

    /// A user the bond issuer froze shows as `Frozen` right away.
    pub fn position(env: Env, user: Address) -> Position {
        let mut position = storage::position(&env, &user);
        let bond = BondClient::new(&env, &storage::contracts(&env).bond);
        if position.state == PositionState::Active && is_frozen(&bond, &user) {
            position.state = PositionState::Frozen;
        }
        position
    }

    /// The agent of the user, its limits and what it has used.
    pub fn agent_of(env: Env, user: Address) -> Option<AgentGrant> {
        storage::agent(&env, &user)
    }

    /// When the position was reported over the close line, if it was. `close`
    /// says whether that still counts.
    pub fn over_limit_since(env: Env, user: Address) -> Option<u64> {
        storage::over_limit_since(&env, &user)
    }

    /// Bonds the books expect against bonds the vault really holds. The two
    /// differ by the shortfall, and by any loss not booked yet.
    pub fn health(env: Env) -> Health {
        let totals = storage::totals(&env);
        let vault = env.current_contract_address();
        let bond = BondClient::new(&env, &storage::contracts(&env).bond);
        let bonds_expected = match add(totals.collateral, totals.reserve) {
            Ok(sum) => sum,
            Err(error) => panic_with_error!(&env, error),
        };
        Health {
            bonds_expected,
            bonds_held: bond.balance(&vault),
            shortfall: storage::shortfall(&env),
            frozen: is_frozen(&bond, &vault),
        }
    }

    pub fn totals(env: Env) -> Totals {
        storage::totals(&env)
    }

    pub fn admin(env: Env) -> Address {
        storage::admin(&env)
    }

    pub fn pending_admin(env: Env) -> Option<PendingAdmin> {
        storage::pending_admin(&env)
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

    pub fn exit_only(env: Env) -> bool {
        storage::exit_only(&env)
    }
}

fn bond_client(env: &Env) -> BondClient<'_> {
    BondClient::new(env, &storage::contracts(env).bond)
}

/// The checks and the books of a deposit. The caller has authorized it, and
/// moves exactly these bonds from the user's wallet to the vault right after.
/// Returns the new collateral.
fn add_collateral(env: &Env, user: &Address, amount: i128) -> Result<i128, Error> {
    require(amount > 0, Error::InvalidAmount)?;
    require(!storage::exit_only(env), Error::ExitOnly)?;
    let mut position = storage::position(env, user);
    let bond = bond_client(env);
    require_bonds_can_move(env, &bond, user, &position)?;
    require(bond.balance(user) >= amount, Error::InsufficientBalance)?;

    let mut totals = storage::totals(env);
    position.collateral = add(position.collateral, amount)?;
    totals.collateral = add(totals.collateral, amount)?;
    storage::save(env, user, &position, &totals);
    clear_clock_if_healthy(env, user, &position);
    Ok(position.collateral)
}

/// What a repayment of `amount` takes: the debt at most. Without debt it stays
/// as it is, and is refused.
fn up_to_debt(env: &Env, user: &Address, amount: i128) -> i128 {
    match storage::position(env, user).debt {
        0 => amount,
        debt => amount.min(debt),
    }
}

/// A whole repayment, burning included. The caller has authorized it. Returns
/// the new debt.
fn burn_debt(env: &Env, user: &Address, amount: i128) -> Result<i128, Error> {
    require(amount > 0, Error::InvalidAmount)?;
    let mut position = storage::position(env, user);
    require(amount <= position.debt, Error::RepayExceedsDebt)?;
    let ptsi = PtsiClient::new(env, &storage::contracts(env).ptsi);
    require(ptsi.balance(user) >= amount, Error::InsufficientBalance)?;

    let mut totals = storage::totals(env);
    position.debt = sub(position.debt, amount)?;
    totals.debt = sub(totals.debt, amount)?;
    storage::save(env, user, &position, &totals);
    clear_clock_if_healthy(env, user, &position);

    ptsi.burn_from_vault(user, &amount);
    Ok(position.debt)
}

/// Adds debt to `user` and creates the same PTSI in `to`. The caller has
/// already authorized `user`. Returns the new debt and the price used.
fn issue(env: &Env, user: &Address, to: &Address, amount: i128) -> Result<(i128, i128), Error> {
    require(amount > 0, Error::InvalidAmount)?;
    require(!storage::exit_only(env), Error::ExitOnly)?;
    require(!storage::paused(env), Error::Paused)?;
    let mut position = storage::position(env, user);
    let contracts = storage::contracts(env);
    let bond = BondClient::new(env, &contracts.bond);
    require_bonds_can_move(env, &bond, user, &position)?;
    freeze::require_no_unbooked_loss(env, &bond)?;

    let terms = issuance_terms(env, &contracts.price)?;
    let limit = max_debt(position.collateral, terms.price, terms.ltv_bps)?;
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
    require_total_cap(&totals, &config)?;
    storage::save(env, user, &position, &totals);
    if within_close_line(env, &position, &terms)? {
        clear_clock(env, user);
    }

    PtsiClient::new(env, &contracts.ptsi).mint(to, &amount);
    Ok((position.debt, terms.price))
}

/// What a redemption takes and gives, in bonds.
struct Redemption {
    price: i128,
    /// What the bonds of a target count for when its debt is measured.
    target_price: i128,
    /// Bonds that leave the reserve or a position.
    gross: i128,
    /// Bonds for the caller.
    out: i128,
    /// The difference, which stays in the reserve.
    fee: i128,
}

/// Every check of a redemption that does not depend on where the bonds come
/// from. The caller has already authorized.
fn quote_redemption(
    env: &Env,
    caller: &Address,
    amount: i128,
    price_of: fn(&Env, &Address) -> Result<i128, Error>,
) -> Result<Redemption, Error> {
    require(amount > 0, Error::InvalidAmount)?;
    let contracts = storage::contracts(env);
    let bond = BondClient::new(env, &contracts.bond);
    let vault = env.current_contract_address();
    require(!is_frozen(&bond, &vault), Error::VaultFrozen)?;
    require(!is_frozen(&bond, caller), Error::PositionFrozen)?;
    freeze::require_no_unbooked_loss(env, &bond)?;

    let price = price_of(env, &contracts.price)?;
    let gross = bonds_for(amount, price)?;
    let out = less_fee(gross, storage::config(env).redeem_fee_bps)?;
    require(out > 0, Error::AmountTooSmall)?;
    let ptsi = PtsiClient::new(env, &contracts.ptsi);
    require(ptsi.balance(caller) >= amount, Error::InsufficientBalance)?;
    let fee = sub(gross, out)?;
    Ok(Redemption {
        price,
        target_price: price,
        gross,
        out,
        fee,
    })
}

/// Takes a redemption out of the reserve, which must cover it all.
fn redeem_from_reserve(
    env: &Env,
    caller: &Address,
    ptsi_amount: i128,
    quote: Redemption,
) -> Result<(), Error> {
    let mut totals = storage::totals(env);
    require(totals.reserve >= quote.gross, Error::NotEnoughBacking)?;

    totals.reserve = add(sub(totals.reserve, quote.gross)?, quote.fee)?;
    cancel_sales(&mut totals, ptsi_amount)?;
    storage::save_totals(env, &totals);

    deliver_redemption(env, caller, ptsi_amount, quote.out);
    Redeemed {
        caller: caller.clone(),
        amount: ptsi_amount,
        bonds: quote.out,
        fee: quote.fee,
        price: quote.price,
    }
    .publish(env);
    Ok(())
}

/// Takes all of the reserve, and the rest from a position.
fn redeem_from_position(
    env: &Env,
    caller: &Address,
    ptsi_amount: i128,
    target: &Address,
    quote: Redemption,
) -> Result<(), Error> {
    let mut totals = storage::totals(env);
    require(totals.reserve < quote.gross, Error::ReserveSufficient)?;
    let mut position = storage::position(env, target);
    require_eligible(env, target, &position, quote.target_price)?;

    let taken = sub(quote.gross, totals.reserve)?;
    require(taken <= position.collateral, Error::NotEnoughBacking)?;
    let owed = bonds_for(position.debt, quote.price)?;
    require(taken <= owed, Error::NotEnoughBacking)?;
    let debt_lowered = value_of(taken, quote.price)?;

    position.collateral = sub(position.collateral, taken)?;
    position.debt = sub(position.debt, debt_lowered)?;
    totals.collateral = sub(totals.collateral, taken)?;
    totals.debt = sub(totals.debt, debt_lowered)?;
    // All of it was used, and the fee comes back.
    totals.reserve = quote.fee;
    // What did not cancel debt cancels PTSI issued by sales.
    cancel_sales(&mut totals, sub(ptsi_amount, debt_lowered)?)?;
    storage::save(env, target, &position, &totals);
    clear_clock_if_healthy(env, target, &position);

    deliver_redemption(env, caller, ptsi_amount, quote.out);
    RedeemedFrom {
        caller: caller.clone(),
        target: target.clone(),
        amount: ptsi_amount,
        bonds: quote.out,
        fee: quote.fee,
        price: quote.price,
        collateral_taken: taken,
        debt_lowered,
    }
    .publish(env);
    Ok(())
}

/// Books PTSI burned without cancelling debt: first against sales, and what
/// is left as surplus.
fn cancel_sales(totals: &mut Totals, amount: i128) -> Result<(), Error> {
    let from_sales = amount.min(totals.sold);
    totals.sold = sub(totals.sold, from_sales)?;
    totals.surplus = add(totals.surplus, sub(amount, from_sales)?)?;
    Ok(())
}

/// Whether a position just proved to be within the borrowing limit is also at
/// or under the close line. It always is with `contracts/price`, which never
/// lends above the lowest line. The vault does not rely on it. The lower of the two shares is used, so this cannot
/// overflow where the borrowing limit did not.
fn within_close_line(env: &Env, position: &Position, terms: &Terms) -> Result<bool, Error> {
    let ltv_bps = storage::config(env).close_ltv_bps.min(terms.ltv_bps);
    Ok(position.debt <= max_debt(position.collateral, terms.price, ltv_bps)?)
}

/// Forgets that the position was over the close line, if somebody reported it.
fn clear_clock(env: &Env, user: &Address) {
    if storage::over_limit_since(env, user).is_some() {
        storage::clear_clock(env, user);
        OverLimitCleared { user: user.clone() }.publish(env);
    }
}

/// `clear_clock` for the calls that need no trustworthy price: when the position
/// owes nothing, or is at or under the close line at the least that `close` could
/// count its bonds for now. Without a clock it asks nothing, and it never fails.
fn clear_clock_if_healthy(env: &Env, user: &Address, position: &Position) {
    if storage::over_limit_since(env, user).is_none() {
        return;
    }
    let line_bps = storage::config(env).close_ltv_bps;
    let healthy = position.debt == 0
        || least_mint_price(env, &storage::contracts(env).price).is_some_and(|price| {
            max_debt(position.collateral, price, line_bps).is_ok_and(|line| position.debt <= line)
        });
    if healthy {
        clear_clock(env, user);
    }
}

/// The token side of a redemption, once the books are written.
fn deliver_redemption(env: &Env, caller: &Address, ptsi_amount: i128, bonds: i128) {
    let contracts = storage::contracts(env);
    PtsiClient::new(env, &contracts.ptsi).burn_from_vault(caller, &ptsi_amount);
    let vault = env.current_contract_address();
    BondClient::new(env, &contracts.bond).transfer(&vault, caller, &bonds);
}

/// Bonds can only be redeemed from a position that is not halted and whose
/// debt is above the configured share of its collateral's value.
fn require_eligible(
    env: &Env,
    target: &Address,
    position: &Position,
    price: i128,
) -> Result<(), Error> {
    let bond = BondClient::new(env, &storage::contracts(env).bond);
    let has_both = position.debt > 0 && position.collateral > 0;
    let min_ltv_bps = storage::config(env).redeem_from_min_ltv_bps;
    let eligible = has_both
        && !is_halted(&bond, target, position)
        && debt_above(position.debt, position.collateral, price, min_ltv_bps)?;
    require(eligible, Error::TargetNotEligible)
}

/// Neither the vault nor the position is halted by the bond issuer.
fn require_bonds_can_move(
    env: &Env,
    bond: &BondClient,
    user: &Address,
    position: &Position,
) -> Result<(), Error> {
    let vault = env.current_contract_address();
    require(!is_frozen(bond, &vault), Error::VaultFrozen)?;
    require(!is_halted(bond, user, position), Error::PositionFrozen)
}

/// Marked as frozen by the vault, or frozen by the bond issuer.
fn is_halted(bond: &BondClient, user: &Address, position: &Position) -> bool {
    position.state == PositionState::Frozen || is_frozen(bond, user)
}

/// The cap covers all PTSI issued: against debt and by sales.
fn require_total_cap(totals: &Totals, config: &Config) -> Result<(), Error> {
    let issued = add(totals.debt, totals.sold)?;
    require(
        within_cap(issued, config.total_cap),
        Error::TotalCapExceeded,
    )
}

/// Inside its bounds, and a position at the line can pay whoever closes it,
/// bonus included, out of its own bonds. That also keeps the line under 100%.
fn close_line_valid(config: &Config) -> bool {
    let paid_bps = BPS + i128::from(config.close_bonus_bps);
    config.close_ltv_bps >= MIN_CLOSE_LTV_BPS
        && config.close_bonus_bps <= MAX_CLOSE_BONUS_BPS
        && (MIN_CLOSE_DELAY_SECS..=MAX_CLOSE_DELAY_SECS).contains(&config.close_delay_secs)
        && i128::from(config.close_ltv_bps) * paid_bps <= BPS * BPS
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
