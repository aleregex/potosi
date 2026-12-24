//! The other contracts, reduced to the functions the vault calls.

use soroban_sdk::{contractclient, Address, Env};

use crate::types::Error;

/// The tokenized bond: SEP-41 plus the issuer's freeze flag.
#[contractclient(name = "BondClient")]
#[allow(dead_code)]
trait Bond {
    fn decimals(env: Env) -> u32;
    fn balance(env: Env, account: Address) -> i128;
    fn transfer(env: Env, from: Address, to: Address, amount: i128);
    fn transfer_from(env: Env, spender: Address, from: Address, to: Address, amount: i128);
    fn is_frozen(env: Env, addr: Address) -> bool;
}

/// `contracts/ptsi`. The vault is the only one that can mint and burn it.
#[contractclient(name = "PtsiClient")]
#[allow(dead_code)]
trait Ptsi {
    fn decimals(env: Env) -> u32;
    fn balance(env: Env, account: Address) -> i128;
    fn mint(env: Env, to: Address, amount: i128);
    fn burn_from_vault(env: Env, from: Address, amount: i128);
}

/// `contracts/price`.
#[contractclient(name = "PriceClient")]
#[allow(dead_code)]
trait Price {
    fn mint_price(env: Env) -> i128;
    fn nav_accrued(env: Env) -> i128;
    fn max_ltv_bps(env: Env) -> u32;
}

/// Price of sales and redemptions: the official value plus accrual. It needs
/// no oracle and answers however old the data is.
pub fn accrual_price(env: &Env, price: &Address) -> i128 {
    PriceClient::new(env, price).nav_accrued()
}

/// Price and limit that any new debt has to respect right now.
pub struct Terms {
    /// Dollars per bond, 7 decimals.
    pub price: i128,
    pub ltv_bps: u32,
}

/// Fails when debt cannot be issued: stale data or no trustworthy price.
pub fn issuance_terms(env: &Env, price: &Address) -> Result<Terms, Error> {
    let client = PriceClient::new(env, price);
    // `mint_price` does not fail on old data. A limit of zero is the signal.
    let ltv_bps = client.max_ltv_bps();
    if ltv_bps == 0 {
        return Err(Error::StalePrice);
    }
    let price = mint_price(env, price)?;
    Ok(Terms { price, ltv_bps })
}

/// Price of the bonds behind a debt, however old the official value is. Fails
/// when the oracles are too few or disagree with it.
pub fn mint_price(env: &Env, price: &Address) -> Result<i128, Error> {
    match PriceClient::new(env, price).try_mint_price() {
        Ok(Ok(price)) => Ok(price),
        Err(Ok(error)) if error == Error::PriceDeviation.into() => Err(Error::PriceDeviation),
        _ => Err(Error::NotEnoughOracles),
    }
}
