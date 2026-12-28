//! A stand-in for the desk of the bond's issuer, for testnet.
//!
//! In real life a person buys a tokenized bond from whoever issues it, with
//! USDC. Here this contract sells test bonds that it was stocked with, for a
//! test USDC, at the official value the price contract has at that moment. It
//! is not an issuer and what it sells has no value.
//!
//! The vault does not know it exists: a bond bought here is a bond like any
//! other. The admin can stock the desk and take out what is the desk's own, and
//! nothing else: not the price, not a purchase, not a buyer's tokens.
#![no_std]

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype, Address,
    Env,
};

#[cfg(test)]
mod test;

/// One whole unit: amounts and prices have 7 decimals.
const SCALE: i128 = 10_000_000;
const DECIMALS: u32 = 7;

/// Ledgers in a day, at about 5 seconds each.
const LEDGERS_PER_DAY: u32 = 17_280;
/// A call that writes keeps the contract available for about 30 more days.
const TTL_LEDGERS: u32 = 30 * LEDGERS_PER_DAY;
/// Nothing is extended while more than about 7 days remain.
const TTL_THRESHOLD_LEDGERS: u32 = 7 * LEDGERS_PER_DAY;

/// Rejections. Those that mean the same as in the other contracts have the
/// number of `lib/potosi/errors.ts`; the desk's own start at 400. The tokens
/// answer with their own errors.
#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    /// The amount is zero or negative.
    InvalidAmount = 2,
    /// The buyer has less USDC than the amount.
    InsufficientBalance = 3,
    /// The official value is so old that the price contract stopped lending on it.
    StalePrice = 5,
    /// The amount does not pay for the smallest part of a bond.
    AmountTooSmall = 13,
    /// The amount is too large to compute.
    MathOverflow = 304,
    /// The desk holds fewer bonds than the amount pays for.
    DeskShort = 400,
    /// The amount buys fewer bonds than the buyer asked for at least.
    BelowMinimum = 401,
    /// The tokens are the same one or do not have 7 decimals, or the price
    /// contract has no value.
    InvalidSetup = 402,
}

/// What the desk works with. Fixed when it is deployed.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Setup {
    pub admin: Address,
    pub bond: Address,
    pub usdc: Address,
    pub price: Address,
}

/// What an amount of USDC buys now.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Quote {
    pub bonds: i128,
    /// Official value of one bond, in dollars.
    pub price: i128,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Setup,
}

/// Somebody bought bonds.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Bought {
    #[topic]
    pub buyer: Address,
    pub usdc: i128,
    pub bonds: i128,
    pub price: i128,
}

/// The two tokens, reduced to the SEP-41 functions the desk calls.
#[contractclient(name = "TokenClient")]
#[allow(dead_code)]
trait Token {
    fn decimals(env: Env) -> u32;
    fn balance(env: Env, account: Address) -> i128;
    fn transfer(env: Env, from: Address, to: Address, amount: i128);
}

/// `contracts/price`, reduced to the official value and whether it still counts.
#[contractclient(name = "PriceClient")]
#[allow(dead_code)]
trait Price {
    fn nav_accrued(env: Env) -> i128;
    fn max_ltv_bps(env: Env) -> u32;
}

#[contract]
pub struct Desk;

#[contractimpl]
impl Desk {
    pub fn __constructor(
        env: Env,
        admin: Address,
        bond: Address,
        usdc: Address,
        price: Address,
    ) -> Result<(), Error> {
        let seven = |token: &Address| TokenClient::new(&env, token).decimals() == DECIMALS;
        let valued = PriceClient::new(&env, &price).nav_accrued() > 0;
        if bond == usdc || !seven(&bond) || !seven(&usdc) || !valued {
            return Err(Error::InvalidSetup);
        }
        let setup = Setup {
            admin,
            bond,
            usdc,
            price,
        };
        env.storage().instance().set(&DataKey::Setup, &setup);
        Ok(())
    }

    /// Sells bonds for exactly `usdc_amount`, at the official value, and returns
    /// how many. Signed by the buyer. It fails when they are fewer than
    /// `min_bonds`, because the value moved after the buyer looked.
    pub fn buy(
        env: Env,
        buyer: Address,
        usdc_amount: i128,
        min_bonds: i128,
    ) -> Result<i128, Error> {
        buyer.require_auth();
        let Setup { bond, usdc, .. } = Self::setup(env.clone());
        let Quote { bonds, price } = Self::quote(env.clone(), usdc_amount)?;
        if bonds < min_bonds {
            return Err(Error::BelowMinimum);
        }
        let usdc = TokenClient::new(&env, &usdc);
        if usdc.balance(&buyer) < usdc_amount {
            return Err(Error::InsufficientBalance);
        }

        let desk = env.current_contract_address();
        usdc.transfer(&buyer, &desk, &usdc_amount);
        TokenClient::new(&env, &bond).transfer(&desk, &buyer, &bonds);
        extend_ttl(&env);
        Bought {
            buyer,
            usdc: usdc_amount,
            bonds,
            price,
        }
        .publish(&env);
        Ok(bonds)
    }

    // ---- Admin. Only over what the desk itself holds. ----

    /// Moves bonds from the admin's wallet to the desk.
    pub fn top_up(env: Env, amount: i128) -> Result<(), Error> {
        let Setup { admin, bond, .. } = Self::setup(env.clone());
        admin.require_auth();
        require_positive(amount)?;
        let desk = env.current_contract_address();
        TokenClient::new(&env, &bond).transfer(&admin, &desk, &amount);
        extend_ttl(&env);
        Ok(())
    }

    /// Moves bonds that nobody bought to the admin's wallet.
    pub fn withdraw_bonds(env: Env, amount: i128) -> Result<(), Error> {
        let bond = Self::setup(env.clone()).bond;
        withdraw(&env, &bond, amount)
    }

    /// Moves USDC that buyers paid to the admin's wallet.
    pub fn withdraw_usdc(env: Env, amount: i128) -> Result<(), Error> {
        let usdc = Self::setup(env.clone()).usdc;
        withdraw(&env, &usdc, amount)
    }

    // ---- Views ----

    /// What `usdc_amount` buys now, rounded down: the desk keeps the rest. It
    /// fails for every reason that is not the buyer's.
    pub fn quote(env: Env, usdc_amount: i128) -> Result<Quote, Error> {
        require_positive(usdc_amount)?;
        let setup = Self::setup(env.clone());
        let source = PriceClient::new(&env, &setup.price);
        // The price contract goes on giving a value however old it is, and says
        // with a limit of zero that it no longer counts, as the vault reads it.
        if source.max_ltv_bps() == 0 {
            return Err(Error::StalePrice);
        }
        let price = source.nav_accrued();
        let bonds = bonds_for(usdc_amount, price)?;
        if bonds == 0 {
            return Err(Error::AmountTooSmall);
        }
        let stock = TokenClient::new(&env, &setup.bond).balance(&env.current_contract_address());
        if bonds > stock {
            return Err(Error::DeskShort);
        }
        Ok(Quote { bonds, price })
    }

    pub fn setup(env: Env) -> Setup {
        // The constructor always stores it.
        env.storage().instance().get(&DataKey::Setup).unwrap()
    }
}

fn require_positive(amount: i128) -> Result<(), Error> {
    if amount > 0 {
        Ok(())
    } else {
        Err(Error::InvalidAmount)
    }
}

/// How many bonds `usdc` pays for. Both are positive, so it rounds down.
fn bonds_for(usdc: i128, price: i128) -> Result<i128, Error> {
    usdc.checked_mul(SCALE)
        .and_then(|scaled| scaled.checked_div(price))
        .ok_or(Error::MathOverflow)
}

fn withdraw(env: &Env, token: &Address, amount: i128) -> Result<(), Error> {
    let admin = Desk::setup(env.clone()).admin;
    admin.require_auth();
    require_positive(amount)?;
    TokenClient::new(env, token).transfer(&env.current_contract_address(), &admin, &amount);
    extend_ttl(env);
    Ok(())
}

fn extend_ttl(env: &Env) {
    let max = env.storage().max_ttl();
    let (threshold, extend_to) = (TTL_THRESHOLD_LEDGERS.min(max), TTL_LEDGERS.min(max));
    env.storage().instance().extend_ttl(threshold, extend_to);
}
