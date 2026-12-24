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
    /// The accrual price and the oracle median are too far apart.
    PriceDeviation = 6,
    /// Fewer valid oracle readings than `min_oracles`.
    NotEnoughOracles = 7,
    /// The official report failed one of its checks.
    InvalidReport = 18,
    /// The report is dated, or arrived, too soon after the last one.
    ReportTooSoon = 19,
    /// The parameter set is inconsistent or outside its bounds.
    InvalidParams = 100,
    /// The oracle list is too long, has a duplicate, or names a non-contract.
    InvalidOracles = 101,
}

/// Pricing parameters. Default values live in `lib/potosi/params.ts`.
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
    /// Fewer valid readings than this and there is no median.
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

/// Asset identifier defined by SEP-40.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

/// Keys of the instance storage.
#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    Reporter,
    Params,
    Nav,
    Oracles,
    Asset,
    /// Every value in force during the 24 hours before the last report.
    Recent,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NavReported {
    pub nav: i128,
    pub timestamp: u64,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ParamsChanged {
    pub params: Params,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ReporterChanged {
    pub reporter: Address,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OraclesChanged {
    pub oracles: Vec<Address>,
    pub asset: Asset,
}
