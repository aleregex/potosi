extern crate std;

use proptest::prelude::*;
use soroban_sdk::{
    contract, contractimpl,
    testutils::{Address as _, Events as _, Ledger as _, MockAuth, MockAuthInvoke},
    Address, Env, Error, Event, IntoVal, InvokeError, String, Val, Vec,
};
use stellar_tokens::fungible::{emit_mint, FungibleTokenError};

use crate::*;

const UNIT: i128 = 10_000_000;
const CAP: i128 = 1_000 * UNIT;

/// A contract that only exists to own a balance.
#[contract]
struct Holder;

#[contractimpl]
impl Holder {}

struct Setup {
    env: Env,
    id: Address,
    issuer: Address,
    bond: TestBondClient<'static>,
}

fn env() -> Env {
    Env::new_with_config(soroban_sdk::testutils::EnvTestConfig {
        capture_snapshot_at_drop: false,
    })
}

fn deploy(env: &Env, auth_required: bool, testnet: bool, cap: i128) -> (Address, Address) {
    let issuer = Address::generate(env);
    let id = env.register(
        TestBond,
        (
            issuer.clone(),
            String::from_str(env, "Potosi Test Bond"),
            String::from_str(env, "TBOND"),
            auth_required,
            testnet,
            cap,
        ),
    );
    (id, issuer)
}

fn setup_with(auth_required: bool, testnet: bool) -> Setup {
    let env = env();
    let (id, issuer) = deploy(&env, auth_required, testnet, CAP);
    env.mock_all_auths();
    let bond = TestBondClient::new(&env, &id);
    Setup {
        env,
        id,
        issuer,
        bond,
    }
}

fn setup() -> Setup {
    setup_with(false, true)
}

impl Setup {
    fn user(&self) -> Address {
        Address::generate(&self.env)
    }

    fn funded(&self, amount: i128) -> Address {
        let user = self.user();
        self.bond.mint(&user, &amount);
        user
    }
}

fn assert_err<T: core::fmt::Debug, C: core::fmt::Debug>(
    result: Result<Result<T, C>, Result<Error, InvokeError>>,
    expected: impl Into<Error>,
) {
    match result {
        Err(Ok(error)) => assert_eq!(error, expected.into()),
        other => panic!("expected a contract error, got {other:?}"),
    }
}

const FROZEN: BondError = BondError::AccountFrozen;
const UNAUTHORIZED: BondError = BondError::NotAuthorized;
const NO_BALANCE: FungibleTokenError = FungibleTokenError::InsufficientBalance;
const NO_ALLOWANCE: FungibleTokenError = FungibleTokenError::InsufficientAllowance;
const NEGATIVE: FungibleTokenError = FungibleTokenError::LessThanZero;

// ---------- Constructor and views ----------

#[test]
fn constructor_sets_metadata_and_flags() {
    let s = setup();
    assert_eq!(s.bond.decimals(), 7);
    assert_eq!(s.bond.name(), String::from_str(&s.env, "Potosi Test Bond"));
    assert_eq!(s.bond.symbol(), String::from_str(&s.env, "TBOND"));
    assert!(!s.bond.auth_required());
    assert!(setup_with(true, false).bond.auth_required());
}

#[test]
#[should_panic(expected = "Error(Contract, #202)")]
fn constructor_rejects_negative_faucet_cap() {
    deploy(&env(), false, true, -1);
}

#[test]
fn unknown_addresses_have_nothing() {
    let s = setup();
    let user = s.user();
    assert_eq!(s.bond.balance(&user), 0);
    assert_eq!(s.bond.allowance(&user, &s.user()), 0);
    assert!(!s.bond.is_frozen(&user));
    assert!(s.bond.authorized(&user));
    assert!(!s.bond.is_authorized(&user));
}

// ---------- Mint ----------

#[test]
fn mint_credits_the_account_and_rejects_negative() {
    let s = setup();
    let user = s.funded(5 * UNIT);
    assert_eq!(s.bond.balance(&user), 5 * UNIT);
    assert_err(s.bond.try_mint(&user, &-1), NEGATIVE);
    assert_eq!(s.bond.balance(&user), 5 * UNIT);
}

#[test]
fn mint_rejects_balance_overflow() {
    let s = setup();
    let user = s.funded(i128::MAX);
    assert_err(s.bond.try_mint(&user, &1), FungibleTokenError::MathOverflow);
}

// ---------- Transfers ----------

#[test]
fn transfer_moves_balance() {
    let s = setup();
    let (a, b) = (s.funded(10), s.user());
    s.bond.transfer(&a, &b, &4);
    assert_eq!((s.bond.balance(&a), s.bond.balance(&b)), (6, 4));
    s.bond.transfer(&a, &b, &6);
    assert_eq!((s.bond.balance(&a), s.bond.balance(&b)), (0, 10));
}

#[test]
fn transfer_edge_amounts() {
    let s = setup();
    let (a, b) = (s.funded(10), s.user());
    assert_err(s.bond.try_transfer(&a, &b, &11), NO_BALANCE);
    assert_err(s.bond.try_transfer(&a, &b, &-1), NEGATIVE);
    s.bond.transfer(&a, &b, &0);
    assert_eq!((s.bond.balance(&a), s.bond.balance(&b)), (10, 0));
}

#[test]
fn transfer_to_self() {
    let s = setup();
    let a = s.funded(10);
    s.bond.transfer(&a, &a, &10);
    assert_eq!(s.bond.balance(&a), 10);
    assert_err(s.bond.try_transfer(&a, &a, &11), NO_BALANCE);
}

#[test]
fn transfer_needs_the_sender_auth() {
    let s = setup();
    let (a, b) = (s.funded(10), s.user());
    s.env.set_auths(&[]);
    assert!(s.bond.try_transfer(&a, &b, &1).is_err());
    assert_eq!(s.bond.balance(&a), 10);
}

// ---------- Approvals ----------

#[test]
fn approve_and_spend() {
    let s = setup();
    let (owner, spender, to) = (s.funded(10), s.user(), s.user());
    s.bond.approve(&owner, &spender, &7, &100);
    s.bond.transfer_from(&spender, &owner, &to, &3);
    s.bond.burn_from(&spender, &owner, &2);
    assert_eq!(s.bond.allowance(&owner, &spender), 2);
    assert_eq!((s.bond.balance(&owner), s.bond.balance(&to)), (5, 3));
    assert_err(
        s.bond.try_transfer_from(&spender, &owner, &to, &3),
        NO_ALLOWANCE,
    );
    assert_err(s.bond.try_burn_from(&spender, &owner, &3), NO_ALLOWANCE);
    assert_err(
        s.bond.try_transfer_from(&spender, &owner, &to, &-1),
        NEGATIVE,
    );
    assert_err(s.bond.try_burn_from(&spender, &owner, &-1), NEGATIVE);
}

#[test]
fn allowance_does_not_cover_a_missing_balance() {
    let s = setup();
    let (owner, spender) = (s.funded(1), s.user());
    s.bond.approve(&owner, &spender, &5, &100);
    assert_err(
        s.bond.try_transfer_from(&spender, &owner, &spender, &2),
        NO_BALANCE,
    );
    assert_eq!(s.bond.allowance(&owner, &spender), 5);
}

#[test]
fn approve_rejects_bad_arguments() {
    let s = setup();
    let (owner, spender) = (s.funded(10), s.user());
    s.env.ledger().set_sequence_number(50);
    assert_err(s.bond.try_approve(&owner, &spender, &-1, &100), NEGATIVE);
    assert_err(
        s.bond.try_approve(&owner, &spender, &1, &49),
        FungibleTokenError::InvalidLiveUntilLedger,
    );
}

#[test]
fn allowance_expires() {
    let s = setup();
    let (owner, spender, to) = (s.funded(10), s.user(), s.user());
    s.bond.approve(&owner, &spender, &10, &100);
    // Still usable on the last ledger.
    s.env.ledger().set_sequence_number(100);
    s.bond.transfer_from(&spender, &owner, &to, &1);
    s.env.ledger().set_sequence_number(101);
    assert_eq!(s.bond.allowance(&owner, &spender), 0);
    assert_err(
        s.bond.try_transfer_from(&spender, &owner, &to, &1),
        NO_ALLOWANCE,
    );
    assert_err(s.bond.try_burn_from(&spender, &owner, &1), NO_ALLOWANCE);
}

#[test]
fn burn_reduces_balance() {
    let s = setup();
    let user = s.funded(10);
    s.bond.burn(&user, &4);
    assert_eq!(s.bond.balance(&user), 6);
    assert_err(s.bond.try_burn(&user, &7), NO_BALANCE);
    assert_err(s.bond.try_burn(&user, &-1), NEGATIVE);
}

// ---------- Issuer only ----------

/// Calls `function` signed only by a stranger (rejected), then only by the
/// issuer (accepted). No blanket auth mocking.
fn assert_issuer_only(s: &Setup, function: &str, args: Vec<Val>) {
    let invoke = MockAuthInvoke {
        contract: &s.id,
        fn_name: function,
        args: args.clone(),
        sub_invokes: &[],
    };
    let stranger = s.user();
    let name = soroban_sdk::Symbol::new(&s.env, function);

    s.env.set_auths(&[]);
    let unsigned = s
        .env
        .try_invoke_contract::<Val, Error>(&s.id, &name, args.clone());
    assert!(unsigned.is_err(), "{function} accepted an unsigned call");

    s.env.mock_auths(&[MockAuth {
        address: &stranger,
        invoke: &invoke,
    }]);
    let forged = s
        .env
        .try_invoke_contract::<Val, Error>(&s.id, &name, args.clone());
    assert!(forged.is_err(), "{function} accepted a non-issuer");

    s.env.mock_auths(&[MockAuth {
        address: &s.issuer,
        invoke: &invoke,
    }]);
    let signed = s.env.try_invoke_contract::<Val, Error>(&s.id, &name, args);
    assert!(signed.is_ok(), "{function} rejected the issuer: {signed:?}");
}

#[test]
fn issuer_functions_reject_everyone_else() {
    let s = setup();
    let e = &s.env;
    let user = s.funded(10);
    let amount = 1_i128;
    s.env.set_auths(&[]);

    assert_issuer_only(&s, "mint", (user.clone(), amount).into_val(e));
    assert_issuer_only(&s, "set_authorized", (user.clone(), true).into_val(e));
    assert_issuer_only(&s, "set_auth_required", (true,).into_val(e));
    assert_issuer_only(&s, "freeze", (user.clone(),).into_val(e));
    assert_issuer_only(&s, "unfreeze", (user.clone(),).into_val(e));
    assert_issuer_only(&s, "clawback", (user.clone(), amount).into_val(e));
}

// ---------- Freeze ----------

#[test]
fn frozen_account_cannot_move_anything() {
    let s = setup();
    let (frozen, other, spender) = (s.funded(10), s.funded(10), s.user());
    s.bond.approve(&frozen, &spender, &10, &100);
    s.bond.approve(&other, &spender, &10, &100);
    s.bond.approve(&other, &frozen, &10, &100);
    s.bond.freeze(&frozen);
    assert!(s.bond.is_frozen(&frozen));

    // Cannot send or burn.
    assert_err(s.bond.try_transfer(&frozen, &other, &1), FROZEN);
    assert_err(s.bond.try_burn(&frozen, &1), FROZEN);
    // Cannot receive.
    assert_err(s.bond.try_transfer(&other, &frozen, &1), FROZEN);
    assert_err(
        s.bond.try_transfer_from(&spender, &other, &frozen, &1),
        FROZEN,
    );
    assert_err(s.bond.try_mint(&frozen, &1), FROZEN);
    assert_err(s.bond.try_faucet(&frozen, &1), FROZEN);
    // Its approvals cannot be spent, and it cannot spend others'.
    assert_err(
        s.bond.try_transfer_from(&spender, &frozen, &other, &1),
        FROZEN,
    );
    assert_err(s.bond.try_burn_from(&spender, &frozen, &1), FROZEN);
    assert_err(
        s.bond.try_transfer_from(&frozen, &other, &spender, &1),
        FROZEN,
    );
    assert_err(s.bond.try_burn_from(&frozen, &other, &1), FROZEN);
    assert_eq!(s.bond.balance(&frozen), 10);
    assert_eq!(s.bond.balance(&other), 10);

    s.bond.unfreeze(&frozen);
    assert!(!s.bond.is_frozen(&frozen));
    s.bond.transfer(&frozen, &other, &1);
    s.bond.transfer(&other, &frozen, &1);
    s.bond.transfer_from(&spender, &frozen, &other, &1);
    s.bond.burn_from(&spender, &frozen, &1);
    assert_eq!(s.bond.balance(&frozen), 8);
}

#[test]
fn frozen_contract_cannot_send_or_receive() {
    let s = setup();
    let holder = s.env.register(Holder, ());
    let user = s.funded(10);
    s.bond.transfer(&user, &holder, &5);
    s.bond.freeze(&holder);
    assert_err(s.bond.try_transfer(&holder, &user, &1), FROZEN);
    assert_err(s.bond.try_transfer(&user, &holder, &1), FROZEN);
}

/// The vault asks `authorized`. Like a Stellar Asset Contract's, it follows
/// the freeze of one holder and not the allowlist.
#[test]
fn authorized_is_false_exactly_while_frozen() {
    let s = setup();
    let (user, other) = (s.funded(10), s.funded(10));
    s.bond.freeze(&user);
    assert!(!s.bond.authorized(&user));
    assert!(s.bond.authorized(&other));
    s.bond.unfreeze(&user);
    assert!(s.bond.authorized(&user));
    s.bond.set_auth_required(&true);
    assert!(s.bond.authorized(&user));
}

// ---------- Clawback ----------

#[test]
fn clawback_takes_from_accounts_frozen_or_not_and_contracts() {
    let s = setup();
    let account = s.funded(10);
    let frozen = s.funded(10);
    s.bond.freeze(&frozen);
    let contract = s.env.register(Holder, ());
    s.bond.mint(&contract, &10);

    for target in [&account, &frozen, &contract] {
        assert_err(s.bond.try_clawback(target, &11), NO_BALANCE);
        assert_err(s.bond.try_clawback(target, &-1), NEGATIVE);
        s.bond.clawback(target, &4);
        assert_eq!(s.bond.balance(target), 6);
    }
    assert!(s.bond.is_frozen(&frozen));
}

#[test]
fn clawback_ignores_the_allowlist() {
    let s = setup();
    let user = s.funded(10);
    s.bond.set_auth_required(&true);
    s.bond.clawback(&user, &10);
    assert_eq!(s.bond.balance(&user), 0);
}

// ---------- Allowlist ----------

#[test]
fn required_authorization_gates_both_sides() {
    let s = setup_with(true, true);
    let (a, b, spender) = (s.user(), s.user(), s.user());
    assert_err(s.bond.try_mint(&a, &10), UNAUTHORIZED);
    assert_err(s.bond.try_faucet(&a, &10), UNAUTHORIZED);

    s.bond.set_authorized(&a, &true);
    assert!(s.bond.is_authorized(&a));
    s.bond.mint(&a, &10);
    s.bond.approve(&a, &spender, &10, &100);
    assert_err(s.bond.try_transfer(&a, &b, &1), UNAUTHORIZED);
    assert_err(s.bond.try_transfer_from(&spender, &a, &b, &1), UNAUTHORIZED);

    s.bond.set_authorized(&b, &true);
    s.bond.transfer(&a, &b, &1);
    // The spender never holds the token, so it needs no authorization.
    s.bond.transfer_from(&spender, &a, &b, &1);

    s.bond.set_authorized(&a, &false);
    assert!(!s.bond.is_authorized(&a));
    assert_err(s.bond.try_transfer(&a, &b, &1), UNAUTHORIZED);
    assert_err(s.bond.try_transfer(&b, &a, &1), UNAUTHORIZED);
    assert_err(s.bond.try_transfer_from(&spender, &a, &b, &1), UNAUTHORIZED);
    assert_err(s.bond.try_burn(&a, &1), UNAUTHORIZED);
    assert_err(s.bond.try_burn_from(&spender, &a, &1), UNAUTHORIZED);
}

#[test]
fn switching_the_requirement_keeps_balances() {
    let s = setup();
    let (a, b) = (s.funded(10), s.funded(10));
    s.bond.set_auth_required(&true);
    assert_eq!((s.bond.balance(&a), s.bond.balance(&b)), (10, 10));
    assert_err(s.bond.try_transfer(&a, &b, &1), UNAUTHORIZED);
    s.bond.set_auth_required(&false);
    s.bond.transfer(&a, &b, &1);
    assert_eq!((s.bond.balance(&a), s.bond.balance(&b)), (9, 11));
}

// ---------- Faucet ----------

#[test]
fn faucet_caps_each_account_for_life() {
    let s = setup();
    let (a, b) = (s.user(), s.user());
    s.bond.faucet(&a, &(CAP - 1));
    assert_err(s.bond.try_faucet(&a, &2), BondError::FaucetCapReached);
    s.bond.faucet(&a, &1);
    assert_eq!(s.bond.balance(&a), CAP);
    // Spending the bonds does not restore the allowance.
    s.bond.transfer(&a, &b, &CAP);
    assert_err(s.bond.try_faucet(&a, &1), BondError::FaucetCapReached);
    // Another account has its own cap.
    s.bond.faucet(&b, &CAP);
    assert_err(
        s.bond.try_faucet(&s.user(), &(CAP + 1)),
        BondError::FaucetCapReached,
    );
    assert_err(
        s.bond.try_faucet(&b, &i128::MAX),
        BondError::FaucetCapReached,
    );
}

#[test]
fn faucet_rejects_negative_and_unsigned_requests() {
    let s = setup();
    let user = s.user();
    s.bond.faucet(&user, &CAP);
    // A negative request must not give back cap.
    assert_err(s.bond.try_faucet(&user, &-1), NEGATIVE);
    assert_err(s.bond.try_faucet(&user, &1), BondError::FaucetCapReached);
    s.env.set_auths(&[]);
    assert!(s.bond.try_faucet(&s.user(), &1).is_err());
}

#[test]
fn faucet_is_off_without_the_testnet_flag() {
    let s = setup_with(false, false);
    let user = s.user();
    assert_err(s.bond.try_faucet(&user, &1), BondError::FaucetDisabled);
    assert_eq!(s.bond.balance(&user), 0);
}

// ---------- Events ----------

/// Asserts that the last invocation emitted exactly `event`.
fn assert_event(s: &Setup, event: &impl Event) {
    assert_eq!(s.env.events().all(), [event.to_xdr(&s.env, &s.id)]);
}

#[test]
fn issuer_actions_emit_events() {
    let s = setup();
    let user = s.user();

    s.bond.mint(&user, &10);
    let events = s.env.events().all();
    s.env.as_contract(&s.id, || emit_mint(&s.env, &user, 10));
    assert_eq!(events, s.env.events().all());

    for authorized in [true, false] {
        s.bond.set_authorized(&user, &authorized);
        let addr = user.clone();
        assert_event(&s, &SetAuthorized { addr, authorized });
    }
    for required in [true, false] {
        s.bond.set_auth_required(&required);
        assert_event(&s, &SetAuthRequired { required });
    }
    s.bond.freeze(&user);
    assert_event(&s, &Freeze { addr: user.clone() });
    s.bond.unfreeze(&user);
    assert_event(&s, &Unfreeze { addr: user.clone() });
    s.bond.clawback(&user, &3);
    assert_event(
        &s,
        &Clawback {
            from: user.clone(),
            amount: 3,
        },
    );
}

#[test]
fn rejected_actions_emit_nothing() {
    let s = setup();
    let user = s.user();
    assert!(s.bond.try_clawback(&user, &1).is_err());
    assert_eq!(s.env.events().all().events().len(), 0);
}

// ---------- Supply invariant ----------

#[derive(Clone, Debug)]
enum Op {
    Mint(usize, i128),
    Transfer(usize, usize, i128),
    Burn(usize, i128),
    Clawback(usize, i128),
    Freeze(usize),
    Unfreeze(usize),
}

const ACCOUNTS: usize = 4;

fn op() -> impl Strategy<Value = Op> {
    let who = 0..ACCOUNTS;
    let amount = -5_i128..100;
    prop_oneof![
        (who.clone(), amount.clone()).prop_map(|(a, n)| Op::Mint(a, n)),
        (who.clone(), who.clone(), amount.clone()).prop_map(|(a, b, n)| Op::Transfer(a, b, n)),
        (who.clone(), amount.clone()).prop_map(|(a, n)| Op::Burn(a, n)),
        (who.clone(), amount).prop_map(|(a, n)| Op::Clawback(a, n)),
        who.clone().prop_map(Op::Freeze),
        who.prop_map(Op::Unfreeze),
    ]
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(64))]

    /// Balances always add up to minted - burned - clawed back, and every
    /// operation succeeds exactly when a simple model says it should.
    #[test]
    fn balances_match_supply(ops in proptest::collection::vec(op(), 1..60)) {
        let s = setup();
        let users: std::vec::Vec<Address> = (0..ACCOUNTS).map(|_| s.user()).collect();
        let mut balances = [0_i128; ACCOUNTS];
        let mut frozen = [false; ACCOUNTS];
        let (mut minted, mut burned, mut clawed) = (0_i128, 0_i128, 0_i128);

        for op in ops {
            match op {
                Op::Mint(a, n) => {
                    let ok = s.bond.try_mint(&users[a], &n).is_ok();
                    prop_assert_eq!(ok, n >= 0 && !frozen[a]);
                    if ok {
                        balances[a] += n;
                        minted += n;
                    }
                }
                Op::Transfer(a, b, n) => {
                    let ok = s.bond.try_transfer(&users[a], &users[b], &n).is_ok();
                    prop_assert_eq!(
                        ok,
                        n >= 0 && n <= balances[a] && !frozen[a] && !frozen[b]
                    );
                    if ok {
                        balances[a] -= n;
                        balances[b] += n;
                    }
                }
                Op::Burn(a, n) => {
                    let ok = s.bond.try_burn(&users[a], &n).is_ok();
                    prop_assert_eq!(ok, n >= 0 && n <= balances[a] && !frozen[a]);
                    if ok {
                        balances[a] -= n;
                        burned += n;
                    }
                }
                Op::Clawback(a, n) => {
                    let ok = s.bond.try_clawback(&users[a], &n).is_ok();
                    prop_assert_eq!(ok, n >= 0 && n <= balances[a]);
                    if ok {
                        balances[a] -= n;
                        clawed += n;
                    }
                }
                Op::Freeze(a) => {
                    s.bond.freeze(&users[a]);
                    frozen[a] = true;
                }
                Op::Unfreeze(a) => {
                    s.bond.unfreeze(&users[a]);
                    frozen[a] = false;
                }
            }
            let mut sum = 0;
            for (i, user) in users.iter().enumerate() {
                let balance = s.bond.balance(user);
                prop_assert_eq!(balance, balances[i]);
                prop_assert_eq!(s.bond.is_frozen(user), frozen[i]);
                prop_assert_eq!(s.bond.authorized(user), !frozen[i]);
                sum += balance;
            }
            prop_assert_eq!(sum, minted - burned - clawed);
        }
    }
}
