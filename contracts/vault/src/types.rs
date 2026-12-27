//! Data types, error codes and events of the vault.

use soroban_sdk::{contracterror, contractevent, contracttype, Address};

/// Rejections. Codes below 100 are shared with `lib/potosi/errors.ts`.
#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    /// Not the agent of that user. A missing signature fails in the host
    /// before any code here runs, with an error of its own.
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
    /// Not enough bonds in the reserve, or in the position named, to redeem.
    NotEnoughBacking = 12,
    /// The amount is worth nothing after rounding.
    AmountTooSmall = 13,
    /// The vault cannot be the recipient of a payment, nor an agent. A user
    /// cannot be their own agent.
    InvalidRecipient = 14,
    /// More than the agent may move at once, or today.
    AgentLimitExceeded = 15,
    /// The permission of the agent ended.
    AgentExpired = 16,
    /// No other admin is proposed.
    NothingPending = 20,
    /// The proposed admin cannot accept yet.
    TooEarly = 21,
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
    /// Bonds cannot be redeemed from this position.
    TargetNotEligible = 305,
    /// The position has not been reported over the close line for long enough.
    NotClosable = 306,
    /// The reserve covers this redemption: use `redeem`.
    ReserveSufficient = 307,
    /// The admin only lets value out: no deposits, no new PTSI.
    ExitOnly = 308,
    /// Bonds are missing, and who pays for them is not settled yet.
    UnbookedLoss = 309,
    /// Enough PTSI exists to repay this debt: use `repay`.
    PtsiExists = 310,
}

#[contracttype]
#[derive(Copy, Clone, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum PositionState {
    Active = 0,
    /// Halted: the issuer froze the user, or took back some of the collateral.
    Frozen = 1,
    /// Never set: a position that is closed stays active, without debt.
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

/// Fixed at construction, inside the bounds in `lib.rs`
/// (`docs/parameters.md`).
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Config {
    /// Largest debt of one user, in PTSI. Zero means no cap.
    pub account_cap: i128,
    /// Largest total debt plus PTSI issued by sales. Zero means no cap.
    pub total_cap: i128,
    pub sell_fee_bps: u32,
    pub redeem_fee_bps: u32,
    /// `redeem_from` only reaches positions with debt above this share of
    /// their collateral's value.
    pub redeem_from_min_ltv_bps: u32,
    /// The close line: a position can be reported, and later closed, while its
    /// debt is above this share of its collateral's value, whatever the age of
    /// the official value. Never zero, and it leaves room for the bonus.
    pub close_ltv_bps: u32,
    /// What whoever closes a position earns on top of the debt they pay.
    pub close_bonus_bps: u32,
    /// Time between reporting a position over the close line and closing it.
    pub close_delay_secs: u64,
}

/// An admin that was proposed. They can accept from `effective_at`.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PendingAdmin {
    pub admin: Address,
    pub effective_at: u64,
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
    /// Bonds bought by the vault, plus redemption fees.
    pub reserve: i128,
    /// PTSI issued by sales and not redeemed yet.
    pub sold: i128,
    /// PTSI burned by redemptions that cancelled neither debt nor sales. Only
    /// `settle` lowers it. PTSI supply + surplus = debt + sold, always.
    pub surplus: i128,
}

/// What a user allows their agent. The amounts apply to top-ups, in bonds,
/// and separately to repayments, in PTSI.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AgentLimits {
    pub max_per_op: i128,
    /// Per UTC day.
    pub max_per_day: i128,
    /// Ledger time of the last second the permission is valid.
    pub expires_at: u64,
}

/// How much was used on `day`. On any other day nothing has been used yet.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DailyUse {
    /// Ledger time / 86,400.
    pub day: u64,
    pub used: i128,
}

/// The agent of a user.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AgentGrant {
    pub agent: Address,
    pub limits: AgentLimits,
    pub topups: DailyUse,
    pub repayments: DailyUse,
}

/// Whether the vault holds the bonds its books say. A loss is waiting to be
/// booked while `bonds_held + shortfall < bonds_expected`.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Health {
    /// Collateral plus reserve.
    pub bonds_expected: i128,
    pub bonds_held: i128,
    /// Losses the admin wrote off that the reserve could not pay for.
    pub shortfall: i128,
    /// The bond issuer froze the vault.
    pub frozen: bool,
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

/// Debt paid with the user's own collateral.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Settled {
    #[topic]
    pub user: Address,
    pub amount: i128,
    /// Collateral that went to the reserve.
    pub bonds: i128,
    pub collateral: i128,
    pub debt: i128,
    pub price: i128,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Withdrawn {
    #[topic]
    pub user: Address,
    pub amount: i128,
    pub collateral: i128,
}

/// The user sold `amount` bonds to the vault for `paid` PTSI.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Sold {
    #[topic]
    pub user: Address,
    pub amount: i128,
    pub paid: i128,
    /// In PTSI. Never issued.
    pub fee: i128,
    pub price: i128,
}

/// `amount` PTSI exchanged for `bonds` of the reserve. The fee is in bonds.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Redeemed {
    #[topic]
    pub caller: Address,
    pub amount: i128,
    pub bonds: i128,
    pub fee: i128,
    pub price: i128,
}

/// `Redeemed`, where `target` lost `collateral_taken` bonds and
/// `debt_lowered` of debt.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RedeemedFrom {
    #[topic]
    pub caller: Address,
    #[topic]
    pub target: Address,
    pub amount: i128,
    pub bonds: i128,
    pub fee: i128,
    pub price: i128,
    pub collateral_taken: i128,
    pub debt_lowered: i128,
}

/// The position was reported over the close line. It can be closed after the
/// delay.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OverLimitStarted {
    #[topic]
    pub user: Address,
    pub since: u64,
}

/// The clock of the position stopped: it is not over the close line, or it has
/// no debt.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OverLimitCleared {
    #[topic]
    pub user: Address,
}

/// `caller` paid the whole `debt` of `user` and received `seized` bonds.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PositionClosed {
    #[topic]
    pub user: Address,
    #[topic]
    pub caller: Address,
    pub debt: i128,
    pub seized: i128,
    pub price: i128,
}

/// The admin stopped new issuance.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct IssuancePaused {}

/// The admin resumed new issuance.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct IssuanceResumed {}

/// The admin switched the exit-only mode on or off.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ExitOnlySet {
    pub on: bool,
}

/// `admin` can take over from `effective_at` unless it is cancelled before.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AdminProposed {
    #[topic]
    pub admin: Address,
    pub effective_at: u64,
}

/// The admin that was waiting cannot take over any more.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AdminCancelled {}

/// `admin` accepted and is the admin now.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AdminChanged {
    #[topic]
    pub admin: Address,
}

/// `sync_freeze` found that the bond issuer froze the vault.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct VaultFrozen {}

/// `sync_freeze` found that the bond issuer unfroze the vault.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct VaultUnfrozen {}

#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PositionFrozen {
    #[topic]
    pub user: Address,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PositionUnfrozen {
    #[topic]
    pub user: Address,
}

/// The frozen `user` paid for `amount` missing bonds out of their collateral.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LossBooked {
    #[topic]
    pub user: Address,
    pub amount: i128,
    /// What the user has left.
    pub collateral: i128,
    /// Bonds still missing.
    pub unbooked: i128,
}

/// The admin booked the `missing` bonds nobody had paid for.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LossWrittenOff {
    pub missing: i128,
    pub from_reserve: i128,
    pub to_shortfall: i128,
}

/// The admin reopened a position that had lost collateral.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PositionReleased {
    #[topic]
    pub user: Address,
}

/// The vault held `excess` bonds that the books did not expect.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ExcessBooked {
    pub excess: i128,
    pub to_shortfall: i128,
    pub to_reserve: i128,
}

/// The reserve paid `amount` bonds of an older loss. `shortfall` is what is
/// left of it.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ShortfallCovered {
    pub amount: i128,
    pub shortfall: i128,
}

/// The user named an agent, in place of any earlier one.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AgentSet {
    #[topic]
    pub user: Address,
    #[topic]
    pub agent: Address,
    pub max_per_op: i128,
    pub max_per_day: i128,
    pub expires_at: u64,
}

/// The user took the permission back.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AgentRevoked {
    #[topic]
    pub user: Address,
    #[topic]
    pub agent: Address,
}

/// `Deposited`, by the agent.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AgentToppedUp {
    #[topic]
    pub user: Address,
    #[topic]
    pub agent: Address,
    pub amount: i128,
    pub collateral: i128,
}

/// `Repaid`, by the agent.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AgentRepaid {
    #[topic]
    pub user: Address,
    #[topic]
    pub agent: Address,
    pub amount: i128,
    pub debt: i128,
}
