//! Potosí test bond.
//!
//! A SEP-41 token that behaves like a regulated tokenized bond (allowlist,
//! freeze, clawback), so Potosí can be tested without depending on an issuer.
//! It is not a security and holds no value.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, Address,
    Env, MuxedAddress, String,
};
use stellar_tokens::fungible::{
    burnable::FungibleBurnable, Base, FungibleToken, BALANCE_EXTEND_AMOUNT, BALANCE_TTL_THRESHOLD,
    INSTANCE_EXTEND_AMOUNT, INSTANCE_TTL_THRESHOLD,
};

/// Number of decimals of the bond.
pub const DECIMALS: u32 = 7;

/// Rejections specific to this contract. Balance, allowance and negative
/// amount rejections use `FungibleTokenError` (100 and up) from
/// `stellar-tokens`. `NotAuthorized` and `FaucetCapReached` keep the numbers
/// of the shared Potosí error table; the bond-only ones start at 200.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum BondError {
    /// Authorization is required and the account does not have it.
    NotAuthorized = 1,
    /// The request would take the account over its faucet cap.
    FaucetCapReached = 17,
    /// The account is frozen.
    AccountFrozen = 200,
    /// The contract was not constructed with the `testnet` flag.
    FaucetDisabled = 201,
    /// The faucet cap given to the constructor is negative.
    InvalidFaucetCap = 202,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Issuer,
    AuthRequired,
    Testnet,
    FaucetCap,
    Authorized(Address),
    Frozen(Address),
    FaucetClaimed(Address),
}

/// The issuer put an account on, or took it off, the allowlist.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SetAuthorized {
    #[topic]
    pub addr: Address,
    pub authorized: bool,
}

/// The issuer switched the authorization requirement on or off.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SetAuthRequired {
    pub required: bool,
}

/// The issuer froze an account.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Freeze {
    #[topic]
    pub addr: Address,
}

/// The issuer unfroze an account.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Unfreeze {
    #[topic]
    pub addr: Address,
}

/// The issuer removed balance from an account (SEP-41 `clawback` event).
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Clawback {
    #[topic]
    pub from: Address,
    pub amount: i128,
}

#[contract]
pub struct TestBond;

#[contractimpl]
impl TestBond {
    /// Sets up the bond. `faucet_cap` is the lifetime amount one account can
    /// take from the faucet; it has no effect unless `testnet` is true.
    pub fn __constructor(
        e: &Env,
        issuer: Address,
        name: String,
        symbol: String,
        auth_required: bool,
        testnet: bool,
        faucet_cap: i128,
    ) {
        if faucet_cap < 0 {
            panic_with_error!(e, BondError::InvalidFaucetCap);
        }
        let store = e.storage().instance();
        store.set(&DataKey::Issuer, &issuer);
        store.set(&DataKey::AuthRequired, &auth_required);
        store.set(&DataKey::Testnet, &testnet);
        store.set(&DataKey::FaucetCap, &faucet_cap);
        Base::set_metadata(e, DECIMALS, name, symbol);
    }

    /// Creates `amount` new bonds in `to`. Issuer only.
    pub fn mint(e: &Env, to: Address, amount: i128) {
        require_issuer(e);
        require_can_hold(e, &to);
        Base::mint(e, &to, amount);
    }

    /// Adds `addr` to, or removes it from, the allowlist. Issuer only.
    pub fn set_authorized(e: &Env, addr: Address, authorized: bool) {
        require_issuer(e);
        set_flag(e, &DataKey::Authorized(addr.clone()), authorized);
        SetAuthorized { addr, authorized }.publish(e);
    }

    /// Switches the authorization requirement on or off. Issuer only.
    pub fn set_auth_required(e: &Env, required: bool) {
        require_issuer(e);
        e.storage()
            .instance()
            .set(&DataKey::AuthRequired, &required);
        SetAuthRequired { required }.publish(e);
    }

    /// Stops `addr` from sending, receiving and having approvals spent.
    /// Issuer only.
    pub fn freeze(e: &Env, addr: Address) {
        require_issuer(e);
        set_flag(e, &DataKey::Frozen(addr.clone()), true);
        Freeze { addr }.publish(e);
    }

    /// Lifts a freeze. Issuer only.
    pub fn unfreeze(e: &Env, addr: Address) {
        require_issuer(e);
        set_flag(e, &DataKey::Frozen(addr.clone()), false);
        Unfreeze { addr }.publish(e);
    }

    /// Destroys `amount` of the balance of `from`, frozen or not. Issuer only.
    pub fn clawback(e: &Env, from: Address, amount: i128) {
        require_issuer(e);
        // Rejects negative amounts and amounts over the balance.
        Base::update(e, Some(&from), None, amount);
        Clawback { from, amount }.publish(e);
    }

    /// Hands `amount` test bonds to `to`, which must authorize the call.
    /// Only on contracts constructed with `testnet` set.
    pub fn faucet(e: &Env, to: Address, amount: i128) {
        let store = e.storage().instance();
        if !store.get(&DataKey::Testnet).unwrap_or(false) {
            panic_with_error!(e, BondError::FaucetDisabled);
        }
        to.require_auth();
        extend_instance(e);
        require_can_hold(e, &to);

        let key = DataKey::FaucetClaimed(to.clone());
        let claimed: i128 = e.storage().persistent().get(&key).unwrap_or(0);
        let cap: i128 = store.get(&DataKey::FaucetCap).unwrap_or(0);
        let total = match claimed.checked_add(amount) {
            Some(total) if total <= cap => total,
            _ => panic_with_error!(e, BondError::FaucetCapReached),
        };

        // Rejects negative amounts, which reverts the whole call.
        Base::mint(e, &to, amount);
        e.storage().persistent().set(&key, &total);
        e.storage()
            .persistent()
            .extend_ttl(&key, BALANCE_TTL_THRESHOLD, BALANCE_EXTEND_AMOUNT);
    }

    /// Whether `id` may use its balance, under the name and with the meaning
    /// of a Stellar Asset Contract: false exactly while the issuer has `id`
    /// frozen. The allowlist is apart, because there too a new requirement
    /// leaves whoever already holds the asset authorized.
    pub fn authorized(e: &Env, id: Address) -> bool {
        !get_flag(e, &DataKey::Frozen(id))
    }

    /// Whether `addr` is frozen: the opposite of `authorized`. A Stellar Asset
    /// Contract does not have this one. Only scripts and the app read it.
    pub fn is_frozen(e: &Env, addr: Address) -> bool {
        get_flag(e, &DataKey::Frozen(addr))
    }

    /// Whether `addr` is on the allowlist.
    pub fn is_authorized(e: &Env, addr: Address) -> bool {
        get_flag(e, &DataKey::Authorized(addr))
    }

    /// Whether the allowlist is currently enforced.
    pub fn auth_required(e: &Env) -> bool {
        e.storage()
            .instance()
            .get(&DataKey::AuthRequired)
            .unwrap_or(false)
    }
}

#[contractimpl(contracttrait)]
impl FungibleToken for TestBond {
    type ContractType = Base;

    fn transfer(e: &Env, from: Address, to: MuxedAddress, amount: i128) {
        extend_instance(e);
        require_can_hold(e, &from);
        require_can_hold(e, &to.address());
        Base::transfer(e, &from, &to, amount);
    }

    fn transfer_from(e: &Env, spender: Address, from: Address, to: Address, amount: i128) {
        extend_instance(e);
        require_not_frozen(e, &spender);
        require_can_hold(e, &from);
        require_can_hold(e, &to);
        Base::transfer_from(e, &spender, &from, &to, amount);
    }
}

#[contractimpl(contracttrait)]
impl FungibleBurnable for TestBond {
    fn burn(e: &Env, from: Address, amount: i128) {
        extend_instance(e);
        require_can_hold(e, &from);
        Base::burn(e, &from, amount);
    }

    fn burn_from(e: &Env, spender: Address, from: Address, amount: i128) {
        extend_instance(e);
        require_not_frozen(e, &spender);
        require_can_hold(e, &from);
        Base::burn_from(e, &spender, &from, amount);
    }
}

fn require_issuer(e: &Env) {
    let issuer: Option<Address> = e.storage().instance().get(&DataKey::Issuer);
    // The constructor always stores the issuer.
    issuer.unwrap().require_auth();
    extend_instance(e);
}

fn require_not_frozen(e: &Env, addr: &Address) {
    if get_flag(e, &DataKey::Frozen(addr.clone())) {
        panic_with_error!(e, BondError::AccountFrozen);
    }
}

/// Checks that `addr` may send or receive the bond.
fn require_can_hold(e: &Env, addr: &Address) {
    require_not_frozen(e, addr);
    if TestBond::auth_required(e) && !get_flag(e, &DataKey::Authorized(addr.clone())) {
        panic_with_error!(e, BondError::NotAuthorized);
    }
}

/// A flag is true when its entry exists.
fn get_flag(e: &Env, key: &DataKey) -> bool {
    let set = e.storage().persistent().has(key);
    if set {
        e.storage()
            .persistent()
            .extend_ttl(key, BALANCE_TTL_THRESHOLD, BALANCE_EXTEND_AMOUNT);
    }
    set
}

fn set_flag(e: &Env, key: &DataKey, value: bool) {
    if value {
        e.storage().persistent().set(key, &true);
        e.storage()
            .persistent()
            .extend_ttl(key, BALANCE_TTL_THRESHOLD, BALANCE_EXTEND_AMOUNT);
    } else {
        e.storage().persistent().remove(key);
    }
}

fn extend_instance(e: &Env) {
    e.storage()
        .instance()
        .extend_ttl(INSTANCE_TTL_THRESHOLD, INSTANCE_EXTEND_AMOUNT);
}

#[cfg(test)]
mod test;
