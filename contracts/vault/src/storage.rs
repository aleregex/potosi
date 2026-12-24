//! Every read and write of the vault's storage.
//!
//! Positions are persistent entries, one per user. Everything else lives in
//! the instance and is set by the constructor, so those reads cannot fail.

use soroban_sdk::{contracttype, Address, Env};

use crate::types::{Config, Contracts, Position, PositionState, Totals};

/// About 30 days of ledgers, at 5 seconds each.
const TTL_MARGIN_LEDGERS: u32 = 518_400;

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    Contracts,
    Config,
    Paused,
    Totals,
    /// Bonds known to be missing.
    Shortfall,
    Position(Address),
    /// When somebody first reported the position above its limit.
    OverLimitSince(Address),
}

pub fn initialize(env: &Env, admin: &Address, contracts: &Contracts, config: &Config) {
    let store = env.storage().instance();
    store.set(&DataKey::Admin, admin);
    store.set(&DataKey::Contracts, contracts);
    store.set(&DataKey::Config, config);
    store.set(&DataKey::Paused, &false);
    let empty = Totals {
        collateral: 0,
        debt: 0,
        reserve: 0,
        sold: 0,
        surplus: 0,
    };
    store.set(&DataKey::Totals, &empty);
    store.set(&DataKey::Shortfall, &0i128);
}

pub fn admin(env: &Env) -> Address {
    env.storage().instance().get(&DataKey::Admin).unwrap()
}

pub fn contracts(env: &Env) -> Contracts {
    env.storage().instance().get(&DataKey::Contracts).unwrap()
}

pub fn config(env: &Env) -> Config {
    env.storage().instance().get(&DataKey::Config).unwrap()
}

pub fn paused(env: &Env) -> bool {
    env.storage().instance().get(&DataKey::Paused).unwrap()
}

pub fn set_paused(env: &Env, paused: bool) {
    env.storage().instance().set(&DataKey::Paused, &paused);
    extend_instance(env);
}

pub fn totals(env: &Env) -> Totals {
    env.storage().instance().get(&DataKey::Totals).unwrap()
}

/// Always zero until freezes and clawbacks are booked.
pub fn shortfall(env: &Env) -> i128 {
    env.storage().instance().get(&DataKey::Shortfall).unwrap()
}

/// The stored position, or an empty active one.
pub fn position(env: &Env, user: &Address) -> Position {
    let key = DataKey::Position(user.clone());
    env.storage().persistent().get(&key).unwrap_or(Position {
        collateral: 0,
        debt: 0,
        state: PositionState::Active,
    })
}

/// Writes a position together with the totals it is part of, so the two are
/// never updated separately.
pub fn save(env: &Env, user: &Address, position: &Position, totals: &Totals) {
    let key = DataKey::Position(user.clone());
    let (threshold, extend_to) = ttl(env);
    let store = env.storage().persistent();
    store.set(&key, position);
    store.extend_ttl(&key, threshold, extend_to);
    save_totals(env, totals);
}

/// For operations that change no position.
pub fn save_totals(env: &Env, totals: &Totals) {
    env.storage().instance().set(&DataKey::Totals, totals);
    extend_instance(env);
}

pub fn over_limit_since(env: &Env, user: &Address) -> Option<u64> {
    let key = DataKey::OverLimitSince(user.clone());
    env.storage().persistent().get(&key)
}

pub fn start_clock(env: &Env, user: &Address, now: u64) {
    let key = DataKey::OverLimitSince(user.clone());
    let (threshold, extend_to) = ttl(env);
    let store = env.storage().persistent();
    store.set(&key, &now);
    store.extend_ttl(&key, threshold, extend_to);
    extend_instance(env);
}

pub fn clear_clock(env: &Env, user: &Address) {
    let key = DataKey::OverLimitSince(user.clone());
    env.storage().persistent().remove(&key);
}

fn extend_instance(env: &Env) {
    let (threshold, extend_to) = ttl(env);
    env.storage().instance().extend_ttl(threshold, extend_to);
}

/// Extend to the network's maximum, at most once every 30 days or so.
fn ttl(env: &Env) -> (u32, u32) {
    let max = env.storage().max_ttl();
    (max.saturating_sub(TTL_MARGIN_LEDGERS), max)
}
