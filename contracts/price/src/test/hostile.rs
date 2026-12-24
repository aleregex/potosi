//! One lying oracle next to two honest ones, at 9_990_000 and 10_020_000.
//! Without the liar the lower of the two honest prices must come out.

use super::oracles::{malformed_oracle::MalformedOracle, not_an_oracle::NotAnOracle, test_oracle};
use super::*;
use soroban_sdk::{map, vec, IntoVal, Val};
use test_oracle::Mode;

const LOW: i128 = 9_990_000;
const HIGH: i128 = 10_020_000;

#[track_caller]
fn assert_liar_ignored(lie: impl FnOnce(&TestOracleClient)) {
    let s = Setup::with_prices(&[LOW, ONE, HIGH]);
    lie(&s.oracles[1]);
    assert_eq!(s.client.oracle_median(), LOW);
    assert_eq!(s.client.mint_price(), LOW);
}

#[test]
fn ignores_zero() {
    assert_liar_ignored(|o| o.set_price(&0, &START));
}

#[test]
fn ignores_negative_prices() {
    assert_liar_ignored(|o| o.set_price(&-ONE, &START));
    assert_liar_ignored(|o| o.set_price(&i128::MIN, &START));
}

#[test]
fn ignores_huge_prices() {
    assert_liar_ignored(|o| o.set_price(&i128::MAX, &START));
    assert_liar_ignored(|o| o.set_price(&(i128::MAX / 10_000), &START));
}

#[test]
fn ignores_huge_and_negative_prices_that_overflow_when_rescaled() {
    for price in [i128::MAX, i128::MIN] {
        assert_liar_ignored(|o| {
            o.set_decimals(&0);
            o.set_price(&price, &START);
        });
    }
}

#[test]
fn ignores_the_largest_possible_time() {
    assert_liar_ignored(|o| o.set_price(&ONE, &u64::MAX));
}

#[test]
fn ignores_none() {
    assert_liar_ignored(|o| o.set_mode(&Mode::NoData));
}

#[test]
fn ignores_a_panic_in_lastprice() {
    assert_liar_ignored(|o| o.set_mode(&Mode::PanicOnPrice));
}

#[test]
fn ignores_a_panic_in_decimals() {
    assert_liar_ignored(|o| o.set_mode(&Mode::PanicOnDecimals));
}

#[test]
fn ignores_a_price_that_does_not_match_its_decimals() {
    // 1.00 with 2 decimals, announced as 7 decimals.
    assert_liar_ignored(|o| o.set_price(&100, &START));
    // 1.0000000 announced as 14 decimals.
    assert_liar_ignored(|o| o.set_decimals(&14));
}

#[test]
fn ignores_absurd_decimals() {
    for decimals in [45, 46, u32::MAX] {
        assert_liar_ignored(|o| {
            o.set_decimals(&decimals);
            o.set_price(&i128::MAX, &START);
        });
    }
}

#[test]
fn rescales_an_honest_source_with_2_decimals() {
    let s = Setup::with_prices(&[LOW, 100, HIGH]);
    s.oracles[1].set_decimals(&2);
    assert_eq!(s.client.oracle_median(), ONE);
}

#[test]
fn rescales_an_honest_source_with_14_decimals_rounding_down() {
    let s = Setup::with_prices(&[LOW, 100_000_019_999_999, HIGH]);
    s.oracles[1].set_decimals(&14);
    assert_eq!(s.client.oracle_median(), 10_000_001);
}

#[test]
fn two_liars_stop_minting_but_not_accrual() {
    let s = Setup::with_prices(&[ONE, i128::MAX, ONE]);
    s.oracles[2].set_mode(&Mode::PanicOnPrice);
    assert_rejected(s.client.try_mint_price(), Error::NotEnoughOracles);
    assert_eq!(s.client.nav_accrued(), ONE);
}

/// Points the contract at two honest oracles and `extra`.
fn with_extra_oracle(extra: impl FnOnce(&Env) -> Address) -> Setup {
    let s = Setup::with_prices(&[LOW, HIGH]);
    let mut oracles = s.client.oracles();
    oracles.push_back(extra(&s.env));
    s.client.mock_all_auths().set_oracles(&oracles, &asset());
    s
}

#[test]
fn ignores_a_contract_without_the_oracle_functions() {
    let s = with_extra_oracle(|env| env.register(NotAnOracle, ()));
    assert_eq!(s.client.mint_price(), LOW);
}

#[test]
fn ignores_itself_as_an_oracle() {
    let s = Setup::with_prices(&[LOW, HIGH]);
    let mut oracles = s.client.oracles();
    oracles.push_back(s.client.address.clone());
    s.client.mock_all_auths().set_oracles(&oracles, &asset());
    assert_eq!(s.client.mint_price(), LOW);
}

/// Replies that are not a SEP-40 `PriceData`.
fn malformed_replies(env: &Env) -> std::vec::Vec<Val> {
    let price = symbol_short!("price");
    let time = symbol_short!("timestamp");
    let one: Val = ONE.into_val(env);
    let start: Val = START.into_val(env);
    std::vec![
        7u32.into(),
        price.to_val(),
        vec![env, ONE].to_val(),
        map![env, (price.clone(), one)].to_val(),
        map![env, (time.clone(), start)].to_val(),
        map![env, (price.clone(), start), (time.clone(), start)].to_val(),
        map![env, (price, one), (time, one)].to_val(),
        // Keys that are not symbols: decoding this into a struct traps in Wasm.
        map![env, (1u32, one), (2u32, start)].to_val(),
    ]
}

#[test]
fn ignores_malformed_replies() {
    for i in 0..malformed_replies(&new_env()).len() {
        let s = with_extra_oracle(|env| {
            let reply = malformed_replies(env)[i];
            env.register(MalformedOracle, (reply,))
        });
        assert_eq!(s.client.mint_price(), LOW, "reply {i}");
    }
}

/// Same check against the compiled contract, where decoding errors behave
/// differently. Run `stellar contract build` first, then
/// `cargo test -- --ignored`.
#[test]
#[ignore = "needs the Wasm file from `stellar contract build`"]
fn wasm_build_ignores_malformed_replies_and_panics() {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/target/wasm32v1-none/release/potosi_price.wasm"
    );
    let wasm = std::fs::read(path).unwrap();
    for i in 0..malformed_replies(&new_env()).len() {
        let s = with_extra_oracle(|env| {
            let reply = malformed_replies(env)[i];
            env.register(MalformedOracle, (reply,))
        });
        let mut oracles = s.client.oracles();
        let panicking = TestOracleClient::new(&s.env, &s.env.register(TestOracle, ()));
        panicking.set_mode(&Mode::PanicOnPrice);
        oracles.push_back(panicking.address);
        let args = (
            &s.admin,
            &s.reporter,
            default_params(),
            oracles,
            asset(),
            ONE,
            START,
        );
        let address = s.env.register(wasm.as_slice(), args);
        let client = PriceContractClient::new(&s.env, &address);
        assert_eq!(client.mint_price(), LOW, "reply {i}");
    }
}
