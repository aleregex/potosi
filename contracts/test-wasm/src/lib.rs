//! Compiled contracts for the tests of the other crates.
//!
//! `build.rs` compiles the contract of every enabled feature to Wasm. Each one
//! gets a module here with its bytes in `WASM` and its `Client`. For tests only:
//! what is deployed comes from `stellar contract build`.
#![no_std]
#![allow(clippy::too_many_arguments)] // the price contract's constructor

include!(concat!(env!("OUT_DIR"), "/contracts.rs"));
