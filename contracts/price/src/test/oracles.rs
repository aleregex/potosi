//! Oracles used only by the tests.

/// A SEP-40 oracle whose price, time, decimals and failure mode can be set.
pub mod test_oracle {
    use crate::Asset;
    use soroban_sdk::{contract, contractimpl, contracttype, vec, Env, Symbol, Vec};

    #[contracttype]
    #[derive(Clone, Debug, PartialEq, Eq)]
    pub struct PriceData {
        pub price: i128,
        pub timestamp: u64,
    }

    #[contracttype]
    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    #[repr(u32)]
    pub enum Mode {
        Healthy = 0,
        NoData = 1,
        PanicOnPrice = 2,
        PanicOnDecimals = 3,
    }

    #[contracttype]
    enum Key {
        Price,
        Decimals,
        Mode,
    }

    #[contract]
    pub struct TestOracle;

    #[contractimpl]
    impl TestOracle {
        pub fn set_price(env: Env, price: i128, timestamp: u64) {
            let data = PriceData { price, timestamp };
            env.storage().instance().set(&Key::Price, &data);
        }

        pub fn set_decimals(env: Env, decimals: u32) {
            env.storage().instance().set(&Key::Decimals, &decimals);
        }

        pub fn set_mode(env: Env, mode: Mode) {
            env.storage().instance().set(&Key::Mode, &mode);
        }

        pub fn base(env: Env) -> Asset {
            Asset::Other(Symbol::new(&env, "USD"))
        }

        pub fn assets(env: Env) -> Vec<Asset> {
            vec![&env, crate::test::asset()]
        }

        pub fn decimals(env: Env) -> u32 {
            if mode(&env) == Mode::PanicOnDecimals {
                panic!("decimals unavailable");
            }
            env.storage().instance().get(&Key::Decimals).unwrap_or(7)
        }

        pub fn resolution(_env: Env) -> u32 {
            300
        }

        pub fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
            Self::lastprice(env, asset).filter(|data| data.timestamp == timestamp)
        }

        pub fn prices(env: Env, asset: Asset, _records: u32) -> Option<Vec<PriceData>> {
            Self::lastprice(env.clone(), asset).map(|data| vec![&env, data])
        }

        pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
            match mode(&env) {
                Mode::PanicOnPrice => panic!("price unavailable"),
                Mode::NoData => None,
                _ if asset != crate::test::asset() => None,
                _ => env.storage().instance().get(&Key::Price),
            }
        }
    }

    fn mode(env: &Env) -> Mode {
        let stored = env.storage().instance().get(&Key::Mode);
        stored.unwrap_or(Mode::Healthy)
    }
}

/// Answers `lastprice` with whatever value it was given, of any type.
pub mod malformed_oracle {
    use soroban_sdk::{contract, contractimpl, symbol_short, Env, Val};

    #[contract]
    pub struct MalformedOracle;

    #[contractimpl]
    impl MalformedOracle {
        pub fn __constructor(env: Env, reply: Val) {
            env.storage()
                .instance()
                .set(&symbol_short!("reply"), &reply);
        }

        pub fn decimals(_env: Env) -> u32 {
            7
        }

        pub fn lastprice(env: Env, _asset: Val) -> Val {
            env.storage()
                .instance()
                .get(&symbol_short!("reply"))
                .unwrap()
        }
    }
}

/// A contract that is not an oracle at all.
pub mod not_an_oracle {
    use soroban_sdk::contract;

    #[contract]
    pub struct NotAnOracle;
}
