extern crate std;

use core::fmt::Debug;

use soroban_sdk::{
    testutils::{
        storage::Instance as _, Address as _, EnvTestConfig, Events as _, Ledger as _, MockAuth,
        MockAuthInvoke,
    },
    xdr::{ScErrorCode, ScErrorType},
    Address, Env, Error, Event, IntoVal, InvokeError, String, Val, Vec,
};
use stellar_tokens::fungible::FungibleTokenError;

use crate::*;

const UNIT: i128 = 10_000_000;

type Outcome<T, C> = Result<Result<T, C>, Result<Error, InvokeError>>;

/// Stands in for the vault: calls PTSI as itself, with no signature involved.
#[contract]
struct FakeVault;

#[contractimpl]
impl FakeVault {
    pub fn mint(e: Env, ptsi: Address, to: Address, amount: i128) {
        PtsiClient::new(&e, &ptsi).mint(&to, &amount);
    }

    pub fn burn(e: Env, ptsi: Address, from: Address, amount: i128) {
        PtsiClient::new(&e, &ptsi).burn_from_vault(&from, &amount);
    }
}

struct Setup {
    env: Env,
    admin: Address,
    vault: Address,
    ptsi: PtsiClient<'static>,
}

/// Deployed, vault not set, no authorization mocked.
fn deployed() -> Setup {
    let env = Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    });
    let admin = Address::generate(&env);
    let vault = env.register(FakeVault, ());
    let ptsi = PtsiClient::new(&env, &env.register(Ptsi, (&admin,)));
    Setup {
        env,
        admin,
        vault,
        ptsi,
    }
}

fn setup() -> Setup {
    let s = deployed();
    s.signed(&s.admin, "set_vault", (&s.vault,).into_val(&s.env))
        .set_vault(&s.vault);
    s
}

impl Setup {
    /// A client whose next call carries exactly one signature: `who` approving
    /// `function(args)`.
    fn signed(&self, who: &Address, function: &str, args: Vec<Val>) -> PtsiClient<'_> {
        self.env.mock_auths(&[MockAuth {
            address: who,
            invoke: &MockAuthInvoke {
                contract: &self.ptsi.address,
                fn_name: function,
                args,
                sub_invokes: &[],
            },
        }]);
        PtsiClient::new(&self.env, &self.ptsi.address)
    }

    fn vault(&self) -> FakeVaultClient<'_> {
        FakeVaultClient::new(&self.env, &self.vault)
    }

    fn holder(&self, amount: i128) -> Address {
        let holder = Address::generate(&self.env);
        self.vault().mint(&self.ptsi.address, &holder, &amount);
        holder
    }
}

#[track_caller]
fn assert_err<T: Debug, C: Debug>(outcome: Outcome<T, C>, expected: impl Into<Error>) {
    match outcome {
        Err(Ok(error)) => assert_eq!(error, expected.into()),
        other => panic!("expected a contract error, got {other:?}"),
    }
}

/// The host refused the call for lack of a signature.
#[track_caller]
fn assert_unauthorized<T: Debug, C: Debug>(outcome: Outcome<T, C>) {
    let expected = Error::from_type_and_code(ScErrorType::Context, ScErrorCode::InvalidAction);
    assert_err(outcome, expected);
}

// ---------- Metadata and set_vault ----------

#[test]
fn constructor_sets_metadata_and_no_supply() {
    let s = deployed();
    assert_eq!(s.ptsi.decimals(), 7);
    assert_eq!(s.ptsi.name(), String::from_str(&s.env, "Potosi Dollar"));
    assert_eq!(s.ptsi.symbol(), String::from_str(&s.env, "PTSI"));
    assert_eq!(s.ptsi.total_supply(), 0);
    assert_eq!(s.ptsi.vault(), None);
}

#[test]
fn only_the_admin_sets_the_vault() {
    let s = deployed();
    let mallory = Address::generate(&s.env);
    let args = || (&s.vault,).into_val(&s.env);
    assert_unauthorized(s.ptsi.try_set_vault(&s.vault));
    let as_mallory = s.signed(&mallory, "set_vault", args());
    assert_unauthorized(as_mallory.try_set_vault(&s.vault));
    assert_eq!(s.ptsi.vault(), None);

    s.signed(&s.admin, "set_vault", args()).set_vault(&s.vault);
    let events = s.env.events().all().filter_by_contract(&s.ptsi.address);
    let expected = VaultSet {
        vault: s.vault.clone(),
    };
    assert_eq!(events, [expected.to_xdr(&s.env, &s.ptsi.address)]);
    assert_eq!(s.ptsi.vault(), Some(s.vault.clone()));
}

#[test]
fn the_vault_is_set_only_once() {
    let s = setup();
    let other = s.env.register(FakeVault, ());
    for vault in [&other, &s.vault] {
        let client = s.signed(&s.admin, "set_vault", (vault,).into_val(&s.env));
        assert_err(client.try_set_vault(vault), PtsiError::VaultAlreadySet);
    }
    assert_eq!(s.ptsi.vault(), Some(s.vault.clone()));
}

#[test]
fn the_vault_must_be_a_deployed_contract() {
    let s = deployed();
    let nobody = Address::generate(&s.env);
    let client = s.signed(&s.admin, "set_vault", (&nobody,).into_val(&s.env));
    assert_err(client.try_set_vault(&nobody), PtsiError::VaultNotContract);
    assert_eq!(s.ptsi.vault(), None);
}

// ---------- Supply ----------

#[test]
fn nobody_mints_or_burns_before_the_vault_is_set() {
    let s = deployed();
    s.env.mock_all_auths();
    let user = Address::generate(&s.env);
    let not_set = PtsiError::VaultNotSet;
    assert_err(s.ptsi.try_mint(&user, &1), not_set);
    assert_err(s.ptsi.try_burn_from_vault(&user, &1), not_set);
}

#[test]
fn the_vault_mints_and_burns() {
    let s = setup();
    let user = s.holder(5 * UNIT);
    assert_eq!(s.ptsi.balance(&user), 5 * UNIT);
    assert_eq!(s.ptsi.total_supply(), 5 * UNIT);

    s.vault().burn(&s.ptsi.address, &user, &(5 * UNIT - 1));
    assert_eq!(s.ptsi.balance(&user), 1);
    assert_eq!(s.ptsi.total_supply(), 1);
}

#[test]
fn nobody_else_mints_or_burns() {
    let s = setup();
    let user = s.holder(UNIT);
    let mallory = Address::generate(&s.env);
    // Neither the admin, the holder nor a stranger, each really signing.
    for who in [&s.admin, &user, &mallory] {
        let args = || (&user, 1i128).into_val(&s.env);
        assert_unauthorized(s.signed(who, "mint", args()).try_mint(&user, &1));
        let client = s.signed(who, "burn_from_vault", args());
        assert_unauthorized(client.try_burn_from_vault(&user, &1));
    }
    // Nor another contract with the same code as the vault.
    s.env.set_auths(&[]);
    let other = FakeVaultClient::new(&s.env, &s.env.register(FakeVault, ()));
    assert!(other.try_mint(&s.ptsi.address, &user, &1).is_err());
    assert!(other.try_burn(&s.ptsi.address, &user, &1).is_err());
    assert_eq!(s.ptsi.balance(&user), UNIT);
    assert_eq!(s.ptsi.total_supply(), UNIT);
}

#[test]
fn mint_and_burn_reject_bad_amounts() {
    let s = setup();
    let user = s.holder(UNIT);
    let other = Address::generate(&s.env);
    s.env.mock_all_auths();
    let negative = FungibleTokenError::LessThanZero;
    for amount in [-1, i128::MIN] {
        assert_err(s.ptsi.try_mint(&user, &amount), negative);
        assert_err(s.ptsi.try_burn_from_vault(&user, &amount), negative);
    }
    assert_err(
        s.ptsi.try_burn_from_vault(&user, &(UNIT + 1)),
        FungibleTokenError::InsufficientBalance,
    );
    // The supply overflows even though the balance of `other` would not.
    assert_err(
        s.ptsi.try_mint(&other, &i128::MAX),
        FungibleTokenError::MathOverflow,
    );
    assert_eq!(s.ptsi.balance(&user), UNIT);
    assert_eq!(s.ptsi.balance(&other), 0);
    assert_eq!(s.ptsi.total_supply(), UNIT);
}

// ---------- Transfers and approvals ----------

#[test]
fn holders_transfer_and_nobody_else_can() {
    let s = setup();
    let user = s.holder(UNIT);
    let to = Address::generate(&s.env);
    let args = || (&user, &to, UNIT).into_val(&s.env);

    let as_to = s.signed(&to, "transfer", args());
    assert_unauthorized(as_to.try_transfer(&user, &to, &UNIT));
    s.signed(&user, "transfer", args())
        .transfer(&user, &to, &UNIT);

    assert_eq!(s.ptsi.balance(&user), 0);
    assert_eq!(s.ptsi.balance(&to), UNIT);
    assert_eq!(s.ptsi.total_supply(), UNIT);
}

#[test]
fn approvals_are_spent_and_expire() {
    let s = setup();
    let user = s.holder(UNIT);
    let (spender, to) = (Address::generate(&s.env), Address::generate(&s.env));
    s.env.mock_all_auths();
    let expiry = s.env.ledger().sequence() + 10;
    let over = FungibleTokenError::InsufficientAllowance;

    s.ptsi.approve(&user, &spender, &100, &expiry);
    assert_err(
        s.ptsi.try_transfer_from(&spender, &user, &to, &101),
        FungibleTokenError::InsufficientAllowance,
    );
    s.ptsi.transfer_from(&spender, &user, &to, &60);
    assert_eq!(s.ptsi.allowance(&user, &spender), 40);
    assert_eq!(s.ptsi.balance(&to), 60);

    s.env.ledger().set_sequence_number(expiry + 1);
    assert_err(s.ptsi.try_transfer_from(&spender, &user, &to, &1), over);
}

#[test]
fn transfers_and_approvals_reject_bad_amounts() {
    let s = setup();
    let user = s.holder(UNIT);
    let to = Address::generate(&s.env);
    s.env.mock_all_auths();
    let negative = FungibleTokenError::LessThanZero;
    assert_err(s.ptsi.try_transfer(&user, &to, &-1), negative);
    assert_err(s.ptsi.try_transfer_from(&to, &user, &to, &-1), negative);
    assert_err(s.ptsi.try_approve(&user, &to, &-1, &100), negative);
    assert_err(
        s.ptsi.try_transfer(&user, &to, &(UNIT + 1)),
        FungibleTokenError::InsufficientBalance,
    );
    assert_eq!(s.ptsi.balance(&user), UNIT);
}

// ---------- Lifetime of the storage ----------

/// About 30 days, not the network's maximum, and only when less than about 7
/// days remain. The ledgers are written out so that a change is noticed.
#[test]
fn minting_and_burning_keep_the_contract_alive_for_30_days() {
    const THIRTY_DAYS: u32 = 518_400;
    const SEVEN_DAYS: u32 = 120_960;
    let s = setup();
    let left = || {
        s.env
            .as_contract(&s.ptsi.address, || s.env.storage().instance().get_ttl())
    };
    let pass = |ledgers: u32| {
        let sequence = s.env.ledger().sequence();
        s.env.ledger().set_sequence_number(sequence + ledgers);
    };
    assert_eq!(left(), THIRTY_DAYS, "set_vault");
    pass(100);
    let user = s.holder(UNIT);
    assert_eq!(left(), THIRTY_DAYS - 100, "too soon to extend");
    pass(THIRTY_DAYS - 100 - SEVEN_DAYS - 1);
    s.holder(UNIT);
    assert_eq!(left(), SEVEN_DAYS + 1);
    pass(2);
    s.vault().burn(&s.ptsi.address, &user, &1);
    assert_eq!(left(), THIRTY_DAYS);
}
