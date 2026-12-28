pub use potosi_test_wasm::{bond as bond_wasm, price as price_wasm, ptsi as ptsi_wasm};
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, EnvTestConfig, Ledger as _},
    vec, Address, Env, IntoVal, InvokeError, String, Symbol, Val, Vec,
};

use super::*;
use crate::{AgentLimits, Config, Vault, VaultClient};

pub const HOUR: u64 = 3_600;
pub const DAY: u64 = 24 * HOUR;
/// One whole bond or PTSI.
pub const UNIT: i128 = 10_000_000;
/// Official value at the start: 1.0850000 dollars per bond.
pub const NAV: i128 = 10_850_000;
/// Ledger time at deployment, and time of the first official value.
pub const START: u64 = 1_800_000_000;
/// What 1,000 bonds allow at the start: 1,085.00 at 90%.
pub const LIMIT_1000: i128 = 9_765_000_000;
/// An official value that puts a position at `LIMIT_1000` over the close line:
/// 90% of 1,080.00 is 972.00.
pub const FALLEN: i128 = 10_800_000;
pub const NO_CAPS: Config = Config {
    account_cap: 0,
    total_cap: 0,
    sell_fee_bps: 20,
    redeem_fee_bps: 10,
    redeem_from_min_ltv_bps: 8_000,
    close_ltv_bps: 9_000,
    close_bonus_bps: 200,
    close_delay_secs: DAY,
};

/// What agents may do in the tests.
pub const LIMITS: AgentLimits = AgentLimits {
    max_per_op: 10 * UNIT,
    max_per_day: 25 * UNIT,
    expires_at: START + 30 * DAY,
};

/// Success, or the error exactly as the host reports it.
pub type Outcome = Result<(), soroban_sdk::Error>;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Op {
    Deposit,
    Mint,
    Repay,
    Withdraw,
    /// Pays `Setup::supplier`.
    Pay,
    Sell,
    /// Needs bonds in the reserve.
    Redeem,
}

pub const ALL_OPS: [Op; 7] = [
    Op::Deposit,
    Op::Mint,
    Op::Repay,
    Op::Withdraw,
    Op::Pay,
    Op::Sell,
    Op::Redeem,
];

/// Everything one user's operation can change.
#[derive(Clone, Debug, PartialEq)]
pub struct State {
    pub position: Position,
    pub over_limit_since: Option<u64>,
    pub totals: Totals,
    pub user_bonds: i128,
    pub user_ptsi: i128,
    pub supplier_ptsi: i128,
    pub vault_bonds: i128,
    pub supply: i128,
}

pub struct Setup {
    pub env: Env,
    pub admin: Address,
    pub supplier: Address,
    pub vault: VaultClient<'static>,
    pub bond: bond_wasm::Client<'static>,
    pub ptsi: ptsi_wasm::Client<'static>,
    pub price: price_wasm::Client<'static>,
    pub oracles: std::vec::Vec<TestOracleClient<'static>>,
}

pub fn default_params() -> price_wasm::Params {
    price_wasm::Params {
        ltv_fresh_bps: 9_000,
        ltv_aged_bps: 8_000,
        fresh_secs: 12 * HOUR,
        aged_secs: 72 * HOUR,
        pause_secs: 96 * HOUR,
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

fn test_bond(env: &Env) -> Address {
    let issuer = Address::generate(env);
    let name = String::from_str(env, "Test Bond");
    let symbol = String::from_str(env, "TBOND");
    env.register(
        bond_wasm::WASM,
        (&issuer, name, symbol, false, false, 0i128),
    )
}

impl Setup {
    pub fn new() -> Self {
        Self::with_caps(NO_CAPS)
    }

    pub fn with_caps(config: Config) -> Self {
        Self::deploy(config, |env, args| env.register(Vault, args))
    }

    /// `register` deploys the vault, so that a test can use the compiled one.
    pub fn deploy(
        config: Config,
        register: impl FnOnce(&Env, (&Address, &Address, &Address, &Address, Config)) -> Address,
    ) -> Self {
        Self::deploy_with(config, register, test_bond)
    }

    /// `register_bond` puts another token in the place of the test bond.
    pub fn deploy_with(
        config: Config,
        register: impl FnOnce(&Env, (&Address, &Address, &Address, &Address, Config)) -> Address,
        register_bond: impl FnOnce(&Env) -> Address,
    ) -> Self {
        Self::deploy_at(config, register, register_bond, NAV, START)
    }

    /// Without caps, over the first official value `nav`, dated `start`, which
    /// is also the ledger time at deployment.
    pub fn with_official(nav: i128, start: u64) -> Self {
        Self::deploy_at(
            NO_CAPS,
            |env, args| env.register(Vault, args),
            test_bond,
            nav,
            start,
        )
    }

    fn deploy_at(
        config: Config,
        register: impl FnOnce(&Env, (&Address, &Address, &Address, &Address, Config)) -> Address,
        register_bond: impl FnOnce(&Env) -> Address,
        nav: i128,
        start: u64,
    ) -> Self {
        let env = Env::new_with_config(EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        env.ledger().set_timestamp(start);
        env.mock_all_auths();
        let admin = Address::generate(&env);

        let bond = register_bond(&env);
        let ptsi = env.register(ptsi_wasm::WASM, (&admin,));

        // Same spreads as the mock: 2 bps below, exact, 3 bps above.
        let oracles: std::vec::Vec<_> = [nav - nav * 2 / 10_000, nav, nav + nav * 3 / 10_000]
            .iter()
            .map(|price| TestOracleClient::new(&env, &env.register(TestOracle, (price,))))
            .collect();
        let mut addresses = Vec::new(&env);
        for oracle in &oracles {
            addresses.push_back(oracle.address.clone());
        }
        let asset = price_wasm::Asset::Other(symbol_short!("BOND"));
        let price = env.register(
            price_wasm::WASM,
            (
                &admin,
                &admin,
                default_params(),
                addresses,
                asset,
                nav,
                start,
            ),
        );

        let vault = register(&env, (&admin, &bond, &ptsi, &price, config));
        let ptsi = ptsi_wasm::Client::new(&env, &ptsi);
        ptsi.set_vault(&vault);
        Self {
            supplier: Address::generate(&env),
            vault: VaultClient::new(&env, &vault),
            bond: bond_wasm::Client::new(&env, &bond),
            price: price_wasm::Client::new(&env, &price),
            ptsi,
            oracles,
            admin,
            env,
        }
    }

    /// A new user with this many minimum units of bond in the wallet.
    pub fn user(&self, bonds: i128) -> Address {
        let user = Address::generate(&self.env);
        self.bond.mint(&user, &bonds);
        user
    }

    /// A new user with collateral, debt, and that much again in the wallet.
    pub fn position(&self, collateral: i128, debt: i128) -> Address {
        let user = self.user(2 * collateral);
        self.vault.deposit(&user, &collateral);
        if debt > 0 {
            self.vault.mint(&user, &debt);
        }
        user
    }

    /// Function name and arguments of an operation.
    pub fn call(&self, op: Op, user: &Address, amount: i128) -> (&'static str, Vec<Val>) {
        let env = &self.env;
        let plain: Vec<Val> = vec![env, user.into_val(env), amount.into_val(env)];
        match op {
            Op::Deposit => ("deposit", plain),
            Op::Mint => ("mint", plain),
            Op::Repay => ("repay", plain),
            Op::Withdraw => ("withdraw", plain),
            Op::Sell => ("sell", plain),
            Op::Redeem => ("redeem", plain),
            Op::Pay => ("pay", (user, &self.supplier, amount).into_val(env)),
        }
    }

    pub fn run(&self, op: Op, user: &Address, amount: i128) -> Outcome {
        let (function, args) = self.call(op, user, amount);
        self.invoke(function, args)
    }

    pub fn redeem_from(&self, caller: &Address, amount: i128, target: &Address) -> Outcome {
        self.invoke("redeem_from", (caller, amount, target).into_val(&self.env))
    }

    /// The redemption that asks no oracle, from the reserve or from a position.
    pub fn exit(&self, caller: &Address, amount: i128, target: Option<&Address>) -> Outcome {
        let args = (caller, amount, target.cloned()).into_val(&self.env);
        self.invoke("exit", args)
    }

    /// `exit` fails with exactly `expected`, and nothing changes.
    #[track_caller]
    pub fn reject_exit(
        &self,
        caller: &Address,
        amount: i128,
        target: Option<&Address>,
        expected: Error,
    ) {
        let state = || (self.state(caller), target.map(|target| self.state(target)));
        let before = state();
        let outcome = self.exit(caller, amount, target);
        assert_eq!(outcome, Err(expected.into()), "exit {amount}");
        assert_eq!(state(), before);
    }

    pub fn settle(&self, user: &Address, amount: i128) -> Outcome {
        self.invoke("settle", (user, amount).into_val(&self.env))
    }

    pub fn close(&self, caller: &Address, user: &Address) -> Outcome {
        self.invoke("close", (caller, user).into_val(&self.env))
    }

    pub fn set_agent(&self, user: &Address, agent: &Address, limits: &AgentLimits) -> Outcome {
        let args = (user, agent, limits.clone()).into_val(&self.env);
        self.invoke("set_agent", args)
    }

    pub fn agent_topup(&self, agent: &Address, user: &Address, amount: i128) -> Outcome {
        self.invoke("agent_topup", (agent, user, amount).into_val(&self.env))
    }

    pub fn agent_repay(&self, agent: &Address, user: &Address, amount: i128) -> Outcome {
        self.invoke("agent_repay", (agent, user, amount).into_val(&self.env))
    }

    /// The user lets the vault take this many bonds from their wallet, for as
    /// long as the network allows.
    pub fn approve(&self, user: &Address, amount: i128) {
        let until = self.env.ledger().sequence() + self.env.storage().max_ttl();
        self.bond
            .approve(user, &self.vault.address, &amount, &until);
    }

    /// `redeem_from` fails with exactly `expected`, and nothing changes.
    #[track_caller]
    pub fn reject_from(&self, caller: &Address, amount: i128, target: &Address, expected: Error) {
        let before = (self.state(caller), self.state(target));
        let outcome = self.redeem_from(caller, amount, target);
        assert_eq!(outcome, Err(expected.into()), "redeem_from {amount}");
        assert_eq!((self.state(caller), self.state(target)), before);
    }

    /// `close` fails with exactly `expected`, and nothing changes.
    #[track_caller]
    pub fn reject_close(&self, caller: &Address, user: &Address, expected: Error) {
        let before = (self.state(caller), self.state(user));
        assert_eq!(self.close(caller, user), Err(expected.into()), "close");
        assert_eq!((self.state(caller), self.state(user)), before);
    }

    /// A new user holding exactly this much PTSI, borrowed by somebody whose
    /// position is far too safe to be redeemed from. The reserve stays as is.
    pub fn holder(&self, ptsi: i128) -> Address {
        let holder = Address::generate(&self.env);
        let lender = self.user(10 * ptsi);
        self.vault.deposit(&lender, &(10 * ptsi));
        self.vault.pay(&lender, &holder, &ptsi);
        holder
    }

    /// Puts bonds in the reserve through a sale by a new user.
    pub fn fund_reserve(&self, bonds: i128) {
        self.vault.sell(&self.user(bonds), &bonds);
    }

    /// Takes the official value and the oracles to `nav`, in hourly reports of
    /// 1% each at most. The price contract allows 1% in 24 hours and no key can
    /// lift that at once, so for more the test does, and puts it back at the
    /// end. A real fall of that size would take days to arrive.
    pub fn move_nav(&self, nav: i128) {
        let mut current = self.price.last_report().nav;
        let params = self.price.params();
        let recent = self.price.recent_values();
        let lifted = recent.iter().any(|v| (nav - v.nav).abs() * 100 > v.nav);
        if lifted {
            self.force_rules(|rules| rules.params.max_nav_jump_bps = 10_000);
        }
        while current != nav {
            let step = current / 100;
            current = nav.clamp(current - step, current + step);
            let now = self.env.ledger().timestamp() + HOUR;
            self.env.ledger().set_timestamp(now);
            self.price.report_nav(&current, &now);
        }
        if lifted {
            self.force_rules(|rules| rules.params = params);
        }
        self.set_oracles(nav);
    }

    /// `move_nav`, thirty-one days ago and without accrual since: the values from
    /// before no longer count, and the whole vault works at `nav`.
    pub fn long_after_moving_to(&self, nav: i128) {
        self.move_nav(nav);
        self.force_rules(|rules| rules.params.accrual_rate_per_day = 0);
        let later = self.env.ledger().timestamp() + 31 * DAY;
        self.env.ledger().set_timestamp(later);
        assert_eq!(self.price.redeem_price(), nav);
    }

    /// The rules of the price contract in force, as one value.
    pub fn rules(&self) -> price_wasm::Rules {
        price_wasm::Rules {
            params: self.price.params(),
            reporter: self.price.reporter(),
            oracles: self.price.oracles(),
            asset: self.price.asset(),
        }
    }

    /// Writes rules straight into the price contract's storage: no delay, no
    /// bounds. No key can do this. It sets the scene for tests of something
    /// else.
    pub fn force_rules(&self, change: impl FnOnce(&mut price_wasm::Rules)) {
        let mut rules = self.rules();
        change(&mut rules);
        // A key without fields is stored as a list with its name.
        let key = |name: &str| vec![&self.env, Symbol::new(&self.env, name)];
        self.env.as_contract(&self.price.address, || {
            let storage = self.env.storage().instance();
            assert!(storage.has(&key("Rules")));
            storage.remove(&key("PendingRules"));
            storage.set(&key("Rules"), &rules);
        });
    }

    /// The bond is worth `FALLEN` from `elapsed` seconds after the start, by
    /// one report at that moment and by the oracles.
    pub fn fall_at(&self, elapsed: u64) {
        self.at(elapsed - HOUR);
        self.move_nav(FALLEN);
        assert_eq!(self.env.ledger().timestamp(), START + elapsed);
        assert_eq!(self.price.mint_price(), FALLEN);
    }

    /// Leaves the position frozen in the vault's storage, although the issuer
    /// has already unfrozen the user.
    pub fn store_as_frozen(&self, user: &Address) {
        self.bond.freeze(user);
        self.vault.sync_freeze(user);
        self.bond.unfreeze(user);
    }

    /// Calls a vault function and returns the raw error.
    pub fn invoke(&self, function: &str, args: Vec<Val>) -> Outcome {
        let function = Symbol::new(&self.env, function);
        let outcome = self.env.try_invoke_contract::<(), soroban_sdk::Error>(
            &self.vault.address,
            &function,
            args,
        );
        match outcome {
            Ok(result) => {
                result.expect("the function returns nothing");
                Ok(())
            }
            Err(Ok(error)) => Err(error),
            Err(Err(InvokeError::Contract(code))) => {
                Err(soroban_sdk::Error::from_contract_error(code))
            }
            Err(Err(InvokeError::Abort)) => panic!("aborted without an error"),
        }
    }

    pub fn state(&self, user: &Address) -> State {
        State {
            position: self.vault.position(user),
            over_limit_since: self.vault.over_limit_since(user),
            totals: self.vault.totals(),
            user_bonds: self.bond.balance(user),
            user_ptsi: self.ptsi.balance(user),
            supplier_ptsi: self.ptsi.balance(&self.supplier),
            vault_bonds: self.bond.balance(&self.vault.address),
            supply: self.ptsi.total_supply(),
        }
    }

    /// The operation succeeds.
    #[track_caller]
    pub fn accept(&self, op: Op, user: &Address, amount: i128) {
        assert_eq!(self.run(op, user, amount), Ok(()), "{op:?} {amount}");
    }

    /// The operation fails with exactly `expected`, and nothing changes.
    #[track_caller]
    pub fn reject(&self, op: Op, user: &Address, amount: i128, expected: Error) {
        let before = self.state(user);
        let outcome = self.run(op, user, amount);
        assert_eq!(outcome, Err(expected.into()), "{op:?} {amount}");
        assert_eq!(self.state(user), before, "{op:?} changed something");
    }

    /// Moves the ledger to `elapsed` seconds after the first official value.
    pub fn at(&self, elapsed: u64) {
        self.env.ledger().set_timestamp(START + elapsed);
    }

    pub fn set_oracles(&self, price: i128) {
        for oracle in &self.oracles {
            oracle.set_price(&price);
        }
    }
}
