use soroban_sdk::testutils::{Address as _, MockAuth, MockAuthInvoke};
use soroban_sdk::{symbol_short, Address, Env, IntoVal};

use crate::{Asset, PriceData, TestOracle, TestOracleClient};

const PRICE: i128 = 10_850_000;
const TIME: u64 = 1_800_000_000;

fn setup(env: &Env) -> (Address, TestOracleClient<'_>) {
    let admin = Address::generate(env);
    let id = env.register(TestOracle, (&admin, 7u32));
    (admin, TestOracleClient::new(env, &id))
}

fn asset() -> Asset {
    Asset::Other(symbol_short!("TBOND"))
}

fn authorize(env: &Env, signer: &Address, oracle: &TestOracleClient) {
    env.mock_auths(&[MockAuth {
        address: signer,
        invoke: &MockAuthInvoke {
            contract: &oracle.address,
            fn_name: "set_price",
            args: (PRICE, TIME).into_val(env),
            sub_invokes: &[],
        },
    }]);
}

#[test]
fn returns_none_before_any_price() {
    let env = Env::default();
    let (_, oracle) = setup(&env);
    assert_eq!(oracle.decimals(), 7);
    assert_eq!(oracle.lastprice(&asset()), None);
}

#[test]
fn returns_what_the_admin_set() {
    let env = Env::default();
    let (admin, oracle) = setup(&env);
    authorize(&env, &admin, &oracle);
    oracle.set_price(&PRICE, &TIME);
    let expected = PriceData {
        price: PRICE,
        timestamp: TIME,
    };
    assert_eq!(oracle.lastprice(&asset()), Some(expected));
}

#[test]
fn only_the_admin_can_set() {
    let env = Env::default();
    let (_, oracle) = setup(&env);

    assert!(oracle.try_set_price(&PRICE, &TIME).is_err());

    authorize(&env, &Address::generate(&env), &oracle);
    assert!(oracle.try_set_price(&PRICE, &TIME).is_err());

    assert_eq!(oracle.lastprice(&asset()), None);
}
