//! Tests against the compiled bond, PTSI and price contracts. Build those
//! three first: see "Build and test" in `docs/vault.md`.
//!
//! `Setup` deploys everything with the official value at 1.0850000, the same
//! starting point as the mock in `lib/potosi`.

extern crate std;

mod agent;
mod auth;
mod caps;
mod close;
mod freeze;
mod halted;
mod operations;
mod oracle;
mod price;
mod property;
mod redeem;
mod redeem_from;
mod rounding;
mod sell;
mod sequences;
mod setup;
mod time;
mod ttl;
mod views;
mod wasm;

use oracle::{TestOracle, TestOracleClient};
use setup::*;

use crate::{Error, Position, PositionState, Totals};
