//! Conservative price for a tokenized Treasury bond.
//!
//! Between official values the price accrues at a rate below the real yield.
//! It is checked against the median of several SEP-40 oracles, and the mint
//! limit falls as the official value ages. See `docs/price.md`.
#![no_std]

mod oracle;
mod pricing;
mod types;

#[cfg(test)]
mod test;

use soroban_sdk::{contract, contractimpl, panic_with_error, Address, Env, Vec};

pub use types::{
    Asset, DataKey, Error, NavPoint, NavReported, OraclesChanged, Params, ParamsChanged,
    ReporterChanged,
};

/// Ledgers in a day, at about 5 seconds each.
const LEDGERS_PER_DAY: u32 = 17_280;
/// A write keeps the contract available for about 30 more days.
const TTL_LEDGERS: u32 = 30 * LEDGERS_PER_DAY;
/// Nothing is extended while more than about 7 days remain.
const TTL_THRESHOLD_LEDGERS: u32 = 7 * LEDGERS_PER_DAY;

#[contract]
pub struct PriceContract;

#[contractimpl]
impl PriceContract {
    /// `nav` and `timestamp` are the first official data point, so the
    /// contract never exists without one.
    #[allow(clippy::too_many_arguments)]
    pub fn __constructor(
        env: Env,
        admin: Address,
        reporter: Address,
        params: Params,
        oracles: Vec<Address>,
        asset: Asset,
        nav: i128,
        timestamp: u64,
    ) {
        let point = NavPoint { nav, timestamp };
        require(&env, pricing::params_valid(&params), Error::InvalidParams);
        require(&env, oracle::list_valid(&oracles), Error::InvalidOracles);
        let now = env.ledger().timestamp();
        require(&env, pricing::nav_valid(&point, now), Error::InvalidReport);

        let storage = env.storage().instance();
        storage.set(&DataKey::Admin, &admin);
        storage.set(&DataKey::Reporter, &reporter);
        storage.set(&DataKey::Params, &params);
        storage.set(&DataKey::Oracles, &oracles);
        storage.set(&DataKey::Asset, &asset);
        storage.set(&DataKey::Nav, &point);
    }

    // ---- Reporter ----

    /// Records an official value and the time it refers to.
    pub fn report_nav(env: Env, nav: i128, timestamp: u64) {
        Self::reporter(env.clone()).require_auth();
        let point = NavPoint { nav, timestamp };
        let last = Self::last_report(env.clone());
        let max_jump_bps = Self::params(env.clone()).max_nav_jump_bps;
        let valid = pricing::nav_valid(&point, env.ledger().timestamp())
            && pricing::nav_follows(&point, &last, max_jump_bps);
        require(&env, valid, Error::InvalidReport);

        env.storage().instance().set(&DataKey::Nav, &point);
        extend_ttl(&env);
        NavReported { nav, timestamp }.publish(&env);
    }

    // ---- Prices ----

    /// Last official value plus conservative accrual.
    pub fn nav_accrued(env: Env) -> i128 {
        let nav = Self::last_report(env.clone()).nav;
        let elapsed = Self::staleness_secs(env.clone());
        pricing::nav_accrued(nav, elapsed, &Self::params(env))
    }

    /// Median of the valid oracle readings.
    pub fn oracle_median(env: Env) -> i128 {
        let accrued = Self::nav_accrued(env.clone());
        median_near(&env, accrued)
    }

    /// The lower of `nav_accrued` and `oracle_median`.
    pub fn mint_price(env: Env) -> i128 {
        let accrued = Self::nav_accrued(env.clone());
        let median = median_near(&env, accrued);
        let max_deviation_bps = Self::params(env.clone()).max_deviation_bps;
        match pricing::mint_price(accrued, median, max_deviation_bps) {
            Some(price) => price,
            None => panic_with_error!(&env, Error::PriceDeviation),
        }
    }

    /// Age of the last official value.
    pub fn staleness_secs(env: Env) -> u64 {
        // Never negative: a report is not accepted from the future.
        env.ledger().timestamp() - Self::last_report(env).timestamp
    }

    /// Mint limit for the current age of the official value. Zero means paused.
    pub fn max_ltv_bps(env: Env) -> u32 {
        let staleness = Self::staleness_secs(env.clone());
        pricing::max_ltv_bps(staleness, &Self::params(env))
    }

    // ---- Admin ----

    pub fn set_params(env: Env, params: Params) {
        Self::admin(env.clone()).require_auth();
        require(&env, pricing::params_valid(&params), Error::InvalidParams);
        env.storage().instance().set(&DataKey::Params, &params);
        extend_ttl(&env);
        ParamsChanged { params }.publish(&env);
    }

    pub fn set_reporter(env: Env, reporter: Address) {
        Self::admin(env.clone()).require_auth();
        env.storage().instance().set(&DataKey::Reporter, &reporter);
        extend_ttl(&env);
        ReporterChanged { reporter }.publish(&env);
    }

    /// Replaces the oracle list and the asset they are asked about.
    pub fn set_oracles(env: Env, oracles: Vec<Address>, asset: Asset) {
        Self::admin(env.clone()).require_auth();
        require(&env, oracle::list_valid(&oracles), Error::InvalidOracles);
        env.storage().instance().set(&DataKey::Oracles, &oracles);
        env.storage().instance().set(&DataKey::Asset, &asset);
        extend_ttl(&env);
        OraclesChanged { oracles, asset }.publish(&env);
    }

    // ---- Views. The constructor sets every key, so the reads cannot fail. ----

    pub fn admin(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Admin).unwrap()
    }

    pub fn reporter(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Reporter).unwrap()
    }

    pub fn params(env: Env) -> Params {
        env.storage().instance().get(&DataKey::Params).unwrap()
    }

    pub fn oracles(env: Env) -> Vec<Address> {
        env.storage().instance().get(&DataKey::Oracles).unwrap()
    }

    pub fn asset(env: Env) -> Asset {
        env.storage().instance().get(&DataKey::Asset).unwrap()
    }

    pub fn last_report(env: Env) -> NavPoint {
        env.storage().instance().get(&DataKey::Nav).unwrap()
    }
}

fn require(env: &Env, condition: bool, error: Error) {
    if !condition {
        panic_with_error!(env, error);
    }
}

fn median_near(env: &Env, accrued: i128) -> i128 {
    let oracles = PriceContract::oracles(env.clone());
    let asset = PriceContract::asset(env.clone());
    let params = PriceContract::params(env.clone());
    match oracle::median(env, &oracles, &asset, accrued, &params) {
        Some(price) => price,
        None => panic_with_error!(env, Error::NotEnoughOracles),
    }
}

/// Every write renews the contract's lifetime. Reports arrive every business
/// day, so the instance does not expire while the reporter is alive.
fn extend_ttl(env: &Env) {
    let max = env.storage().max_ttl();
    let (threshold, extend_to) = (TTL_THRESHOLD_LEDGERS.min(max), TTL_LEDGERS.min(max));
    env.storage().instance().extend_ttl(threshold, extend_to);
}
