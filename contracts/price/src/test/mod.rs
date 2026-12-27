//! Tests. `Setup` deploys the contract with default parameters and three
//! honest oracles, all reporting the starting value of 1.0000000.

extern crate std;

mod accrual;
mod admin;
mod deviation;
mod hostile;
mod median;
mod mint_limit;
mod oracles;
mod property;
mod report;
mod report_limits;
mod ttl;
mod week;

use core::fmt::Debug;

use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, EnvTestConfig, Ledger as _},
    Address, Env, InvokeError, Vec,
};

use crate::{Asset, Error, Params, PriceContract, PriceContractClient};
use oracles::test_oracle::{TestOracle, TestOracleClient};

pub const HOUR: u64 = 3_600;
pub const DAY: u64 = 24 * HOUR;
pub const ONE: i128 = 10_000_000;
/// An assumed yield per day, not a measured one: the same invented number as
/// `REAL_RATE_PER_DAY` in the mock. It is above the accrual rate on purpose. The
/// real bond grew 0.0000827 a day (docs/accrual.md).
pub const ASSUMED_RATE_PER_DAY: i128 = 1_150;
/// Ledger time when the contract is deployed, and time of its first data point.
pub const START: u64 = 1_800_000_000;

/// What a `try_` call returns for functions without a `Result` of their own.
pub type Outcome<T, C = soroban_sdk::ConversionError> =
    Result<Result<T, C>, Result<soroban_sdk::Error, InvokeError>>;

pub fn default_params() -> Params {
    Params {
        ltv_fresh_bps: 9_000,
        ltv_aged_bps: 8_000,
        fresh_secs: 12 * HOUR,
        aged_secs: 72 * HOUR,
        pause_secs: 96 * HOUR,
        max_deviation_bps: 50,
        accrual_rate_per_day: 800,
        accrual_cap_secs: 7 * DAY,
        oracle_max_age_secs: 2 * HOUR,
        oracle_range_bps: 500,
        min_oracles: 2,
        max_nav_jump_bps: 100,
        min_report_gap_secs: HOUR,
    }
}

/// A value that grows at the assumed yield, `elapsed` seconds after it was `nav`.
pub fn assumed_value(nav: i128, elapsed: u64) -> i128 {
    nav + nav * ASSUMED_RATE_PER_DAY * i128::from(elapsed) / (ONE * i128::from(DAY))
}

pub fn new_env() -> Env {
    let env = Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    });
    env.ledger().set_timestamp(START);
    env
}

pub fn asset() -> Asset {
    Asset::Other(symbol_short!("BOND"))
}

pub struct Setup {
    pub env: Env,
    pub client: PriceContractClient<'static>,
    pub admin: Address,
    pub reporter: Address,
    pub oracles: std::vec::Vec<TestOracleClient<'static>>,
}

impl Setup {
    pub fn new() -> Self {
        Self::with_prices(&[ONE, ONE, ONE])
    }

    /// One oracle with 7 decimals per price, fresh at the starting time.
    pub fn with_prices(prices: &[i128]) -> Self {
        Self::with(ONE, prices)
    }

    pub fn with(nav: i128, prices: &[i128]) -> Self {
        let env = new_env();
        let admin = Address::generate(&env);
        let reporter = Address::generate(&env);
        let mut oracles = std::vec::Vec::new();
        let mut addresses = Vec::new(&env);
        for price in prices {
            let address = env.register(TestOracle, ());
            let oracle = TestOracleClient::new(&env, &address);
            oracle.set_price(price, &START);
            oracles.push(oracle);
            addresses.push_back(address);
        }
        let args = (
            &admin,
            &reporter,
            default_params(),
            addresses,
            asset(),
            nav,
            START,
        );
        let client = PriceContractClient::new(&env, &env.register(PriceContract, args));
        Self {
            env,
            client,
            admin,
            reporter,
            oracles,
        }
    }

    /// Moves the ledger to `elapsed` seconds after the first data point.
    pub fn at(&self, elapsed: u64) {
        self.env.ledger().set_timestamp(START + elapsed);
    }

    /// Changes parameters as the admin.
    pub fn tune(&self, change: impl FnOnce(&mut Params)) {
        let mut params = self.client.params();
        change(&mut params);
        self.client.mock_all_auths().set_params(&params);
    }
}

#[track_caller]
pub fn assert_rejected<T: Debug, C: Debug>(outcome: Outcome<T, C>, expected: Error) {
    match outcome {
        Err(Ok(error)) => assert_eq!(error, expected.into()),
        other => panic!("expected {expected:?}, got {other:?}"),
    }
}

/// The host refused the call for lack of a signature, not a contract error.
#[track_caller]
pub fn assert_auth_failure<T: Debug, C: Debug>(outcome: Outcome<T, C>) {
    use soroban_sdk::xdr::{ScErrorCode, ScErrorType};
    match outcome {
        Err(Ok(error)) => {
            assert!(error.is_type(ScErrorType::Context), "{error:?}");
            assert!(error.is_code(ScErrorCode::InvalidAction), "{error:?}");
        }
        other => panic!("expected an authorization failure, got {other:?}"),
    }
}
