//! Tests against the compiled bond and price contracts, which
//! `contracts/test-wasm` builds. The test USDC is a second bond contract, as on
//! testnet. The official value starts at 1.0850000, like the mock's.

extern crate std;

use potosi_test_wasm::{bond, price};
use proptest::{prelude::*, test_runner::TestRunner};
use soroban_sdk::{
    symbol_short,
    testutils::{
        storage::Instance as _, Address as _, EnvTestConfig, Events as _, Ledger as _, MockAuth,
        MockAuthInvoke,
    },
    vec,
    xdr::{ScErrorCode, ScErrorType},
    Address, Env, Event as _, IntoVal, String, Symbol, Val, Vec,
};

use crate::{Bought, Desk, DeskClient, Error, Quote, Setup};

const HOUR: u64 = 3_600;
const DAY: u64 = 24 * HOUR;
const UNIT: i128 = 10_000_000;
const NAV: i128 = 10_850_000;
const START: u64 = 1_800_000_000;
/// The age at which the price contract of these tests stops counting its value.
const PAUSE: u64 = 96 * HOUR;
const STOCK: i128 = 50_000 * UNIT;

type Outcome<T> = Result<T, soroban_sdk::Error>;

struct Scene {
    env: Env,
    admin: Address,
    bond: bond::Client<'static>,
    usdc: bond::Client<'static>,
    price: price::Client<'static>,
    desk: DeskClient<'static>,
}

fn token(env: &Env, issuer: &Address, symbol: &str) -> Address {
    let name = String::from_str(env, symbol);
    let args = (issuer, name.clone(), name, false, true, 10_000 * UNIT);
    env.register(bond::WASM, args)
}

fn params() -> price::Params {
    price::Params {
        ltv_fresh_bps: 9_000,
        ltv_aged_bps: 8_000,
        fresh_secs: 12 * HOUR,
        aged_secs: 72 * HOUR,
        pause_secs: PAUSE,
        max_deviation_bps: 50,
        accrual_rate_per_day: 800,
        accrual_cap_secs: 7 * DAY,
        oracle_max_age_secs: 12 * HOUR,
        oracle_range_bps: 500,
        min_oracles: 2,
        max_nav_jump_bps: 100,
        min_report_gap_secs: HOUR,
    }
}

impl Scene {
    fn new() -> Self {
        Self::at(NAV)
    }

    fn at(nav: i128) -> Self {
        let env = Env::new_with_config(EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        env.ledger().set_timestamp(START);
        env.mock_all_auths();
        let admin = Address::generate(&env);
        let bond = token(&env, &admin, "TBOND");
        let usdc = token(&env, &admin, "TUSDC");
        // The desk never asks the price sources, so any two contracts will do.
        let sources = vec![&env, bond.clone(), usdc.clone()];
        let asset = price::Asset::Other(symbol_short!("BOND"));
        let args = (&admin, &admin, params(), sources, asset, nav, START);
        let price = env.register(price::WASM, args);
        let desk = env.register(Desk, (&admin, &bond, &usdc, &price));
        let scene = Self {
            bond: bond::Client::new(&env, &bond),
            usdc: bond::Client::new(&env, &usdc),
            price: price::Client::new(&env, &price),
            desk: DeskClient::new(&env, &desk),
            admin,
            env,
        };
        scene.bond.mint(&scene.admin, &STOCK);
        scene.desk.top_up(&STOCK);
        scene
    }

    fn buyer(&self, usdc: i128) -> Address {
        let buyer = Address::generate(&self.env);
        self.usdc.mint(&buyer, &usdc);
        buyer
    }

    /// Calls the desk and returns the error exactly as the host reports it.
    fn call<T: soroban_sdk::TryFromVal<Env, Val>>(&self, name: &str, args: Vec<Val>) -> Outcome<T> {
        let name = Symbol::new(&self.env, name);
        let desk = &self.desk.address;
        match self
            .env
            .try_invoke_contract::<T, soroban_sdk::Error>(desk, &name, args)
        {
            Ok(Ok(value)) => Ok(value),
            Ok(Err(_)) => panic!("{name:?} answered something else"),
            Err(Ok(error)) => Err(error),
            Err(Err(error)) => panic!("{name:?} ended without an error of its own: {error:?}"),
        }
    }

    fn buy(&self, buyer: &Address, usdc: i128, least: i128) -> Outcome<i128> {
        self.call("buy", (buyer, usdc, least).into_val(&self.env))
    }

    /// Bonds and USDC of an account.
    fn holds(&self, who: &Address) -> (i128, i128) {
        (self.bond.balance(who), self.usdc.balance(who))
    }

    /// The purchase fails with exactly `expected`, and nothing moves.
    #[track_caller]
    fn reject(&self, buyer: &Address, usdc: i128, least: i128, expected: Error) {
        let before = (self.holds(buyer), self.holds(&self.desk.address));
        assert_eq!(self.buy(buyer, usdc, least), Err(expected.into()));
        let after = (self.holds(buyer), self.holds(&self.desk.address));
        assert_eq!(after, before);
    }

    /// The next call carries one signature: `who` approving this call of the
    /// desk and, inside it, one transfer of `token`.
    fn sign(&self, who: &Address, name: &str, args: Vec<Val>, inside: (&Address, Vec<Val>)) {
        let nested = [MockAuthInvoke {
            contract: inside.0,
            fn_name: "transfer",
            args: inside.1,
            sub_invokes: &[],
        }];
        self.env.mock_auths(&[MockAuth {
            address: who,
            invoke: &MockAuthInvoke {
                contract: &self.desk.address,
                fn_name: name,
                args,
                sub_invokes: &nested,
            },
        }]);
    }
}

/// What the host answers when a signature is missing.
fn unauthorized<T>() -> Outcome<T> {
    let (kind, code) = (ScErrorType::Context, ScErrorCode::InvalidAction);
    Err(soroban_sdk::Error::from_type_and_code(kind, code))
}

#[test]
fn usdc_buys_bonds_at_the_official_value() {
    let s = Scene::new();
    let buyer = s.buyer(1_000 * UNIT);
    // 1,000 / 1.085 = 921.65898617..., rounded down.
    let bonds = 9_216_589_861;
    let expected = Quote { bonds, price: NAV };
    assert_eq!(s.desk.quote(&(1_000 * UNIT)), expected);
    assert_eq!(s.buy(&buyer, 1_000 * UNIT, bonds), Ok(bonds));
    let event = Bought {
        buyer: buyer.clone(),
        usdc: 1_000 * UNIT,
        bonds,
        price: NAV,
    };
    let desk = &s.desk.address;
    let events = s.env.events().all().filter_by_contract(desk);
    assert_eq!(events, [event.to_xdr(&s.env, desk)]);
    assert_eq!(s.holds(&buyer), (bonds, 0));
    assert_eq!(s.holds(desk), (STOCK - bonds, 1_000 * UNIT));
}

#[test]
fn the_value_grows_as_the_price_contract_says() {
    let s = Scene::new();
    s.env.ledger().set_timestamp(START + 2 * DAY);
    let price = s.price.nav_accrued();
    assert!(price > NAV);
    let quote = s.desk.quote(&(1_000 * UNIT));
    assert_eq!(quote.price, price);
    assert_eq!(quote.bonds, 1_000 * UNIT * UNIT / price);
}

#[test]
fn a_fraction_that_cannot_be_paid_stays_with_the_desk() {
    // At 3 dollars a bond, 10 units of USDC pay for 3.33 units of bond.
    let s = Scene::at(3 * UNIT);
    let buyer = s.buyer(10);
    assert_eq!(s.buy(&buyer, 10, 0), Ok(3));
    assert_eq!(s.holds(&buyer), (3, 0));
    assert_eq!(s.holds(&s.desk.address), (STOCK - 3, 10));
}

#[test]
fn an_amount_that_is_not_one_is_refused() {
    let s = Scene::at(3 * UNIT);
    let buyer = s.buyer(UNIT);
    for amount in [0, -1, i128::MIN] {
        s.reject(&buyer, amount, 0, Error::InvalidAmount);
    }
    // Two units are less than a unit of bond costs, and three are not.
    s.reject(&buyer, 2, 0, Error::AmountTooSmall);
    assert_eq!(s.buy(&buyer, 3, 0), Ok(1));
    s.reject(&buyer, i128::MAX, 0, Error::MathOverflow);
}

#[test]
fn a_buyer_without_the_usdc_is_refused() {
    let s = Scene::new();
    let buyer = s.buyer(100 * UNIT);
    s.reject(&buyer, 100 * UNIT + 1, 0, Error::InsufficientBalance);
    assert!(s.buy(&buyer, 100 * UNIT, 0).is_ok());
}

#[test]
fn fewer_bonds_than_asked_for_is_refused() {
    let s = Scene::new();
    let buyer = s.buyer(200 * UNIT);
    let bonds = s.desk.quote(&(100 * UNIT)).bonds;
    s.reject(&buyer, 100 * UNIT, bonds + 1, Error::BelowMinimum);
    assert_eq!(s.buy(&buyer, 100 * UNIT, bonds), Ok(bonds));
    // The value grew between the look and the purchase.
    s.env.ledger().set_timestamp(START + DAY);
    s.reject(&buyer, 100 * UNIT, bonds, Error::BelowMinimum);
}

#[test]
fn a_desk_with_too_few_bonds_sells_none() {
    let s = Scene::new();
    s.desk.withdraw_bonds(&(STOCK - 10 * UNIT));
    let buyer = s.buyer(1_000 * UNIT);
    // Ten bonds cost 10.85, and the next unit of USDC pays for a bit more.
    s.reject(&buyer, 10 * NAV + 2, 0, Error::DeskShort);
    let refusal = s.call::<Quote>("quote", (10 * NAV + 2,).into_val(&s.env));
    assert_eq!(refusal, Err(Error::DeskShort.into()));
    assert_eq!(s.buy(&buyer, 10 * NAV, 0), Ok(10 * UNIT));
    assert_eq!(s.bond.balance(&s.desk.address), 0);
}

#[test]
fn a_value_the_price_contract_no_longer_counts_sells_nothing() {
    let s = Scene::new();
    let buyer = s.buyer(200 * UNIT);
    s.env.ledger().set_timestamp(START + PAUSE);
    assert!(s.buy(&buyer, 100 * UNIT, 0).is_ok());
    s.env.ledger().set_timestamp(START + PAUSE + 1);
    s.reject(&buyer, 100 * UNIT, 0, Error::StalePrice);
    // A new report opens it again.
    s.price.report_nav(&NAV, &(START + PAUSE + 1));
    assert!(s.buy(&buyer, 100 * UNIT, 0).is_ok());
}

#[test]
fn a_frozen_buyer_gets_nothing_and_pays_nothing() {
    let s = Scene::new();
    let buyer = s.buyer(100 * UNIT);
    s.bond.freeze(&buyer);
    let before = s.holds(&buyer);
    // The bond's own refusal: AccountFrozen.
    let frozen = soroban_sdk::Error::from_contract_error(200);
    assert_eq!(s.buy(&buyer, 100 * UNIT, 0), Err(frozen));
    assert_eq!(s.holds(&buyer), before);
}

/// Unsigned, signed by the admin or by a stranger, and signed for another
/// amount: refused. Signed by the buyer: accepted, with no other signature.
#[test]
fn a_purchase_needs_exactly_the_buyers_signature() {
    let s = Scene::new();
    let buyer = s.buyer(100 * UNIT);
    let before = s.holds(&buyer);
    let args = || (&buyer, 50 * UNIT, 0i128).into_val(&s.env);
    let payment = || (&buyer, &s.desk.address, 50 * UNIT).into_val(&s.env);
    let usdc = &s.usdc.address;

    s.env.set_auths(&[]);
    assert_eq!(s.buy(&buyer, 50 * UNIT, 0), unauthorized());
    for other in [&s.admin, &Address::generate(&s.env)] {
        s.sign(other, "buy", args(), (usdc, payment()));
        assert_eq!(s.buy(&buyer, 50 * UNIT, 0), unauthorized());
    }
    s.sign(&buyer, "buy", args(), (usdc, payment()));
    assert_eq!(s.buy(&buyer, 50 * UNIT + 1, 0), unauthorized());
    assert_eq!(s.holds(&buyer), before);
    s.sign(&buyer, "buy", args(), (usdc, payment()));
    assert!(s.buy(&buyer, 50 * UNIT, 0).is_ok());
}

#[test]
fn only_the_admin_moves_the_stock_and_only_to_themself() {
    let s = Scene::new();
    let buyer = s.buyer(100 * UNIT);
    s.buy(&buyer, 100 * UNIT, 0).unwrap();
    let desk = &s.desk.address;
    let one: Vec<Val> = (UNIT,).into_val(&s.env);
    let calls = ["top_up", "withdraw_bonds", "withdraw_usdc"];

    let stock = s.holds(desk);
    for name in calls {
        s.env.set_auths(&[]);
        assert_eq!(s.call::<()>(name, one.clone()), unauthorized());
        let out: Vec<Val> = (desk, &buyer, UNIT).into_val(&s.env);
        s.sign(&buyer, name, one.clone(), (&s.bond.address, out));
        assert_eq!(s.call::<()>(name, one.clone()), unauthorized());
    }
    assert_eq!(s.holds(desk), stock);

    s.env.mock_all_auths();
    let (bonds, usdc) = s.holds(&s.admin);
    s.desk.withdraw_bonds(&(3 * UNIT));
    s.desk.withdraw_usdc(&(2 * UNIT));
    s.desk.top_up(&UNIT);
    assert_eq!(s.holds(&s.admin), (bonds + 2 * UNIT, usdc + 2 * UNIT));
    assert_eq!(s.holds(desk), (stock.0 - 2 * UNIT, stock.1 - 2 * UNIT));

    for name in calls {
        for amount in [0i128, -1] {
            let outcome = s.call::<()>(name, (amount,).into_val(&s.env));
            assert_eq!(outcome, Err(Error::InvalidAmount.into()), "{name}");
        }
    }
    // More than there is: the token's own refusal.
    assert!(s.desk.try_withdraw_bonds(&(STOCK + 1)).is_err());
}

#[test]
fn the_setup_is_told_and_a_wrong_one_is_refused() {
    let s = Scene::new();
    let setup = Setup {
        admin: s.admin.clone(),
        bond: s.bond.address.clone(),
        usdc: s.usdc.address.clone(),
        price: s.price.address.clone(),
    };
    assert_eq!(s.desk.setup(), setup);
    let same_token = std::panic::catch_unwind(|| {
        let s = Scene::new();
        let (bond, price) = (&s.bond.address, &s.price.address);
        s.env.register(Desk, (&s.admin, bond, bond, price))
    });
    assert!(same_token.is_err());
}

#[test]
fn a_purchase_keeps_the_desk_for_thirty_days() {
    let s = Scene::new();
    let buyer = s.buyer(100 * UNIT);
    let left = || {
        s.env
            .as_contract(&s.desk.address, || s.env.storage().instance().get_ttl())
    };
    assert_eq!(left(), 518_400);
    let sequence = s.env.ledger().sequence();
    s.env.ledger().set_sequence_number(sequence + 400_000);
    assert_eq!(left(), 118_400);
    s.buy(&buyer, 100 * UNIT, 0).unwrap();
    assert_eq!(left(), 518_400);
}

/// The desk never gives more bonds than the USDC it was paid is worth, and
/// keeps less than the smallest part of a bond.
#[test]
fn no_purchase_gives_more_than_was_paid() {
    let mut runner = TestRunner::new(ProptestConfig {
        cases: 300,
        failure_persistence: None,
        ..ProptestConfig::default()
    });
    let cases = (UNIT / 2..5 * UNIT, 1i128..40_000 * UNIT, 0..=PAUSE);
    runner
        .run(&cases, |(nav, usdc, age)| {
            let s = Scene::at(nav);
            s.env.ledger().set_timestamp(START + age);
            let price = s.price.nav_accrued();
            let buyer = s.buyer(usdc);
            let before = s.holds(&s.desk.address);
            match s.buy(&buyer, usdc, 0) {
                Ok(bonds) => {
                    prop_assert!(bonds > 0);
                    prop_assert!(bonds * price <= usdc * UNIT);
                    prop_assert!((bonds + 1) * price > usdc * UNIT);
                    prop_assert_eq!(s.holds(&buyer), (bonds, 0));
                    let desk = s.holds(&s.desk.address);
                    prop_assert_eq!(desk, (before.0 - bonds, before.1 + usdc));
                }
                Err(error) if error == Error::AmountTooSmall.into() => {
                    prop_assert!(usdc * UNIT < price);
                }
                Err(error) => {
                    prop_assert_eq!(error, Error::DeskShort.into());
                    prop_assert!(usdc * UNIT / price > STOCK);
                }
            }
            Ok(())
        })
        .unwrap();
}
