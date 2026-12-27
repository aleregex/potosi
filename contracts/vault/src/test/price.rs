//! What the vault does when the price contract has no price to give.

use std::panic::{catch_unwind, AssertUnwindSafe};

use soroban_sdk::{
    contract, contractimpl, panic_with_error, symbol_short, Address, Bytes, Env, Val,
};

use super::*;

/// One position with debt, which needs a price, and one without.
fn check_blocked(s: &Setup, expected: Error, break_price: impl FnOnce()) {
    let user = s.position(1_000 * UNIT, 100 * UNIT);
    let debt_free = s.position(UNIT, 0);
    break_price();
    for op in [Op::Mint, Op::Pay, Op::Withdraw, Op::Redeem] {
        s.reject(op, &user, 1, expected);
    }
    s.accept(Op::Deposit, &user, 1);
    s.accept(Op::Repay, &user, 100 * UNIT);
    s.accept(Op::Withdraw, &user, 1_000 * UNIT + 1);
    s.accept(Op::Withdraw, &debt_free, UNIT);
}

#[test]
fn price_deviation_blocks_issuance_but_not_repaying() {
    let s = Setup::new();
    check_blocked(&s, Error::PriceDeviation, || s.set_oracles(NAV * 102 / 100));
    let s = Setup::new();
    check_blocked(&s, Error::PriceDeviation, || s.set_oracles(NAV * 98 / 100));
}

#[test]
fn a_deviation_exactly_at_the_maximum_is_accepted() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 0);
    // 0.50% of 1.0850000 is 0.0054250.
    s.set_oracles(NAV - 54_251);
    s.reject(Op::Mint, &user, 1, Error::PriceDeviation);
    s.set_oracles(NAV - 54_250);
    s.accept(Op::Mint, &user, 1);
}

#[test]
fn too_few_oracles_block_issuance_but_not_repaying() {
    // One answers nonsense, one is far out of range: one valid reading left.
    let s = Setup::new();
    check_blocked(&s, Error::NotEnoughOracles, || {
        s.oracles[0].set_price(&0);
        s.oracles[1].set_price(&(2 * NAV));
    });
    // Two stopped updating more than twelve hours ago.
    let s = Setup::new();
    check_blocked(&s, Error::NotEnoughOracles, || {
        s.oracles[0].stall();
        s.oracles[1].stall();
        s.at(12 * HOUR + 1);
    });
}

#[test]
fn a_lower_median_lowers_the_limit_and_a_higher_one_does_not_raise_it() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 0);
    s.set_oracles(NAV + 50_000);
    s.reject(Op::Mint, &user, LIMIT_1000 + 1, Error::AboveLimit);
    // 1.0800000 at 90% is 972.00 for 1,000 bonds.
    s.set_oracles(10_800_000);
    s.reject(Op::Mint, &user, 9_720_000_001, Error::AboveLimit);
    s.accept(Op::Mint, &user, 9_720_000_000);
}

/// One oracle reporting double changes nothing.
#[test]
fn one_oracle_reporting_double_does_not_move_the_limit() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 0);
    s.oracles[0].set_price(&(2 * NAV));
    s.reject(Op::Mint, &user, LIMIT_1000 + 1, Error::AboveLimit);
    s.accept(Op::Mint, &user, LIMIT_1000);
}

/// A price contract that fails in a way the vault does not know.
#[contract]
struct BrokenPrice;

#[contractimpl]
impl BrokenPrice {
    pub fn max_ltv_bps(_env: Env) -> u32 {
        9_000
    }

    pub fn floor_price(_env: Env) -> i128 {
        NAV
    }

    pub fn exit_price(_env: Env) -> i128 {
        NAV
    }

    pub fn mint_price(env: Env) -> i128 {
        panic_with_error!(&env, Error::AboveLimit)
    }
}

#[test]
fn an_unknown_price_failure_reads_as_not_enough_oracles() {
    let s = Setup::deploy(NO_CAPS, |env, (admin, bond, ptsi, _, config)| {
        let broken = env.register(BrokenPrice, ());
        env.register(crate::Vault, (admin, bond, ptsi, &broken, config))
    });
    let user = s.position(UNIT, 0);
    s.reject(Op::Mint, &user, 1, Error::NotEnoughOracles);
    s.reject(Op::Redeem, &user, 1, Error::NotEnoughOracles);
}

/// A price contract from before `exit`, or half of one.
#[contract]
struct OldPrice;

#[contractimpl]
impl OldPrice {
    pub fn floor_price(_env: Env) -> i128 {
        NAV
    }
}

/// The vault could never use it for a redemption, and cannot change it later.
#[test]
#[should_panic(expected = "Error(Contract, #303)")]
fn a_price_contract_without_an_exit_price_is_refused() {
    Setup::deploy(NO_CAPS, |env, (admin, bond, ptsi, _, config)| {
        let old = env.register(OldPrice, ());
        env.register(crate::Vault, (admin, bond, ptsi, &old, config))
    });
}

#[test]
#[should_panic(expected = "Error(Contract, #303)")]
fn a_contract_that_is_not_a_price_contract_is_refused() {
    Setup::deploy(NO_CAPS, |env, (admin, bond, ptsi, _, config)| {
        env.register(crate::Vault, (admin, bond, ptsi, bond, config))
    });
}

/// A price contract that calls the vault back while it is being asked.
#[contract]
struct ReentrantPrice;

#[contractimpl]
impl ReentrantPrice {
    pub fn aim(env: Env, vault: Address) {
        env.storage()
            .instance()
            .set(&symbol_short!("vault"), &vault);
    }

    pub fn max_ltv_bps(_env: Env) -> u32 {
        9_000
    }

    pub fn floor_price(_env: Env) -> i128 {
        NAV
    }

    pub fn exit_price(_env: Env) -> i128 {
        NAV
    }

    /// Would answer a normal price if the host let the call back through.
    pub fn mint_price(env: Env) -> i128 {
        let store = env.storage().instance();
        if let Some(vault) = store.get::<_, Address>(&symbol_short!("vault")) {
            crate::VaultClient::new(&env, &vault).totals();
        }
        NAV
    }
}

#[test]
fn nothing_can_call_the_vault_back_during_an_operation() {
    let s = Setup::deploy(NO_CAPS, |env, (admin, bond, ptsi, _, config)| {
        let hostile = env.register(ReentrantPrice, ());
        env.register(crate::Vault, (admin, bond, ptsi, &hostile, config))
    });
    let user = s.position(UNIT, 0);
    s.accept(Op::Mint, &user, 1);
    let hostile = s.vault.contracts().price;
    ReentrantPriceClient::new(&s.env, &hostile).aim(&s.vault.address);
    // Even a read is refused, so the price call fails.
    s.reject(Op::Mint, &user, 1, Error::NotEnoughOracles);
}

/// A source that never stops working when it is asked for its price.
#[contract]
struct EndlessOracle;

#[contractimpl]
impl EndlessOracle {
    pub fn decimals(_env: Env) -> u32 {
        7
    }

    pub fn lastprice(env: Env, _asset: Val) -> Val {
        let mut bytes = Bytes::from_array(&env, &[7; 1_024]);
        loop {
            bytes = env.crypto().sha256(&bytes).into();
        }
    }
}

/// Known limit (docs/security.md#s-4): with one source silent, the lower of the
/// two left is the median, so one that reports 4% low stops all of this. With the
/// third one back it is outvoted.
#[test]
fn with_one_source_silent_a_low_one_stops_what_needs_a_price() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 100 * UNIT);
    let caller = s.user(0);
    s.fund_reserve(100 * UNIT);
    s.oracles[0].stall();
    // A second past the oldest reading that counts.
    s.at(12 * HOUR + 1);
    s.oracles[1].set_price(&(NAV * 96 / 100));
    for op in [Op::Mint, Op::Pay, Op::Sell, Op::Withdraw] {
        s.reject(op, &user, UNIT, Error::PriceDeviation);
    }
    s.reject_close(&caller, &user, Error::PriceDeviation);
    // A redemption takes the higher of the two, so only a high one stops it.
    s.accept(Op::Redeem, &user, UNIT);
    s.oracles[1].set_price(&(NAV * 104 / 100));
    s.reject(Op::Redeem, &user, UNIT, Error::PriceDeviation);
    s.accept(Op::Mint, &user, UNIT);
    s.oracles[1].set_price(&(NAV * 96 / 100));
    s.oracles[0].set_price(&NAV);
    s.accept(Op::Mint, &user, UNIT);
    assert_eq!(s.close(&caller, &user), Ok(()));
}

fn add_endless_source(s: &Setup) {
    let mut sources = s.price.oracles();
    sources.set(2, s.env.register(EndlessOracle, ()));
    s.force_rules(|rules| rules.oracles = sources);
}

/// Known limit (docs/security.md#s-4): no `try_` call survives running out of
/// budget, so a source like that ends every call that needs a price, with two
/// honest ones beside it.
#[test]
fn one_source_that_uses_up_the_budget_stops_what_needs_a_price() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 100 * UNIT);
    s.fund_reserve(100 * UNIT);
    let holder = s.holder(UNIT);
    add_endless_source(&s);
    // None when the host ended the call. Any limit will do: the source uses all
    // there is.
    let limited = |op: Op, amount: i128| {
        let mut budget = s.env.cost_estimate().budget();
        budget.reset_limits(100_000_000, 40_000_000);
        catch_unwind(AssertUnwindSafe(|| s.run(op, &user, amount))).ok()
    };
    for op in [Op::Mint, Op::Pay, Op::Sell, Op::Withdraw, Op::Redeem] {
        assert_eq!(limited(op, UNIT), None, "{op:?}");
    }
    // Whoever has PTSI can leave, and whoever pays everything back.
    let mut budget = s.env.cost_estimate().budget();
    budget.reset_limits(100_000_000, 40_000_000);
    // The calls the host cut short left half-recorded signatures behind.
    s.env.mock_all_auths();
    assert_eq!(s.exit(&holder, UNIT, None), Ok(()));
    assert_eq!(limited(Op::Repay, 100 * UNIT), Some(Ok(())));
    assert_eq!(limited(Op::Withdraw, 1_000 * UNIT), Some(Ok(())));
}

/// The same source stops `close` too: the line is measured with the same price.
#[test]
fn one_source_that_uses_up_the_budget_stops_closing() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 100 * UNIT);
    let caller = s.user(0);
    assert_eq!(s.close(&caller, &user), Ok(()));
    add_endless_source(&s);
    let mut budget = s.env.cost_estimate().budget();
    budget.reset_limits(100_000_000, 40_000_000);
    let closed = catch_unwind(AssertUnwindSafe(|| s.close(&caller, &user)));
    assert!(closed.is_err(), "{closed:?}");
}
