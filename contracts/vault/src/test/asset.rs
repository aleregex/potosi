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

/// The same ledger after every account removed its trustline. The test
/// environment cannot remove an entry, so this is a copy without them.
struct NoTrustlines {
    env: Env,
}

impl NoTrustlines {
    /// Only for the compiled vault: contracts registered natively do not
    /// travel with the ledger. `oracle_price` goes to new oracles.
    fn after(t: &Scene, oracle_price: i128) -> Self {
        let mut ledger = t.s.env.to_ledger_snapshot();
        let is_trustline = |key: &xdr::LedgerKey| matches!(key, xdr::LedgerKey::Trustline(_));
        assert!(ledger.ledger_entries.iter().any(|(k, _)| is_trustline(k)));
        ledger.ledger_entries.retain(|(k, _)| !is_trustline(k));
        let mut env = Env::from_ledger_snapshot(ledger);
        env.set_config(EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        env.mock_all_auths();
        let copy = Self { env };
        for oracle in &t.s.oracles {
            let id = copy.same(&oracle.address);
            copy.env.register_at(&id, TestOracle, (oracle_price,));
        }
        copy
    }

    fn same(&self, address: &Address) -> Address {
        let text = std::string::ToString::to_string(&address.to_string());
        Address::from_str(&self.env, &text)
    }

    fn vault(&self, t: &Scene) -> VaultClient<'static> {
        VaultClient::new(&self.env, &self.same(&t.s.vault.address))
    }

    fn asset(&self, t: &Scene) -> StellarAssetClient<'static> {
        StellarAssetClient::new(&self.env, &self.same(&t.asset.address()))
    }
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

    let after = NoTrustlines::after(&t, FALLEN);
    let (caller, user) = (after.same(&caller), after.same(&user));
    let vault = after.vault(&t);
    assert!(after.asset(&t).try_authorized(&user).is_err());

    vault.close(&caller, &user);
    let since = vault.over_limit_since(&user).unwrap();
    after.env.ledger().set_timestamp(since + DAY);
    vault.close(&caller, &user);
    assert_eq!(vault.position(&user).debt, 0);
}

/// Known limit (docs/security.md#s-11): the freeze is a flag of the trustline.
/// An account that removes it and opens it again is authorized again, because
/// this issuer requires no approval, and the vault cannot tell.
#[test]
fn a_new_trustline_lifts_the_freeze_of_an_account() {
    let t = Scene::compiled();
    let user = t.account(1, 1_000 * UNIT);
    t.s.accept(Op::Deposit, &user, 1_000 * UNIT);
    t.freeze(&user);
    t.s.vault.sync_freeze(&user);
    t.s.reject(Op::Withdraw, &user, UNIT, Error::PositionFrozen);

    let after = NoTrustlines::after(&t, NAV);
    let user = after.same(&user);
    let vault = after.vault(&t);
    after.asset(&t).trust(&user);
    // The freeze the vault had stored goes with the next sync.
    assert!(vault.try_withdraw(&user, &UNIT).is_err());
    vault.sync_freeze(&user);
    vault.withdraw(&user, &(1_000 * UNIT));
}

/// The same limit, after the issuer took the bonds back: the account that they
/// were taken for pays nothing, and somebody else is left without theirs.
#[test]
fn a_removed_trustline_avoids_a_clawback_already_made() {
    let t = Scene::compiled();
    let user = t.account(1, 1_000 * UNIT);
    let other = t.s.user(1_000 * UNIT);
    t.s.accept(Op::Deposit, &user, 1_000 * UNIT);
    t.s.accept(Op::Deposit, &other, 1_000 * UNIT);
    t.freeze(&user);
    t.issuer.clawback(&t.s.vault.address, &(1_000 * UNIT));

    let after = NoTrustlines::after(&t, NAV);
    let (user, other) = (after.same(&user), after.same(&other));
    let vault = after.vault(&t);
    vault.sync_freeze(&user);
    let position = vault.position(&user);
    assert_eq!(position.collateral, 1_000 * UNIT);
    assert_eq!(position.state, PositionState::Active);
    // Nobody leaves until the admin charges the loss to everybody.
    for holder in [&user, &other] {
        let outcome = vault.try_withdraw(holder, &UNIT);
        assert_eq!(outcome, Err(Ok(Error::UnbookedLoss)));
    }
    vault.write_off_loss();
    assert_eq!(vault.health().shortfall, 1_000 * UNIT);

    after.asset(&t).trust(&user);
    vault.withdraw(&user, &(1_000 * UNIT));
    assert_eq!(after.asset(&t).balance(&user), 1_000 * UNIT);
    // The vault is empty, although its books still owe these bonds.
    assert!(vault.try_withdraw(&other, &UNIT).is_err());
    assert_eq!(vault.position(&other).collateral, 1_000 * UNIT);
    assert_eq!(vault.health().bonds_held, 0);
}

// ---------- Codes ----------

/// The asset's own refusals reach the caller with its numbers, which mean
/// something else in this contract (docs/vault.md#known-limits).
#[test]
fn the_codes_of_the_asset_are_passed_on_as_they_are() {
    let t = Scene::new();
    let user = t.account(1, 1_000 * UNIT);
    let agent = t.s.user(0);
    t.s.vault.set_agent(&user, &agent, &LIMITS);
    let code = |code| Err(soroban_sdk::Error::from_contract_error(code));
    // AllowanceError, here VaultFrozen.
    assert_eq!(t.s.agent_topup(&agent, &user, UNIT), code(9));
    // TrustlineMissingError, here AmountTooSmall.
    let nobody = t.bare_account(2);
    assert_eq!(t.s.run(Op::Deposit, &nobody, UNIT), code(13));

    // BalanceError, here InsufficientCollateral: the vault is short of bonds.
    t.s.accept(Op::Deposit, &user, 1_000 * UNIT);
    t.issuer.clawback(&t.s.vault.address, &UNIT);
    t.s.vault.write_off_loss();
    assert_eq!(t.s.run(Op::Withdraw, &user, 1_000 * UNIT), code(10));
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
