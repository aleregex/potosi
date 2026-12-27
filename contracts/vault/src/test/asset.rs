//! The vault with a real Stellar Asset Contract as its bond: the contract the
//! network itself gives to a classic asset, as USTRY has on mainnet. Its issuer
//! can freeze (`set_authorized`) and claw back, and it has no `is_frozen`.
//!
//! Two kinds of holder: contracts (`C...`), whose authorization the asset's
//! contract stores, and accounts (`G...`), whose authorization is a flag of
//! their trustline.

use soroban_sdk::{
    testutils::{Address as _, EnvTestConfig, IssuerFlags, Ledger as _, StellarAssetContract},
    token::StellarAssetClient,
    xdr, Address, Env, TryIntoVal,
};

use super::*;
use crate::{Config, Vault, VaultClient};

struct Scene {
    s: Setup,
    asset: StellarAssetContract,
    /// The issuer's functions of the asset.
    issuer: StellarAssetClient<'static>,
}

impl Scene {
    /// The vault built natively.
    fn new() -> Self {
        Self::deploy(|env, args| env.register(Vault, args))
    }

    /// The compiled vault.
    fn compiled() -> Self {
        Self::deploy(|env, args| env.register(potosi_test_wasm::vault::WASM, args))
    }

    fn deploy(
        register: impl FnOnce(&Env, (&Address, &Address, &Address, &Address, Config)) -> Address,
    ) -> Self {
        let mut asset = None;
        let s = Setup::deploy_with(NO_CAPS, register, |env| {
            let new = env.register_stellar_asset_contract_v2(Address::generate(env));
            // The flags of USTRY's issuer (docs/mainnet.md#the-bond).
            new.issuer().set_flag(IssuerFlags::RevocableFlag);
            new.issuer().set_flag(IssuerFlags::ClawbackEnabledFlag);
            asset.insert(new).address()
        });
        let asset = asset.expect("the bond was registered");
        let issuer = StellarAssetClient::new(&s.env, &asset.address());
        Self { s, asset, issuer }
    }

    /// A new account (`G...`) with XLM and no trustline.
    fn bare_account(&self, seed: u8) -> Address {
        let env = &self.s.env;
        let id = xdr::AccountId(xdr::PublicKey::PublicKeyTypeEd25519(xdr::Uint256(
            [seed; 32],
        )));
        let key = xdr::LedgerKey::Account(xdr::LedgerKeyAccount {
            account_id: id.clone(),
        });
        let entry = xdr::LedgerEntry {
            last_modified_ledger_seq: 0,
            data: xdr::LedgerEntryData::Account(xdr::AccountEntry {
                account_id: id.clone(),
                balance: 1_000 * 10_000_000,
                seq_num: xdr::SequenceNumber(0),
                num_sub_entries: 0,
                inflation_dest: None,
                flags: 0,
                home_domain: Default::default(),
                thresholds: xdr::Thresholds([1; 4]),
                signers: Default::default(),
                ext: xdr::AccountEntryExt::V0,
            }),
            ext: xdr::LedgerEntryExt::V0,
        };
        env.host()
            .add_ledger_entry(&key.into(), &entry.into(), None)
            .unwrap();
        xdr::ScAddress::Account(id).try_into_val(env).unwrap()
    }

    /// An account with a trustline and this many bonds.
    fn account(&self, seed: u8, bonds: i128) -> Address {
        let account = self.bare_account(seed);
        self.issuer.trust(&account);
        self.issuer.mint(&account, &bonds);
        account
    }

    fn freeze(&self, holder: &Address) {
        self.issuer.set_authorized(holder, &false);
    }

    fn unfreeze(&self, holder: &Address) {
        self.issuer.set_authorized(holder, &true);
    }
}

// ---------- The user ----------

/// Before the vault asked `authorized`, the first deposit failed: it called
/// `is_frozen`, which this contract does not have.
#[track_caller]
fn deposits_and_mints_until_deauthorized(t: &Scene, user: &Address) {
    let s = &t.s;
    s.accept(Op::Deposit, user, 1_000 * UNIT);
    s.accept(Op::Mint, user, 500 * UNIT);
    assert_eq!(s.bond.balance(&s.vault.address), 1_000 * UNIT);
    assert_eq!(s.ptsi.balance(user), 500 * UNIT);

    t.freeze(user);
    for op in ALL_OPS.into_iter().filter(|op| *op != Op::Repay) {
        s.reject(op, user, UNIT, Error::PositionFrozen);
    }
    assert_eq!(s.vault.position(user).state, PositionState::Frozen);
    assert!(!s.vault.health().frozen);
    s.accept(Op::Repay, user, 100 * UNIT);

    t.unfreeze(user);
    assert_eq!(s.vault.position(user).state, PositionState::Active);
    s.accept(Op::Deposit, user, UNIT);
    s.accept(Op::Mint, user, UNIT);
    s.accept(Op::Sell, user, 10 * UNIT);
    s.accept(Op::Redeem, user, 5 * UNIT);
    let debt = s.vault.position(user).debt;
    s.accept(Op::Repay, user, debt);
    s.accept(Op::Withdraw, user, 1_001 * UNIT);
}

#[test]
fn an_account_deposits_and_mints_until_the_issuer_deauthorizes_it() {
    let t = Scene::new();
    deposits_and_mints_until_deauthorized(&t, &t.account(1, 2_000 * UNIT));
}

#[test]
fn a_contract_deposits_and_mints_until_the_issuer_deauthorizes_it() {
    let t = Scene::new();
    deposits_and_mints_until_deauthorized(&t, &t.s.user(2_000 * UNIT));
}

#[test]
fn the_compiled_vault_does_the_same() {
    let t = Scene::compiled();
    deposits_and_mints_until_deauthorized(&t, &t.account(1, 2_000 * UNIT));
    let t = Scene::compiled();
    deposits_and_mints_until_deauthorized(&t, &t.s.user(2_000 * UNIT));
}

// ---------- The vault ----------

#[test]
fn a_deauthorized_vault_stops_everything_but_repaying() {
    let t = Scene::new();
    let user = t.account(1, 2_000 * UNIT);
    t.s.accept(Op::Deposit, &user, 1_000 * UNIT);
    t.s.accept(Op::Mint, &user, 500 * UNIT);
    t.s.fund_reserve(10 * UNIT);

    t.freeze(&t.s.vault.address);
    assert!(t.s.vault.health().frozen);
    // Its balance can still be read, so no loss is seen where there is none.
    assert_eq!(t.s.vault.health().bonds_held, 1_010 * UNIT);
    for op in ALL_OPS.into_iter().filter(|op| *op != Op::Repay) {
        t.s.reject(op, &user, UNIT, Error::VaultFrozen);
    }
    t.s.reject_close(&user, &user, Error::VaultFrozen);
    t.s.accept(Op::Repay, &user, UNIT);

    t.unfreeze(&t.s.vault.address);
    t.s.accept(Op::Withdraw, &user, UNIT);
    t.s.accept(Op::Redeem, &user, UNIT);
}

// ---------- Clawback ----------

#[test]
fn a_clawback_is_charged_to_the_deauthorized_user_only() {
    let t = Scene::new();
    let (user, other) = (t.account(1, 1_000 * UNIT), t.account(2, 1_000 * UNIT));
    t.s.accept(Op::Deposit, &user, 1_000 * UNIT);
    t.s.accept(Op::Deposit, &other, 1_000 * UNIT);
    t.freeze(&user);
    t.issuer.clawback(&t.s.vault.address, &(400 * UNIT));

    t.s.vault.sync_freeze(&other);
    assert_eq!(t.s.vault.position(&other).collateral, 1_000 * UNIT);
    t.s.reject(Op::Withdraw, &other, 1, Error::UnbookedLoss);
    t.s.vault.sync_freeze(&user);
    assert_eq!(t.s.vault.position(&user).collateral, 600 * UNIT);
    t.s.accept(Op::Withdraw, &other, 1_000 * UNIT);

    t.unfreeze(&user);
    t.s.reject(Op::Withdraw, &user, 1, Error::PositionFrozen);
    t.s.vault.release_position(&user);
    t.s.accept(Op::Withdraw, &user, 600 * UNIT);
}

// ---------- Authorization required ----------

/// The issuer can start asking for approval. Whoever holds the asset already,
/// the vault included, keeps its authorization; a new holder has none.
#[test]
fn requiring_approval_does_not_freeze_present_holders() {
    let t = Scene::new();
    let user = t.account(1, 1_000 * UNIT);
    t.s.accept(Op::Deposit, &user, 500 * UNIT);
    t.asset.issuer().set_flag(IssuerFlags::RequiredFlag);
    t.s.accept(Op::Deposit, &user, 500 * UNIT);
    t.s.accept(Op::Withdraw, &user, 1_000 * UNIT);

    let newcomer = t.bare_account(2);
    t.issuer.trust(&newcomer);
    t.s.reject(Op::Deposit, &newcomer, 1, Error::PositionFrozen);
    t.unfreeze(&newcomer);
    t.issuer.mint(&newcomer, &UNIT);
    t.s.accept(Op::Deposit, &newcomer, UNIT);
}

// ---------- No trustline ----------

/// The contract of the asset fails when asked about an account without a
/// trustline. The vault does not: most visitors have none.
#[test]
fn an_account_without_a_trustline_is_not_frozen() {
    let t = Scene::new();
    let user = t.bare_account(1);
    assert!(t.issuer.try_authorized(&user).is_err());
    assert_eq!(t.s.vault.position(&user).state, PositionState::Active);
    t.s.env.set_auths(&[]);
    t.s.vault.sync_freeze(&user);
    assert_eq!(t.s.vault.position(&user).state, PositionState::Active);
}

/// A borrower with every bond in the vault can remove the trustline. That must
/// not protect the position from being closed.
#[test]
fn removing_the_trustline_does_not_stop_a_close() {
    let t = Scene::compiled();
    let user = t.account(1, 1_000 * UNIT);
    t.s.accept(Op::Deposit, &user, 1_000 * UNIT);
    t.s.accept(Op::Mint, &user, LIMIT_1000);
    let caller = t.s.holder(LIMIT_1000);
    t.s.fall_at(48 * HOUR);

    // The test environment cannot remove an entry: continue on a copy of the
    // ledger without it.
    let mut ledger = t.s.env.to_ledger_snapshot();
    let entries = ledger.ledger_entries.len();
    ledger
        .ledger_entries
        .retain(|(key, _)| !matches!(**key, xdr::LedgerKey::Trustline(_)));
    assert_eq!(ledger.ledger_entries.len(), entries - 1);
    let mut env = Env::from_ledger_snapshot(ledger);
    env.set_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    });
    env.mock_all_auths();
    let same = |address: &Address| {
        let text = std::string::ToString::to_string(&address.to_string());
        Address::from_str(&env, &text)
    };
    // Contracts registered natively do not travel with the ledger.
    for oracle in &t.s.oracles {
        env.register_at(&same(&oracle.address), TestOracle, (FALLEN,));
    }
    let (caller, user) = (same(&caller), same(&user));
    let vault = VaultClient::new(&env, &same(&t.s.vault.address));
    let bond = StellarAssetClient::new(&env, &same(&t.s.bond.address));
    assert!(bond.try_authorized(&user).is_err());

    vault.close(&caller, &user);
    assert!(vault.over_limit_since(&user).is_some());
    env.ledger()
        .set_timestamp(env.ledger().timestamp() + 24 * HOUR);
    vault.close(&caller, &user);
    assert_eq!(vault.position(&user).debt, 0);
}

// ---------- Another token ----------

/// A token that cannot say who is frozen is never taken as "nobody is".
#[test]
fn a_bond_without_the_function_is_refused() {
    let s = Setup::deploy_with(
        NO_CAPS,
        |env, args| env.register(Vault, args),
        |env| env.register(ptsi_wasm::WASM, (&Address::generate(env),)),
    );
    let user = Address::generate(&s.env);
    assert!(s.vault.try_position(&user).is_err());
    assert!(s.vault.try_sync_freeze(&user).is_err());
    assert!(s.vault.try_deposit(&user, &UNIT).is_err());
}
