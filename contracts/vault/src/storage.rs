//! Every read and write of the vault's storage.
//!
//! Positions are persistent entries, one per user. Everything else lives in
//! the instance and is set by the constructor, so those reads cannot fail.

use soroban_sdk::{contracttype, Address, Env};

use crate::types::{AgentGrant, Config, Contracts, PendingAdmin, Position, PositionState, Totals};

/// Ledgers in a day, at about 5 seconds each.
const LEDGERS_PER_DAY: u32 = 17_280;
/// What an operation touches stays available for about 30 more days. Longer
/// would make the first write of every entry pay for it in advance.
pub const TTL_LEDGERS: u32 = 30 * LEDGERS_PER_DAY;
/// Nothing is extended while more than about 7 days remain.
pub const TTL_THRESHOLD_LEDGERS: u32 = 7 * LEDGERS_PER_DAY;

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    /// Absent while no other admin is proposed.
    PendingAdmin,
    Contracts,
    Config,
    Paused,
    /// The admin only lets value out.
    ExitOnly,
    /// Whether the last `sync_freeze` found the vault frozen by the issuer.
    VaultSeenFrozen,
    Totals,
    /// Losses the admin wrote off that nothing has paid for.
    Shortfall,
    Position(Address),
    /// When somebody first reported the position over the close line.
    OverLimitSince(Address),
    /// Present once the position lost collateral to a clawback, until the admin
    /// releases it.
    ClawedBack(Address),
    /// What the user lets their agent do.
    Agent(Address),
}

pub fn initialize(env: &Env, admin: &Address, contracts: &Contracts, config: &Config) {
    let store = env.storage().instance();
    store.set(&DataKey::Admin, admin);
    store.set(&DataKey::Contracts, contracts);
    store.set(&DataKey::Config, config);
    store.set(&DataKey::Paused, &false);
    store.set(&DataKey::ExitOnly, &false);
    store.set(&DataKey::VaultSeenFrozen, &false);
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

pub fn pending_admin(env: &Env) -> Option<PendingAdmin> {
    env.storage().instance().get(&DataKey::PendingAdmin)
}

pub fn set_pending_admin(env: &Env, pending: &PendingAdmin) {
    env.storage()
        .instance()
        .set(&DataKey::PendingAdmin, pending);
    extend_instance(env);
}

pub fn clear_pending_admin(env: &Env) {
    env.storage().instance().remove(&DataKey::PendingAdmin);
    extend_instance(env);
}

/// The proposed admin takes the place of the old one.
pub fn replace_admin(env: &Env, admin: &Address) {
    env.storage().instance().set(&DataKey::Admin, admin);
    clear_pending_admin(env);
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

pub fn exit_only(env: &Env) -> bool {
    env.storage().instance().get(&DataKey::ExitOnly).unwrap()
}

pub fn set_exit_only(env: &Env, on: bool) {
    env.storage().instance().set(&DataKey::ExitOnly, &on);
    extend_instance(env);
}

pub fn vault_seen_frozen(env: &Env) -> bool {
    let store = env.storage().instance();
    store.get(&DataKey::VaultSeenFrozen).unwrap()
}

pub fn set_vault_seen_frozen(env: &Env, frozen: bool) {
    let store = env.storage().instance();
    store.set(&DataKey::VaultSeenFrozen, &frozen);
    extend_instance(env);
}

pub fn totals(env: &Env) -> Totals {
    env.storage().instance().get(&DataKey::Totals).unwrap()
}

pub fn shortfall(env: &Env) -> i128 {
    env.storage().instance().get(&DataKey::Shortfall).unwrap()
}

pub fn set_shortfall(env: &Env, shortfall: i128) {
    let store = env.storage().instance();
    store.set(&DataKey::Shortfall, &shortfall);
    extend_instance(env);
}

pub fn clawed_back(env: &Env, user: &Address) -> bool {
    let key = DataKey::ClawedBack(user.clone());
    env.storage().persistent().has(&key)
}

pub fn mark_clawed_back(env: &Env, user: &Address) {
    let key = DataKey::ClawedBack(user.clone());
    let (threshold, extend_to) = ttl(env);
    let store = env.storage().persistent();
    store.set(&key, &true);
    store.extend_ttl(&key, threshold, extend_to);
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

pub fn clear_clawed_back(env: &Env, user: &Address) {
    let key = DataKey::ClawedBack(user.clone());
    env.storage().persistent().remove(&key);
}

pub fn agent(env: &Env, user: &Address) -> Option<AgentGrant> {
    let key = DataKey::Agent(user.clone());
    env.storage().persistent().get(&key)
}

pub fn set_agent(env: &Env, user: &Address, grant: &AgentGrant) {
    let key = DataKey::Agent(user.clone());
    let (threshold, extend_to) = ttl(env);
    let store = env.storage().persistent();
    store.set(&key, grant);
    store.extend_ttl(&key, threshold, extend_to);
    extend_instance(env);
}

pub fn remove_agent(env: &Env, user: &Address) {
    let key = DataKey::Agent(user.clone());
    env.storage().persistent().remove(&key);
}

fn extend_instance(env: &Env) {
    let (threshold, extend_to) = ttl(env);
    env.storage().instance().extend_ttl(threshold, extend_to);
}

/// Threshold and target of every extension, never above the network's maximum.
fn ttl(env: &Env) -> (u32, u32) {
    let max = env.storage().max_ttl();
    (TTL_THRESHOLD_LEDGERS.min(max), TTL_LEDGERS.min(max))
}
