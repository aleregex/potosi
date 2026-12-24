//! Data types, error codes and events of the vault.

use soroban_sdk::{contracterror, contractevent, contracttype, Address};

/// Rejections. Codes below 100 are shared with `lib/potosi/errors.ts`.
#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    /// Reserved: a missing signature fails in the host before any code here runs.
    NotAuthorized = 1,
    /// The amount is zero or negative.
    InvalidAmount = 2,
    /// The user's wallet holds less than the amount.
    InsufficientBalance = 3,
    /// The debt would be above what the collateral allows.
    AboveLimit = 4,
    /// The official value is too old to issue or keep debt against.
    StalePrice = 5,
    /// The accrual price and the oracles disagree.
    PriceDeviation = 6,
    /// There is no usable oracle price.
    NotEnoughOracles = 7,
    /// The bond issuer froze this user.
    PositionFrozen = 8,
    /// The bond issuer froze the vault.
    VaultFrozen = 9,
    /// More than the collateral deposited.
    InsufficientCollateral = 10,
    /// More than what is owed.
    RepayExceedsDebt = 11,
    /// The vault cannot be the recipient of a payment.
    InvalidRecipient = 14,
    /// The admin paused new issuance.
    Paused = 300,
    /// The user's debt would be above the cap per account.
    AccountCapExceeded = 301,
    /// The total debt would be above the global cap.
    TotalCapExceeded = 302,
    /// The constructor arguments are not valid.
    InvalidConfig = 303,
    /// A result does not fit in 128 bits.
    MathOverflow = 304,
}

#[contracttype]
#[derive(Copy, Clone, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum PositionState {
    Active = 0,
    Frozen = 1,
    /// Not reachable yet: reserved for closing a position.
    Closed = 2,
}

/// What a user has deposited and what they owe, both with 7 decimals.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Position {
    pub collateral: i128,
    pub debt: i128,
    pub state: PositionState,
}

/// Debt caps in PTSI with 7 decimals. Zero means no cap.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Config {
    pub account_cap: i128,
    pub total_cap: i128,
}

/// The contracts the vault works with. They never change.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Contracts {
    pub bond: Address,
    pub ptsi: Address,
    pub price: Address,
}

/// Sums over every position, plus the bonds the vault owns itself.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Totals {
    pub collateral: i128,
    pub debt: i128,
    /// Always zero until the vault can buy bonds.
    pub reserve: i128,
}

// ---- Events. `collateral` and `debt` are the user's position afterwards. ----

#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Deposited {
    #[topic]
    pub user: Address,
    pub amount: i128,
    pub collateral: i128,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Minted {
    #[topic]
    pub user: Address,
    pub amount: i128,
    pub debt: i128,
    pub price: i128,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Paid {
    #[topic]
    pub user: Address,
    #[topic]
    pub to: Address,
    pub amount: i128,
    pub debt: i128,
    pub price: i128,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Repaid {
    #[topic]
    pub user: Address,
    pub amount: i128,
    pub debt: i128,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Withdrawn {
    #[topic]
    pub user: Address,
    pub amount: i128,
    pub collateral: i128,
}

/// The admin stopped new issuance.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct IssuancePaused {}

/// The admin resumed new issuance.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct IssuanceResumed {}
