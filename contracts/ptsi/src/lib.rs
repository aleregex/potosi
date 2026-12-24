//! PTSI, the Potosí dollar.
//!
//! A SEP-41 token whose supply is controlled by one contract, the vault. The
//! admin names the vault once and has no power after that. See `docs/vault.md`.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, Address,
    Env, Executable, MuxedAddress, String,
};
use stellar_tokens::fungible::{
    burnable::emit_burn,
    combinations::Compose,
    total_supply::{decrease_total_supply, FungibleTotalSupply, TotalSupply},
    Base, FungibleToken,
};

pub const DECIMALS: u32 = 7;

/// Ledgers in a day, at about 5 seconds each.
const LEDGERS_PER_DAY: u32 = 17_280;
/// A write keeps the contract available for about 30 more days.
const TTL_LEDGERS: u32 = 30 * LEDGERS_PER_DAY;
/// Nothing is extended while more than about 7 days remain.
const TTL_THRESHOLD_LEDGERS: u32 = 7 * LEDGERS_PER_DAY;

/// Rejections specific to this contract. Balance, allowance and negative
/// amount rejections use `FungibleTokenError` (100 and up) from
/// `stellar-tokens`.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum PtsiError {
    /// `set_vault` has not been called yet.
    VaultNotSet = 400,
    /// The vault was already set and can never change.
    VaultAlreadySet = 401,
    /// The vault must be a deployed contract, not an account.
    VaultNotContract = 402,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    Vault,
}

/// The admin named the vault. Happens once.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VaultSet {
    #[topic]
    pub vault: Address,
}

#[contract]
pub struct Ptsi;

#[contractimpl]
impl Ptsi {
    pub fn __constructor(e: &Env, admin: Address) {
        e.storage().instance().set(&DataKey::Admin, &admin);
        Base::set_metadata(
            e,
            DECIMALS,
            String::from_str(e, "Potosi Dollar"),
            String::from_str(e, "PTSI"),
        );
    }

    /// Names the only contract that can create and destroy PTSI. Admin only,
    /// once.
    pub fn set_vault(e: &Env, vault: Address) {
        let store = e.storage().instance();
        let admin: Address = store.get(&DataKey::Admin).unwrap(); // set by the constructor
        admin.require_auth();
        if store.has(&DataKey::Vault) {
            panic_with_error!(e, PtsiError::VaultAlreadySet);
        }
        if !matches!(vault.executable(), Some(Executable::Wasm(_))) {
            panic_with_error!(e, PtsiError::VaultNotContract);
        }
        store.set(&DataKey::Vault, &vault);
        extend_instance(e);
        VaultSet { vault }.publish(e);
    }

    /// Creates `amount` PTSI in `to`. Vault only.
    pub fn mint(e: &Env, to: Address, amount: i128) {
        require_vault(e);
        // Rejects negative amounts and overflows.
        TotalSupply::mint(e, &to, amount);
    }

    /// Destroys `amount` PTSI held by `from`. Vault only: the vault asks
    /// `from` for authorization before calling.
    pub fn burn_from_vault(e: &Env, from: Address, amount: i128) {
        require_vault(e);
        // Rejects negative amounts and amounts over the balance.
        Base::update(e, Some(&from), None, amount);
        decrease_total_supply(e, amount);
        emit_burn(e, &from, amount);
    }

    /// The vault, or nothing before `set_vault`.
    pub fn vault(e: &Env) -> Option<Address> {
        e.storage().instance().get(&DataKey::Vault)
    }
}

// The library's `FungibleBurnable` is left out on purpose: if holders could
// burn, the supply would no longer equal the debt recorded by the vault.
#[contractimpl(contracttrait)]
impl FungibleToken for Ptsi {
    type ContractType = Compose<(TotalSupply,)>;
}

#[contractimpl(contracttrait)]
impl FungibleTotalSupply for Ptsi {}

fn require_vault(e: &Env) {
    match Ptsi::vault(e) {
        Some(vault) => vault.require_auth(),
        None => panic_with_error!(e, PtsiError::VaultNotSet),
    }
    extend_instance(e);
}

fn extend_instance(e: &Env) {
    let max = e.storage().max_ttl();
    let (threshold, extend_to) = (TTL_THRESHOLD_LEDGERS.min(max), TTL_LEDGERS.min(max));
    e.storage().instance().extend_ttl(threshold, extend_to);
}

#[cfg(test)]
mod test;
