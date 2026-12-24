//! Reads prices from SEP-40 oracles without trusting any of them.

use soroban_sdk::{
    contractclient, symbol_short, Address, Env, Executable, Map, Symbol, TryFromVal, Val, Vec,
};

use crate::pricing::{normalize, reading_usable, MAX_ORACLES};
use crate::types::{Asset, Params};

/// The two SEP-40 functions this contract calls.
///
/// SEP-40 declares `lastprice` as returning `Option<PriceData>`. It is read as
/// a raw value here because decoding a malformed map straight into a struct
/// traps in Wasm, which would let one bad oracle block the whole contract.
#[contractclient(name = "OracleClient")]
#[allow(dead_code)]
trait Sep40Oracle {
    fn decimals(env: Env) -> u32;
    fn lastprice(env: Env, asset: Asset) -> Val;
}

/// At most `MAX_ORACLES`, no duplicates, and every one a deployed Wasm contract.
/// Calling an address that is not a contract cannot be caught with `try_`.
pub fn list_valid(oracles: &Vec<Address>) -> bool {
    oracles.len() <= MAX_ORACLES
        && oracles.iter().enumerate().all(|(i, oracle)| {
            oracles.first_index_of(&oracle) == Some(i as u32)
                && matches!(oracle.executable(), Some(Executable::Wasm(_)))
        })
}

/// Median of the usable readings, the lower middle one when the count is even.
/// None when fewer than `min_oracles` are usable.
pub fn median(
    env: &Env,
    oracles: &Vec<Address>,
    asset: &Asset,
    anchor: i128,
    params: &Params,
) -> Option<i128> {
    let now = env.ledger().timestamp();
    let mut sorted: Vec<i128> = Vec::new(env);
    for oracle in oracles.iter() {
        if let Some((price, timestamp)) = read(env, &oracle, asset) {
            if reading_usable(price, timestamp, now, anchor, params) {
                insert_sorted(&mut sorted, price);
            }
        }
    }
    if sorted.len() < params.min_oracles {
        return None;
    }
    sorted.get((sorted.len() - 1) / 2)
}

/// Price with 7 decimals and its time. None if anything at all went wrong.
fn read(env: &Env, oracle: &Address, asset: &Asset) -> Option<(i128, u64)> {
    let client = OracleClient::new(env, oracle);
    let decimals = client.try_decimals().ok()?.ok()?;
    let reply = client.try_lastprice(asset).ok()?.ok()?;
    let fields = Map::<Symbol, Val>::try_from_val(env, &reply).ok()?;
    let price = i128::try_from_val(env, &fields.get(symbol_short!("price"))?).ok()?;
    let timestamp = u64::try_from_val(env, &fields.get(symbol_short!("timestamp"))?).ok()?;
    Some((normalize(price, decimals)?, timestamp))
}

fn insert_sorted(sorted: &mut Vec<i128>, value: i128) {
    let position = sorted.iter().take_while(|other| *other < value).count();
    sorted.insert(position as u32, value);
}
