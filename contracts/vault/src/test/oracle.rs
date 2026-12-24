//! A SEP-40 oracle whose answer the test decides.

use soroban_sdk::{contract, contractimpl, contracttype, symbol_short, Env, Symbol};

use super::price_wasm::Asset;

const PRICE: Symbol = symbol_short!("price");
const STALLED: Symbol = symbol_short!("stalled");

#[contracttype]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contract]
pub struct TestOracle;

#[contractimpl]
impl TestOracle {
    pub fn __constructor(env: Env, price: i128) {
        Self::set_price(env, price);
    }

    /// Publishes `price` continuously from now on.
    pub fn set_price(env: Env, price: i128) {
        env.storage().instance().set(&PRICE, &price);
        env.storage().instance().remove(&STALLED);
    }

    /// Keeps the current price but stops updating its time.
    pub fn stall(env: Env) {
        let now = env.ledger().timestamp();
        env.storage().instance().set(&STALLED, &now);
    }

    pub fn decimals(_env: Env) -> u32 {
        7
    }

    pub fn lastprice(env: Env, _asset: Asset) -> Option<PriceData> {
        let store = env.storage().instance();
        Some(PriceData {
            price: store.get(&PRICE)?,
            timestamp: store.get(&STALLED).unwrap_or(env.ledger().timestamp()),
        })
    }
}
