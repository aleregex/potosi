//! Tests against the compiled bond, PTSI and price contracts, which
//! `contracts/test-wasm` builds.
//!
//! `Setup` deploys everything with the official value at 1.0850000, the same
//! starting point as the mock in `lib/potosi`.

extern crate std;

mod admin;
mod agent;
mod asset;
mod auth;
mod caps;
mod close;
mod february;
mod freeze;
mod halted;
mod one_feed;
mod operations;
mod oracle;
mod price;
mod property;
mod redeem;
mod redeem_from;
mod report_limits;
mod rounding;
mod sell;
mod sequences;
mod settle;
mod setup;
mod time;
mod ttl;
mod views;
mod wasm;

use oracle::{TestOracle, TestOracleClient};
use setup::*;

use crate::{Error, Position, PositionState, Totals};
