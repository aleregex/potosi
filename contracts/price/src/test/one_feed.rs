//! A bond that one source quotes: the official value and that source, for less
//! and inside tighter bounds (`docs/parameters.md`).

use super::*;
use proptest::prelude::*;
use soroban_sdk::vec;

/// `ONE_FEED_PARAMS` of `lib/potosi/params.ts`.
fn one_feed_params() -> Params {
    Params {
        ltv_fresh_bps: 7_000,
        ltv_aged_bps: 6_000,
        min_oracles: 1,
        max_nav_jump_bps: 50,
        ..default_params()
    }
}

/// The contract as it would be deployed for such a bond: the constructor checks
/// the set, and nothing is forced past it.
struct One {
    env: Env,
    client: PriceContractClient<'static>,
    source: TestOracleClient<'static>,
}

impl One {
    fn new() -> Self {
        let env = new_env();
        let address = env.register(TestOracle, ());
        let source = TestOracleClient::new(&env, &address);
        source.set_price(&ONE, &START);
        let someone = Address::generate(&env);
        let oracles = vec![&env, address];
        let args = (
            &someone,
            &someone,
            one_feed_params(),
            oracles,
            asset(),
            ONE,
            START,
        );
        let client = PriceContractClient::new(&env, &env.register(PriceContract, args));
        Self {
            env,
            client,
            source,
        }
    }

    fn at(&self, elapsed: u64) {
        self.env.ledger().set_timestamp(START + elapsed);
    }
}

#[test]
fn one_source_that_agrees_gives_both_prices() {
    let s = One::new();
    s.source.set_price(&9_960_000, &START);
    assert_eq!(s.client.mint_price(), 9_960_000);
    assert_eq!(s.client.redeem_price(), ONE);
    s.source.set_price(&10_040_000, &START);
    assert_eq!(s.client.mint_price(), ONE);
    assert_eq!(s.client.redeem_price(), 10_040_000);
}

/// Alone, the source moves a price by 0.50% and stops everything past that.
#[test]
fn the_source_alone_moves_a_price_by_the_band_and_no_more() {
    let s = One::new();
    s.source.set_price(&9_950_000, &START);
    assert_eq!(s.client.mint_price(), 9_950_000);
    s.source.set_price(&10_050_000, &START);
    assert_eq!(s.client.redeem_price(), 10_050_000);
    for price in [9_949_999, 10_050_001] {
        s.source.set_price(&price, &START);
        assert_rejected(s.client.try_mint_price(), Error::PriceDeviation);
        assert_rejected(s.client.try_redeem_price(), Error::PriceDeviation);
    }
}

/// No second source fills in, and what asks no source goes on.
#[test]
fn a_silent_source_stops_the_prices_and_not_the_way_out() {
    let s = One::new();
    s.at(MAX_AGE);
    assert_eq!(s.client.mint_price(), ONE);
    s.at(MAX_AGE + 1);
    assert_rejected(s.client.try_mint_price(), Error::NotEnoughOracles);
    assert_rejected(s.client.try_redeem_price(), Error::NotEnoughOracles);
    assert_eq!(s.client.floor_price(), ONE);
    assert!(s.client.exit_price() > ONE);
}

#[test]
fn the_limit_falls_from_70_to_60_and_then_to_nothing() {
    let s = One::new();
    for (age, limit) in [
        (0, 7_000),
        (12 * HOUR, 7_000),
        (12 * HOUR + 1, 6_999),
        (42 * HOUR, 6_500),
        (72 * HOUR, 6_000),
        (96 * HOUR, 6_000),
        (96 * HOUR + 1, 0),
    ] {
        s.at(age);
        assert_eq!(s.client.max_ltv_bps(), limit, "at {age}");
    }
}

/// A second source would be one that may disagree with nobody noticing.
#[test]
fn the_list_holds_that_source_and_no_other() {
    let s = One::new();
    let mut rules = Rules {
        params: one_feed_params(),
        reporter: s.client.reporter(),
        oracles: s.client.oracles(),
        asset: asset(),
    };
    s.client.mock_all_auths().propose_rules(&rules);
    rules.oracles.push_back(silent_oracle(&s.env));
    let outcome = s.client.mock_all_auths().try_propose_rules(&rules);
    assert_rejected(outcome, Error::InvalidOracles);
    rules.oracles = vec![&s.env];
    let outcome = s.client.mock_all_auths().try_propose_rules(&rules);
    assert_rejected(outcome, Error::InvalidOracles);
}

/// A bond that loses one of its feeds can go on with the other: five days
/// later, and for less.
#[test]
fn a_bond_with_two_sources_can_go_on_with_one() {
    let s = Setup::new();
    let mut rules = s.rules();
    rules.oracles = rules.oracles.slice(..1);
    rules.params = one_feed_params();
    s.client.mock_all_auths().propose_rules(&rules);
    s.at(DELAY - 1);
    assert_eq!(s.client.params(), default_params());
    s.at(DELAY);
    assert_eq!(s.client.params(), one_feed_params());
    s.oracles[0].set_price(&ONE, &(START + DELAY));
    assert_eq!(s.client.mint_price(), ONE);
}

/// The days that whoever holds the reporter's key and every source needs before
/// a new loan is worth more than its bonds, each day at the most the contract
/// takes. The bond is really worth `ONE` all along.
fn days_to_borrow_too_much(
    client: &PriceContractClient,
    env: &Env,
    sources: &[TestOracleClient],
) -> u64 {
    let params = client.params();
    let limit = i128::from(params.ltv_fresh_bps);
    for day in 1.. {
        let now = START + day * DAY;
        env.ledger().set_timestamp(now);
        let last = client.last_report().nav;
        let highest = last * (10_000 + i128::from(params.max_nav_jump_bps)) / 10_000;
        let refused = client.mock_all_auths().try_report_nav(&(highest + 1), &now);
        assert_rejected(refused, Error::InvalidReport);
        client.mock_all_auths().report_nav(&highest, &now);
        for source in sources {
            source.set_price(&highest, &now);
        }
        if client.mint_price() * limit > ONE * 10_000 {
            return day;
        }
    }
    unreachable!()
}

#[test]
fn both_keys_need_72_days_to_borrow_more_than_the_bonds_are_worth() {
    let s = One::new();
    let one = days_to_borrow_too_much(&s.client, &s.env, std::slice::from_ref(&s.source));
    let s = Setup::new();
    let two = days_to_borrow_too_much(&s.client, &s.env, &s.oracles);
    assert_eq!((one, two), (72, 11));
}

proptest! {
    #![proptest_config(ProptestConfig {
        failure_persistence: None,
        ..ProptestConfig::with_cases(512)
    })]

    /// Whatever the source answers, at any age of both numbers: a price comes
    /// only from a recent reading within 0.50%, lends at most the official
    /// value, charges at least it, and the limit is never above 70%.
    #[test]
    fn whatever_the_source_says_the_prices_stay_on_the_vaults_side(
        price in prop_oneof![
            12 => 9_940_000i128..=10_070_000,
            2 => 1i128..=2 * ONE,
            1 => any::<i128>(),
        ],
        age in prop_oneof![4 => 0..=MAX_AGE, 1 => 0..=2 * MAX_AGE],
        elapsed in 0..30 * DAY,
    ) {
        let s = One::new();
        s.at(elapsed);
        s.source.set_price(&price, &(START + elapsed - age));
        let accrued = s.client.nav_accrued();
        let recent = age <= MAX_AGE;
        let near = price > 0 && price < 2 * accrued
            && (price - accrued).abs() * 10_000 <= accrued * 50;
        prop_assert!(s.client.max_ltv_bps() <= 7_000);
        prop_assert_eq!(s.client.try_mint_price().is_ok(), recent && near);
        prop_assert_eq!(s.client.try_redeem_price().is_ok(), recent && near);
        if recent && near {
            prop_assert_eq!(s.client.mint_price(), price.min(accrued));
            prop_assert_eq!(s.client.redeem_price(), price.max(accrued));
            prop_assert!(s.client.exit_price() >= s.client.redeem_price());
        }
    }
}
