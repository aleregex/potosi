//! Data types, error codes and events of the price contract.

use soroban_sdk::{contracterror, contractevent, contracttype, Address, Symbol, Vec};

/// Rejections. Codes below 100 are shared with `lib/potosi/errors.ts`.
#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    /// Reserved: a missing signature fails in the host before any code here runs.
    NotAuthorized = 1,
    /// Reserved: this contract signals stale data with `max_ltv_bps() == 0`.
    StalePrice = 5,
    /// The accrual price is too far from the oracle median or the newest reading.
    PriceDeviation = 6,
    /// Fewer valid oracle readings than `min_oracles`.
    NotEnoughOracles = 7,
    /// The official report failed one of its checks.
    InvalidReport = 18,
    /// The report is dated, or arrived, too soon after the last one.
    ReportTooSoon = 19,
    /// There is no change waiting: it was never proposed, was cancelled, or is
    /// already in force.
    NothingPending = 20,
    /// The delay of this change has not passed yet.
    TooEarly = 21,
    /// The admin suspended the reporter, and no new rules have come into force.
    ReporterSuspended = 22,
    /// The parameter set is inconsistent or outside its bounds.
    InvalidParams = 100,
    /// The oracle list is too long, shorter than `min_oracles`, so long that
    /// `min_oracles` is not more than half of it, has a duplicate, or names a
    /// non-contract.
    InvalidOracles = 101,
}

/// Pricing parameters. Default values live in `lib/potosi/params.ts`, and the
/// bounds no set can leave in `pricing.rs` (`docs/parameters.md`).
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Params {
    /// Mint limit while the official value is at most `fresh_secs` old.
    pub ltv_fresh_bps: u32,
    /// Mint limit once the official value is `aged_secs` old.
    pub ltv_aged_bps: u32,
    pub fresh_secs: u64,
    pub aged_secs: u64,
    /// Past this age the mint limit is zero.
    pub pause_secs: u64,
    /// Largest allowed gap between the accrual price and the oracle median.
    pub max_deviation_bps: u32,
    /// Accrual per day per unit of value, 7 decimals. Below the real yield.
    pub accrual_rate_per_day: i128,
    /// Accrual stops growing after this much time without a report.
    pub accrual_cap_secs: u64,
    /// An oracle reading older than this is dropped.
    pub oracle_max_age_secs: u64,
    /// An oracle reading further than this from the accrual price is dropped.
    pub oracle_range_bps: u32,
    /// Fewer valid readings than this and there is no median. With 1 the list
    /// holds one source and the bounds of the whole set are tighter.
    pub min_oracles: u32,
    /// How far a new official value may be from any value in force during the
    /// last 24 hours.
    pub max_nav_jump_bps: u32,
    /// Least time between two reports: between the times they refer to, and
    /// between the moments they arrive.
    pub min_report_gap_secs: u64,
}

/// One official data point: dollars per bond (7 decimals) and its time.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NavPoint {
    pub nav: i128,
    pub timestamp: u64,
}

/// An official value and the ledger time at which this contract took it. It was
/// in force from then until the next one.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ValueInForce {
    pub nav: i128,
    pub since: u64,
}

/// The lowest and the highest official value, accrual included, noted by the
/// reports of one day. `day` counts days of 24 hours since 1970.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DayRange {
    pub day: u64,
    pub low: i128,
    pub high: i128,
}

/// Asset identifier defined by SEP-40.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

/// Everything the admin can change. It changes as a whole, after a delay.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Rules {
    pub params: Params,
    /// Signs the official values.
    pub reporter: Address,
    /// The SEP-40 sources, and what they are asked about.
    pub oracles: Vec<Address>,
    pub asset: Asset,
}

/// Rules that were proposed. They are the ones in force from `effective_at`,
/// that second included, without any other call.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PendingRules {
    pub rules: Rules,
    pub effective_at: u64,
}

/// An admin that was proposed. They can accept from `effective_at`.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PendingAdmin {
    pub admin: Address,
    pub effective_at: u64,
}

/// Keys of the instance storage.
#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    /// Absent while no other admin is proposed.
    PendingAdmin,
    /// In force, unless `PendingRules` has come into effect.
    Rules,
    /// The last rules proposed and not cancelled.
    PendingRules,
    Nav,
    /// Every value in force during the 24 hours before the last report.
    Recent,
    /// The range of the official value on each of the last days with a report.
    Days,
    /// When the admin suspended the reporter. Absent when that is over.
    Suspended,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NavReported {
    pub nav: i128,
    pub timestamp: u64,
}

/// No report is taken until new rules come into force.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ReporterSuspended {}

/// `rules` come into force at `effective_at` unless they are cancelled before.
/// There is no other event when they do.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RulesProposed {
    pub rules: Rules,
    pub effective_at: u64,
}

/// The rules that were waiting will not come into force.
#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RulesCancelled {}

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
