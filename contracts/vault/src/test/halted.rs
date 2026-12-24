//! Every function, one by one, in the four situations that stop some of
//! them: the vault frozen, one position frozen, exit-only, and a loss nobody
//! has booked.

use soroban_sdk::{vec, Address};

use super::*;

/// One call of each function that changes something, set up to succeed.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Call {
    User(Op),
    /// The target is `Scene::risky`.
    RedeemFrom,
    /// Closes `Scene::risky`, reported a day before.
    Close,
    Sync,
    Pause,
    SetExitOnly,
    WriteOffLoss,
    ReleasePosition,
    /// By the agent of `Scene::user`.
    AgentTopup,
    AgentRepay,
    SetAgent,
    RevokeAgent,
}

struct Scene {
    s: Setup,
    /// 1,000 bonds, owes 100 PTSI and holds them.
    user: Address,
    /// Exactly at the limit before the price fell, over the close line since,
    /// and already reported.
    risky: Address,
    /// Holds enough PTSI for a redemption or a closing.
    caller: Address,
    agent: Address,
}

impl Scene {
    fn new() -> Self {
        let s = Setup::new();
        let user = s.position(1_000 * UNIT, 100 * UNIT);
        let risky = s.position(1_000 * UNIT, LIMIT_1000);
        let caller = s.holder(2 * LIMIT_1000);
        s.fund_reserve(10 * UNIT);
        let agent = s.user(0);
        s.vault.set_agent(&user, &agent, &LIMITS);
        s.approve(&user, 100 * UNIT);
        // Far enough that `risky` is still over the line after `RedeemFrom`.
        // Three reports, one an hour.
        s.at(39 * HOUR);
        s.move_nav(10_600_000);
        s.vault.close(&caller, &risky);
        s.at(66 * HOUR);
        Self {
            s,
            user,
            risky,
            caller,
            agent,
        }
    }

    fn run(&self, call: Call) -> Outcome {
        match call {
            Call::User(op) => self.s.run(op, &self.user, UNIT),
            Call::RedeemFrom => self.s.redeem_from(&self.caller, 100 * UNIT, &self.risky),
            Call::Close => self.s.close(&self.caller, &self.risky),
            Call::Sync => self
                .s
                .invoke("sync_freeze", vec![&self.s.env, self.user.to_val()]),
            Call::Pause => self.s.invoke("pause", vec![&self.s.env]),
            Call::SetExitOnly => {
                let args = vec![&self.s.env, false.into()];
                self.s.invoke("set_exit_only", args)
            }
            Call::WriteOffLoss => self.s.invoke("write_off_loss", vec![&self.s.env]),
            Call::ReleasePosition => {
                let args = vec![&self.s.env, self.caller.to_val()];
                self.s.invoke("release_position", args)
            }
            Call::AgentTopup => self.s.agent_topup(&self.agent, &self.user, UNIT),
            Call::AgentRepay => self.s.agent_repay(&self.agent, &self.user, UNIT),
            Call::SetAgent => self.s.set_agent(&self.user, &self.agent, &LIMITS),
            Call::RevokeAgent => self
                .s
                .invoke("revoke_agent", vec![&self.s.env, self.user.to_val()]),
        }
    }

    fn snapshot(&self) -> [State; 3] {
        [&self.user, &self.risky, &self.caller].map(|user| self.s.state(user))
    }

    /// `None`: it works. Otherwise the exact error, and nothing changed.
    #[track_caller]
    fn check(&self, call: Call, error: Option<Error>) {
        let before = self.snapshot();
        let outcome = self.run(call);
        match error {
            None => {
                assert_eq!(outcome, Ok(()), "{call:?}");
                if call == Call::Close {
                    assert_eq!(self.s.vault.position(&self.risky).debt, 0);
                }
            }
            Some(error) => {
                assert_eq!(outcome, Err(error.into()), "{call:?}");
                assert_eq!(self.snapshot(), before, "{call:?} changed something");
            }
        }
    }
}

/// One test per function: what `$halt` makes of it, and that the same call
/// works once `$resume` lifts the situation.
macro_rules! each_function {
    ($situation:ident, $halt:expr, $resume:expr, $($name:ident: $call:expr => $error:expr;)*) => {
        mod $situation {
            use super::*;

            $(
                #[test]
                fn $name() {
                    let t = Scene::new();
                    let (halt, resume): (fn(&Scene), fn(&Scene)) = ($halt, $resume);
                    halt(&t);
                    t.check($call, $error);
                    resume(&t);
                    if $error.is_some() {
                        t.check($call, None);
                    }
                }
            )*
        }
    };
}

const VAULT: Option<Error> = Some(Error::VaultFrozen);
const POSITION: Option<Error> = Some(Error::PositionFrozen);
const UNBOOKED: Option<Error> = Some(Error::UnbookedLoss);
const EXIT: Option<Error> = Some(Error::ExitOnly);
const WORKS: Option<Error> = None;

each_function! {
    vault_frozen,
    |t| t.s.bond.freeze(&t.s.vault.address),
    |t| t.s.bond.unfreeze(&t.s.vault.address),
    deposit_stops: Call::User(Op::Deposit) => VAULT;
    agent_topup_stops: Call::AgentTopup => VAULT;
    agent_repay_works: Call::AgentRepay => WORKS;
    set_agent_works: Call::SetAgent => WORKS;
    revoke_agent_works: Call::RevokeAgent => WORKS;
    mint_stops: Call::User(Op::Mint) => VAULT;
    pay_stops: Call::User(Op::Pay) => VAULT;
    sell_stops: Call::User(Op::Sell) => VAULT;
    withdraw_stops: Call::User(Op::Withdraw) => VAULT;
    redeem_stops: Call::User(Op::Redeem) => VAULT;
    redeem_from_stops: Call::RedeemFrom => VAULT;
    close_stops: Call::Close => VAULT;
    repay_works: Call::User(Op::Repay) => WORKS;
    sync_freeze_works: Call::Sync => WORKS;
    write_off_loss_works: Call::WriteOffLoss => WORKS;
    release_position_works: Call::ReleasePosition => WORKS;
    pause_works: Call::Pause => WORKS;
}

// The user of every call is the frozen one: also as the caller of `redeem`.
each_function! {
    position_frozen,
    |t| { t.s.bond.freeze(&t.user); t.s.bond.freeze(&t.risky) },
    |t| { t.s.bond.unfreeze(&t.user); t.s.bond.unfreeze(&t.risky) },
    deposit_stops: Call::User(Op::Deposit) => POSITION;
    agent_topup_stops: Call::AgentTopup => POSITION;
    agent_repay_works: Call::AgentRepay => WORKS;
    set_agent_works: Call::SetAgent => WORKS;
    revoke_agent_works: Call::RevokeAgent => WORKS;
    mint_stops: Call::User(Op::Mint) => POSITION;
    pay_stops: Call::User(Op::Pay) => POSITION;
    sell_stops: Call::User(Op::Sell) => POSITION;
    withdraw_stops: Call::User(Op::Withdraw) => POSITION;
    redeem_by_the_frozen_user_stops: Call::User(Op::Redeem) => POSITION;
    being_a_target_stops: Call::RedeemFrom => Some(Error::TargetNotEligible);
    being_closed_stops: Call::Close => POSITION;
    repay_works: Call::User(Op::Repay) => WORKS;
    sync_freeze_works: Call::Sync => WORKS;
    write_off_loss_works: Call::WriteOffLoss => WORKS;
    release_position_works: Call::ReleasePosition => WORKS;
}

each_function! {
    exit_only,
    |t| t.s.vault.set_exit_only(&true),
    |t| t.s.vault.set_exit_only(&false),
    deposit_stops: Call::User(Op::Deposit) => EXIT;
    agent_topup_stops: Call::AgentTopup => EXIT;
    agent_repay_works: Call::AgentRepay => WORKS;
    set_agent_works: Call::SetAgent => WORKS;
    revoke_agent_works: Call::RevokeAgent => WORKS;
    mint_stops: Call::User(Op::Mint) => EXIT;
    pay_stops: Call::User(Op::Pay) => EXIT;
    sell_stops: Call::User(Op::Sell) => EXIT;
    withdraw_works: Call::User(Op::Withdraw) => WORKS;
    redeem_works: Call::User(Op::Redeem) => WORKS;
    redeem_from_works: Call::RedeemFrom => WORKS;
    close_works: Call::Close => WORKS;
    repay_works: Call::User(Op::Repay) => WORKS;
    sync_freeze_works: Call::Sync => WORKS;
    write_off_loss_works: Call::WriteOffLoss => WORKS;
    release_position_works: Call::ReleasePosition => WORKS;
    pause_works: Call::Pause => WORKS;
}

each_function! {
    loss_unbooked,
    |t| t.s.bond.clawback(&t.s.vault.address, &1),
    |t| t.s.vault.write_off_loss(),
    withdraw_stops: Call::User(Op::Withdraw) => UNBOOKED;
    redeem_stops: Call::User(Op::Redeem) => UNBOOKED;
    redeem_from_stops: Call::RedeemFrom => UNBOOKED;
    close_stops: Call::Close => UNBOOKED;
    mint_stops: Call::User(Op::Mint) => UNBOOKED;
    pay_stops: Call::User(Op::Pay) => UNBOOKED;
    sell_stops: Call::User(Op::Sell) => UNBOOKED;
    repay_works: Call::User(Op::Repay) => WORKS;
    deposit_works: Call::User(Op::Deposit) => WORKS;
    agent_topup_works: Call::AgentTopup => WORKS;
    agent_repay_works: Call::AgentRepay => WORKS;
    set_agent_works: Call::SetAgent => WORKS;
    revoke_agent_works: Call::RevokeAgent => WORKS;
    sync_freeze_works: Call::Sync => WORKS;
    write_off_loss_works: Call::WriteOffLoss => WORKS;
    release_position_works: Call::ReleasePosition => WORKS;
    pause_works: Call::Pause => WORKS;
    set_exit_only_works: Call::SetExitOnly => WORKS;
}

/// After the freeze checks, and before anything that needs a price.
#[test]
fn an_unbooked_loss_is_checked_between_the_freezes_and_the_price() {
    let t = Scene::new();
    t.s.bond.clawback(&t.s.vault.address, &1);
    t.s.at(200 * HOUR);
    let outgoing = [Op::Mint, Op::Pay, Op::Sell, Op::Withdraw, Op::Redeem];
    let all = |error| {
        for op in outgoing {
            t.check(Call::User(op), Some(error));
        }
        t.check(Call::RedeemFrom, Some(error));
        t.check(Call::Close, Some(error));
    };
    all(Error::UnbookedLoss);
    t.s.bond.freeze(&t.user);
    t.s.bond.freeze(&t.caller);
    all(Error::PositionFrozen);
    t.s.bond.freeze(&t.s.vault.address);
    all(Error::VaultFrozen);
}

/// A position that lost collateral is as halted as one the issuer has frozen
/// right now, also after the issuer unfroze the user.
#[test]
fn a_clawed_back_position_is_halted_function_by_function() {
    let t = Scene::new();
    for user in [&t.user, &t.risky] {
        t.s.bond.freeze(user);
        t.s.bond.clawback(&t.s.vault.address, &UNIT);
        t.s.vault.sync_freeze(user);
        t.s.bond.unfreeze(user);
        t.s.vault.sync_freeze(user);
        assert_eq!(t.s.vault.position(user).collateral, 999 * UNIT);
    }
    for op in [Op::Deposit, Op::Mint, Op::Pay, Op::Sell, Op::Withdraw] {
        t.check(Call::User(op), POSITION);
    }
    t.check(Call::RedeemFrom, Some(Error::TargetNotEligible));
    t.check(Call::Close, POSITION);
    t.check(Call::AgentTopup, POSITION);
    t.check(Call::User(Op::Repay), None);
    t.check(Call::AgentRepay, None);
}

/// PTSI does not remember who issued it.
#[test]
fn ptsi_issued_by_a_frozen_position_redeems_against_the_reserve() {
    let t = Scene::new();
    let holder = t.s.user(0);
    t.s.ptsi.transfer(&t.user, &holder, &(5 * UNIT));
    t.s.bond.freeze(&t.user);
    t.s.bond.clawback(&t.s.vault.address, &(1_000 * UNIT));
    t.s.vault.sync_freeze(&t.user);
    assert_eq!(t.s.vault.position(&t.user).collateral, 0);
    let position = t.s.vault.position(&t.user);
    t.s.accept(Op::Redeem, &holder, 5 * UNIT);
    assert_eq!(t.s.vault.position(&t.user), position);
    assert!(t.s.bond.balance(&holder) > 0);
}

/// Freezing and unfreezing the vault costs nobody anything.
#[test]
fn after_the_vault_is_unfrozen_everything_is_as_before() {
    let t = Scene::new();
    let before = (t.snapshot(), t.s.vault.health());
    t.s.bond.freeze(&t.s.vault.address);
    t.s.vault.sync_freeze(&t.user);
    t.s.bond.unfreeze(&t.s.vault.address);
    t.s.vault.sync_freeze(&t.user);
    assert_eq!((t.snapshot(), t.s.vault.health()), before);
    for op in ALL_OPS {
        t.check(Call::User(op), None);
    }
    t.check(Call::RedeemFrom, None);
    t.check(Call::Close, None);
}

/// Where `ExitOnly` stands among the checks.
#[test]
fn exit_only_is_checked_after_the_amount_and_before_the_rest() {
    let t = Scene::new();
    t.s.vault.set_exit_only(&true);
    t.s.vault.pause();
    t.s.bond.freeze(&t.s.vault.address);
    for op in [Op::Deposit, Op::Mint, Op::Pay, Op::Sell] {
        t.s.reject(op, &t.user, 0, Error::InvalidAmount);
        t.s.reject(op, &t.user, 1, Error::ExitOnly);
    }
}

#[test]
fn exit_only_starts_off_and_only_affects_what_it_says() {
    let t = Scene::new();
    assert!(!t.s.vault.exit_only());
    t.s.vault.set_exit_only(&true);
    assert!(t.s.vault.exit_only());
    assert!(!t.s.vault.paused());
    // Setting it again is allowed and changes nothing.
    t.s.vault.set_exit_only(&true);
    assert!(t.s.vault.exit_only());
    t.s.vault.set_exit_only(&false);
    assert!(!t.s.vault.exit_only());
}
