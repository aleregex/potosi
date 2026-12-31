//! Reads prices from SEP-40 oracles without trusting any of them.

use soroban_sdk::{
    contractclient, symbol_short, Address, Env, Executable, Map, Symbol, TryFromVal, Val, Vec,
};

use crate::pricing::{is_price, nearer, normalize, reading_usable, MAX_ORACLES};
use crate::types::{Asset, Rules};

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

/// From `min_oracles` to `MAX_ORACLES`, no duplicates, and every one a deployed
/// Wasm contract. `min_oracles` is more than half of them: readings are dropped
/// by their distance from the reporter's value, and otherwise a few that follow
/// a false one could be all that is left. So with a `min_oracles` of 1 the list
/// is that one source. Calling an address that is not a contract cannot be caught
/// with `try_`.
pub fn list_valid(oracles: &Vec<Address>, min_oracles: u32) -> bool {
    (min_oracles..=MAX_ORACLES).contains(&oracles.len())
        && 2 * min_oracles > oracles.len()
        && oracles.iter().enumerate().all(|(i, oracle)| {
            oracles.first_index_of(&oracle) == Some(i as u32)
                && matches!(oracle.executable(), Some(Executable::Wasm(_)))
        })
}

/// The middle of the usable readings. With an odd count both are the same one,
/// the median. With an even count they are the two in the middle.
pub struct Middle {
    pub lower: i128,
    pub upper: i128,
    /// The last reading written, usable or not. Of several written at the same
    /// moment, the one nearest to the official value.
    pub newest: i128,
}

/// None when fewer than `min_oracles` readings are usable.
pub fn middle(env: &Env, rules: &Rules, anchor: i128) -> Option<Middle> {
    let now = env.ledger().timestamp();
    let mut sorted: Vec<i128> = Vec::new(env);
    let mut newest: Option<(i128, u64)> = None;
    for oracle in rules.oracles.iter() {
        if let Some((price, timestamp)) = read(env, &oracle, &rules.asset) {
            if is_price(price, timestamp, now)
                && newest.is_none_or(|(other, at)| {
                    timestamp > at || timestamp == at && nearer(price, other, anchor)
                })
            {
                newest = Some((price, timestamp));
            }
            if reading_usable(price, timestamp, now, anchor, &rules.params) {
                insert_sorted(&mut sorted, price);
            }
        }
    }
    if sorted.len() < rules.params.min_oracles {
        return None;
    }
    Some(Middle {
        lower: sorted.get((sorted.len() - 1) / 2)?,
        upper: sorted.get(sorted.len() / 2)?,
        newest: newest?.0,
    })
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
