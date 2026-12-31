//! The other contracts, reduced to the functions the vault calls.

use soroban_sdk::{contractclient, Address, Env, Error as HostError, InvokeError};

use crate::math::BPS;
use crate::types::Error;

/// The tokenized bond, with the names a Stellar Asset Contract uses: SEP-41
/// plus `authorized`, which the issuer turns off to freeze a holder.
#[contractclient(name = "BondClient")]
#[allow(dead_code)]
trait Bond {
    fn decimals(env: Env) -> u32;
    fn balance(env: Env, account: Address) -> i128;
    fn transfer(env: Env, from: Address, to: Address, amount: i128);
    fn transfer_from(env: Env, spender: Address, from: Address, to: Address, amount: i128);
    fn authorized(env: Env, id: Address) -> bool;
}

/// What a Stellar Asset Contract answers about an account (`G...`) that has no
/// trustline for the asset.
const TRUSTLINE_MISSING: u32 = 13;

/// Whether the bond issuer has stopped `holder` from using its bonds.
///
/// An account without a trustline is not frozen: it holds no bonds in its
/// wallet, and the network lets it open a new trustline, authorized unless the
/// issuer requires approval. It must not fail either, or a borrower could
/// remove the trustline and never be closed. Any other failure of the bond
/// ends the call, because guessing could free a frozen holder or charge one
/// that is not.
pub fn is_frozen(bond: &BondClient, holder: &Address) -> bool {
    match bond.try_authorized(holder) {
        Ok(Ok(authorized)) => !authorized,
        Err(Ok(error)) if error == HostError::from_contract_error(TRUSTLINE_MISSING) => false,
        _ => !bond.authorized(holder),
    }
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
    fn nav_accrued(env: Env) -> i128;
    fn mint_price(env: Env) -> i128;
    fn redeem_price(env: Env) -> i128;
    fn exit_price(env: Env) -> i128;
    fn floor_price(env: Env) -> i128;
    fn max_ltv_bps(env: Env) -> u32;
}

/// Price of a debt settled with the user's own collateral: the lowest official
/// value of the last thirty days. It needs no oracle and answers however old the
/// data is.
pub fn floor_price(env: &Env, price: &Address) -> i128 {
    PriceClient::new(env, price).floor_price()
}

/// `mint_price` is within this much of the official value or fails: the widest
/// band that the price contract accepts, whatever its rules are later.
const MAX_BAND_BPS: i128 = 100;

/// A price that `mint_price` cannot be below at this moment, if it answers at
/// all. It asks no oracle. None when there is no such answer, never an error,
/// because `repay` must not depend on it.
pub fn least_mint_price(env: &Env, price: &Address) -> Option<i128> {
    let accrued = PriceClient::new(env, price).try_nav_accrued().ok()?.ok()?;
    Some(accrued.checked_mul(BPS - MAX_BAND_BPS)? / BPS)
}

/// Whether `price` answers the two questions that need no oracle. An older
/// price contract does not, and redemptions would never work with it.
pub fn answers(env: &Env, price: &Address) -> bool {
    let client = PriceClient::new(env, price);
    matches!(client.try_floor_price(), Ok(Ok(_))) && matches!(client.try_exit_price(), Ok(Ok(_)))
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
    known(PriceClient::new(env, price).try_mint_price())
}

/// Price of the bonds given for PTSI: never below `mint_price` at the same
/// moment. Fails like it, whatever the age of the official value.
pub fn redeem_price(env: &Env, price: &Address) -> Result<i128, Error> {
    known(PriceClient::new(env, price).try_redeem_price())
}

/// Price of the bonds given for PTSI when nobody asks the oracles: the highest
/// official value of the last thirty days, plus the most the market may differ.
/// Never below `redeem_price`, and it always answers.
pub fn exit_price(env: &Env, price: &Address) -> Result<i128, Error> {
    Ok(PriceClient::new(env, price).exit_price())
}

/// The errors of the price contract that the vault passes on. Anything else
/// that goes wrong there reads as having no price.
fn known<C>(
    answer: Result<Result<i128, C>, Result<HostError, InvokeError>>,
) -> Result<i128, Error> {
    match answer {
        Ok(Ok(price)) => Ok(price),
        Err(Ok(error)) if error == Error::PriceDeviation.into() => Err(Error::PriceDeviation),
        _ => Err(Error::NotEnoughOracles),
    }
}
