//! Stand-in price oracle for testnet. It is NOT a real oracle: one admin key
//! writes one price, and that price is returned for every asset asked about.
//!
//! It implements only the two SEP-40 functions the price contract calls,
//! `decimals` and `lastprice`.
#![no_std]

#[cfg(test)]
mod test;

use soroban_sdk::{contract, contractimpl, contracttype, Address, Env, Symbol};

/// Asset identifier defined by SEP-40.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

/// Price data defined by SEP-40.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    Decimals,
    Last,
}

/// About 30 days of ledgers, at 5 seconds each.
const TTL_MARGIN_LEDGERS: u32 = 518_400;

#[contract]
pub struct TestOracle;

#[contractimpl]
impl TestOracle {
    pub fn __constructor(env: Env, admin: Address, decimals: u32) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Decimals, &decimals);
    }

    /// Replaces the price. `price` has `decimals()` decimals. Admin only.
    pub fn set_price(env: Env, price: i128, timestamp: u64) {
        let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
        admin.require_auth();
        let data = PriceData { price, timestamp };
        env.storage().instance().set(&DataKey::Last, &data);
        let max = env.storage().max_ttl();
        let threshold = max.saturating_sub(TTL_MARGIN_LEDGERS);
        env.storage().instance().extend_ttl(threshold, max);
    }

    pub fn decimals(env: Env) -> u32 {
        env.storage().instance().get(&DataKey::Decimals).unwrap()
    }

    /// The last price set, whatever the asset. None before the first one.
    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        let _ = asset;
        env.storage().instance().get(&DataKey::Last)
    }
}
