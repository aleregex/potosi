//! Real signatures: nothing here relies on `mock_all_auths` for the call
//! being tested.

use soroban_sdk::{
    testutils::{Address as _, MockAuth, MockAuthInvoke},
    vec,
    xdr::{ScErrorCode, ScErrorType},
    Address, IntoVal, Val, Vec,
};

use super::*;

/// What the host answers when a signature is missing.
pub fn unauthorized() -> Outcome {
    let (kind, code) = (ScErrorType::Context, ScErrorCode::InvalidAction);
    Err(soroban_sdk::Error::from_type_and_code(kind, code))
}

/// The next call carries one signature: `who` approving this vault call and,
/// for a deposit, the bond transfer inside it.
pub fn sign(s: &Setup, who: &Address, function: &str, args: &Vec<Val>, transfer: Option<Vec<Val>>) {
    let nested: std::vec::Vec<_> = transfer
        .into_iter()
        .map(|args| MockAuthInvoke {
            contract: &s.bond.address,
            fn_name: "transfer",
            args,
            sub_invokes: &[],
        })
        .collect();
    s.env.mock_auths(&[MockAuth {
        address: who,
        invoke: &MockAuthInvoke {
            contract: &s.vault.address,
            fn_name: function,
            args: args.clone(),
            sub_invokes: &nested,
        },
    }]);
}

fn transfer_args(s: &Setup, user: &Address, amount: i128) -> Option<Vec<Val>> {
    Some((user, &s.vault.address, amount).into_val(&s.env))
}

/// Unsigned, signed by someone else, and signed for another amount: refused.
/// Signed by the user: accepted, with no other signature needed.
#[test]
fn every_operation_needs_exactly_the_users_signature() {
    for op in ALL_OPS {
        let s = Setup::new();
        s.fund_reserve(10 * UNIT);
        let user = s.position(1_000 * UNIT, 100 * UNIT);
        let mallory = Address::generate(&s.env);
        let before = s.state(&user);
        let (function, args) = s.call(op, &user, UNIT);
        let transfer = || match op {
            Op::Deposit | Op::Sell => transfer_args(&s, &user, UNIT),
            _ => None,
        };

        s.env.set_auths(&[]);
        assert_eq!(s.run(op, &user, UNIT), unauthorized(), "{op:?} unsigned");
        for other in [&mallory, &s.admin] {
            sign(&s, other, function, &args, transfer());
            assert_eq!(s.run(op, &user, UNIT), unauthorized(), "{op:?} forged");
        }
        sign(&s, &user, function, &args, transfer());
        assert_eq!(s.run(op, &user, UNIT + 1), unauthorized(), "{op:?} altered");
        assert_eq!(s.state(&user), before);

        sign(&s, &user, function, &args, transfer());
        assert_eq!(s.run(op, &user, UNIT), Ok(()), "{op:?} signed");
        assert_ne!(s.state(&user), before);
    }
}

/// Signing the operation is not enough: the bond asks for its own approval.
#[test]
fn a_deposit_and_a_sale_also_need_the_bond_transfer_signed() {
    let s = Setup::new();
    let user = s.user(UNIT);
    let before = s.state(&user);
    for op in [Op::Deposit, Op::Sell] {
        let (function, args) = s.call(op, &user, UNIT);
        sign(&s, &user, function, &args, None);
        assert_eq!(s.run(op, &user, UNIT), unauthorized());
        assert_eq!(s.state(&user), before);
    }
}

/// A signature for one recipient cannot be used to pay another.
#[test]
fn a_payment_cannot_be_redirected() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 0);
    let mallory = Address::generate(&s.env);
    let signed = s.call(Op::Pay, &user, UNIT).1;
    sign(&s, &user, "pay", &signed, None);
    let redirected = (&user, &mallory, UNIT).into_val(&s.env);
    assert_eq!(s.invoke("pay", redirected), unauthorized());
    assert_eq!(s.ptsi.balance(&mallory), 0);
}

/// The target does not sign, and its signature is not enough either.
#[test]
fn redeem_from_needs_exactly_the_callers_signature() {
    let s = Setup::new();
    let target = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(100 * UNIT);
    let before = (s.state(&caller), s.state(&target));
    let args: Vec<Val> = (&caller, 100 * UNIT, &target).into_val(&s.env);

    s.env.set_auths(&[]);
    let unsigned = s.redeem_from(&caller, 100 * UNIT, &target);
    assert_eq!(unsigned, unauthorized());
    for other in [&target, &s.admin] {
        sign(&s, other, "redeem_from", &args, None);
        let forged = s.redeem_from(&caller, 100 * UNIT, &target);
        assert_eq!(forged, unauthorized());
    }
    sign(&s, &caller, "redeem_from", &args, None);
    let retargeted = s.redeem_from(&caller, 100 * UNIT, &caller);
    assert_eq!(retargeted, unauthorized());
    assert_eq!((s.state(&caller), s.state(&target)), before);

    sign(&s, &caller, "redeem_from", &args, None);
    assert_eq!(s.redeem_from(&caller, 100 * UNIT, &target), Ok(()));
}

/// On a position with nothing to settle: with the right signature the call gets
/// as far as saying so.
#[test]
fn settle_needs_exactly_the_users_signature() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 100 * UNIT);
    let other = s.position(1_000 * UNIT, 100 * UNIT);
    let args: Vec<Val> = (&user, UNIT).into_val(&s.env);
    s.env.set_auths(&[]);
    assert_eq!(s.settle(&user, UNIT), unauthorized());
    for signer in [&other, &s.admin] {
        sign(&s, signer, "settle", &args, None);
        assert_eq!(s.settle(&user, UNIT), unauthorized());
    }
    sign(&s, &user, "settle", &args, None);
    assert_eq!(s.settle(&user, UNIT), Err(Error::PtsiExists.into()));
}

/// At every stage: starting the clock, and closing.
#[test]
fn close_needs_exactly_the_callers_signature() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, LIMIT_1000);
    let caller = s.holder(LIMIT_1000);
    let args: Vec<Val> = (&caller, &user).into_val(&s.env);
    s.fall_at(42 * HOUR);
    for elapsed in [42 * HOUR, 66 * HOUR] {
        s.at(elapsed);
        let before = (s.state(&caller), s.state(&user));
        s.env.set_auths(&[]);
        assert_eq!(s.close(&caller, &user), unauthorized());
        for other in [&user, &s.admin] {
            sign(&s, other, "close", &args, None);
            assert_eq!(s.close(&caller, &user), unauthorized());
        }
        assert_eq!((s.state(&caller), s.state(&user)), before);
        sign(&s, &caller, "close", &args, None);
        assert_eq!(s.close(&caller, &user), Ok(()));
        assert_ne!(s.state(&user), before.1);
    }
    assert_eq!(s.vault.position(&user).debt, 0);
}

#[test]
fn only_the_admin_pauses_and_resumes() {
    let s = Setup::new();
    let user = s.user(UNIT);
    let none: Vec<Val> = vec![&s.env];
    for (function, after) in [("pause", true), ("unpause", false)] {
        s.env.set_auths(&[]);
        assert_eq!(s.invoke(function, none.clone()), unauthorized());
        sign(&s, &user, function, &none, None);
        assert_eq!(s.invoke(function, none.clone()), unauthorized());
        assert_eq!(s.vault.paused(), !after);

        sign(&s, &s.admin, function, &none, None);
        assert_eq!(s.invoke(function, none.clone()), Ok(()));
        assert_eq!(s.vault.paused(), after);
    }
}

#[test]
fn only_the_admin_switches_exit_only() {
    let s = Setup::new();
    let user = s.user(UNIT);
    for on in [true, false] {
        let args: Vec<Val> = (on,).into_val(&s.env);
        s.env.set_auths(&[]);
        assert_eq!(s.invoke("set_exit_only", args.clone()), unauthorized());
        sign(&s, &user, "set_exit_only", &args, None);
        assert_eq!(s.invoke("set_exit_only", args.clone()), unauthorized());
        assert_eq!(s.vault.exit_only(), !on);

        sign(&s, &s.admin, "set_exit_only", &args, None);
        assert_eq!(s.invoke("set_exit_only", args), Ok(()));
        assert_eq!(s.vault.exit_only(), on);
    }
}

#[test]
fn only_the_admin_writes_off_and_releases() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 0);
    s.bond.freeze(&user);
    s.bond.clawback(&s.vault.address, &(1_000 * UNIT));
    s.vault.sync_freeze(&user);
    s.bond.unfreeze(&user);
    let other = s.position(10 * UNIT, 0);
    s.bond.clawback(&s.vault.address, &UNIT);

    let none: Vec<Val> = vec![&s.env];
    let release: Vec<Val> = vec![&s.env, user.to_val()];
    let before = (s.state(&user), s.vault.health());
    for (function, args) in [("write_off_loss", none), ("release_position", release)] {
        s.env.set_auths(&[]);
        assert_eq!(s.invoke(function, args.clone()), unauthorized());
        for forger in [&user, &other] {
            sign(&s, forger, function, &args, None);
            assert_eq!(s.invoke(function, args.clone()), unauthorized());
        }
        assert_eq!(s.vault.position(&user), before.0.position);
        if function == "write_off_loss" {
            assert_eq!((s.state(&user), s.vault.health()), before);
        }
        sign(&s, &s.admin, function, &args, None);
        assert_eq!(s.invoke(function, args), Ok(()));
    }
    assert_eq!(s.vault.health().shortfall, UNIT);
    assert_eq!(s.vault.position(&user).state, PositionState::Active);
}

/// The tokens behind the vault cannot be moved around it.
#[test]
fn nobody_reaches_the_tokens_directly() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 100 * UNIT);
    let before = s.state(&user);
    s.env.set_auths(&[]);
    assert!(s.ptsi.try_mint(&user, &1).is_err());
    assert!(s.ptsi.try_burn_from_vault(&user, &1).is_err());
    assert!(s.bond.try_transfer(&s.vault.address, &user, &1).is_err());
    assert_eq!(s.state(&user), before);
}
