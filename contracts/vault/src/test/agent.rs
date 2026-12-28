//! The agent permission: limits, days, expiry, allowance, and everything the
//! agent's key cannot do.

use proptest::{prelude::*, test_runner::TestRunner};
use soroban_sdk::{
    testutils::{Events as _, Ledger as _},
    vec, Address, Event, IntoVal, Val, Vec,
};

use super::{
    auth::{sign, unauthorized},
    *,
};
use crate::{AgentGrant, AgentLimits, AgentRepaid, AgentRevoked, AgentSet, AgentToppedUp};

const PER_OP: i128 = LIMITS.max_per_op;
const PER_DAY: i128 = LIMITS.max_per_day;
/// What the bond answers without enough allowance.
const NO_ALLOWANCE: u32 = 101;

/// A user with 1,000 bonds in, 1,000 in the wallet, 500 PTSI owed and held,
/// an agent with `LIMITS`, and an allowance for all the wallet.
struct Scene {
    s: Setup,
    user: Address,
    agent: Address,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Job {
    Topup,
    Repay,
}
const JOBS: [Job; 2] = [Job::Topup, Job::Repay];

impl Scene {
    fn new() -> Self {
        let s = Setup::new();
        let user = s.position(1_000 * UNIT, 500 * UNIT);
        let agent = s.user(0);
        s.vault.set_agent(&user, &agent, &LIMITS);
        s.approve(&user, 1_000 * UNIT);
        Self { s, user, agent }
    }

    fn run(&self, job: Job, amount: i128) -> Outcome {
        self.run_as(&self.agent, job, &self.user, amount)
    }

    fn run_as(&self, agent: &Address, job: Job, user: &Address, amount: i128) -> Outcome {
        match job {
            Job::Topup => self.s.agent_topup(agent, user, amount),
            Job::Repay => self.s.agent_repay(agent, user, amount),
        }
    }

    fn grant(&self) -> Option<AgentGrant> {
        self.s.vault.agent_of(&self.user)
    }

    #[track_caller]
    fn accept(&self, job: Job, amount: i128) {
        assert_eq!(self.run(job, amount), Ok(()), "{job:?} {amount}");
    }

    /// Fails with exactly this, and neither the money nor the counters move.
    #[track_caller]
    fn reject(&self, job: Job, amount: i128, expected: impl Into<soroban_sdk::Error>) {
        let before = (self.s.state(&self.user), self.grant());
        let outcome = self.run(job, amount);
        assert_eq!(outcome, Err(expected.into()), "{job:?} {amount}");
        assert_eq!((self.s.state(&self.user), self.grant()), before);
    }

    fn set_limits(&self, limits: AgentLimits) {
        self.s.vault.set_agent(&self.user, &self.agent, &limits);
    }

    #[track_caller]
    fn assert_event(&self, event: impl Event) {
        let vault = &self.s.vault.address;
        let found = self.s.env.events().all().filter_by_contract(vault);
        assert_eq!(found, [event.to_xdr(&self.s.env, vault)]);
    }
}

// ---------- What the two functions do ----------

#[test]
fn a_topup_moves_the_users_bonds_into_the_users_position() {
    let t = Scene::new();
    let before = t.s.state(&t.user);
    t.accept(Job::Topup, UNIT);
    let mut expected = before;
    expected.position.collateral += UNIT;
    expected.totals.collateral += UNIT;
    expected.user_bonds -= UNIT;
    expected.vault_bonds += UNIT;
    assert_eq!(t.s.state(&t.user), expected);
    let left = t.s.bond.allowance(&t.user, &t.s.vault.address);
    assert_eq!(left, 999 * UNIT);
    assert_eq!(t.s.bond.balance(&t.agent), 0);
}

#[test]
fn a_repayment_burns_the_users_ptsi_against_the_users_debt() {
    let t = Scene::new();
    let before = t.s.state(&t.user);
    t.accept(Job::Repay, UNIT);
    let mut expected = before;
    expected.position.debt -= UNIT;
    expected.totals.debt -= UNIT;
    expected.user_ptsi -= UNIT;
    expected.supply -= UNIT;
    assert_eq!(t.s.state(&t.user), expected);
    assert_eq!(t.s.ptsi.balance(&t.agent), 0);
}

#[test]
fn both_follow_the_rules_of_deposit_and_repay() {
    let t = Scene::new();
    for job in JOBS {
        t.reject(job, 0, Error::InvalidAmount);
        t.reject(job, -1, Error::InvalidAmount);
    }
    t.s.bond.transfer(&t.user, &t.s.supplier, &(999 * UNIT));
    t.reject(Job::Topup, UNIT + 1, Error::InsufficientBalance);
    t.s.ptsi.transfer(&t.user, &t.s.supplier, &(499 * UNIT));
    t.reject(Job::Repay, UNIT + 1, Error::InsufficientBalance);
    t.accept(Job::Repay, UNIT);
    t.s.ptsi.transfer(&t.s.supplier, &t.user, &(499 * UNIT));
    t.s.vault.repay(&t.user, &(498 * UNIT));
    // More than is owed takes what is owed, and that is what the limit counts.
    let before = t.s.vault.agent_of(&t.user).unwrap().repayments.used;
    let ptsi = t.s.ptsi.balance(&t.user);
    assert_eq!(t.run(Job::Repay, UNIT + 1), Ok(()));
    assert_eq!(t.s.vault.position(&t.user).debt, 0);
    assert_eq!(t.s.ptsi.balance(&t.user), ptsi - UNIT);
    let after = t.s.vault.agent_of(&t.user).unwrap().repayments.used;
    assert_eq!(after - before, UNIT);
    t.reject(Job::Repay, 1, Error::RepayExceedsDebt);
}

/// Like `repay`, clearing the debt stops the clock of `close`.
#[test]
fn repaying_everything_clears_the_close_clock() {
    let t = Scene::new();
    t.s.vault.repay(&t.user, &(495 * UNIT));
    // 5.13 bonds back 5.00 of debt up to a price of 1.0830.
    t.s.vault.withdraw(&t.user, &(994 * UNIT + 87 * UNIT / 100));
    t.s.fall_at(72 * HOUR);
    t.s.vault.close(&t.agent, &t.user);
    assert!(t.s.vault.over_limit_since(&t.user).is_some());
    t.accept(Job::Repay, 5 * UNIT);
    assert_eq!(t.s.vault.over_limit_since(&t.user), None);
}

// ---------- Limits ----------

#[test]
fn a_topup_up_to_the_limit_per_operation() {
    let t = Scene::new();
    t.reject(Job::Topup, PER_OP + 1, Error::AgentLimitExceeded);
    t.accept(Job::Topup, PER_OP);
}

#[test]
fn a_repayment_up_to_the_limit_per_operation() {
    let t = Scene::new();
    t.reject(Job::Repay, PER_OP + 1, Error::AgentLimitExceeded);
    t.accept(Job::Repay, PER_OP);
}

fn use_up_the_day(t: &Scene, job: Job) {
    t.accept(job, PER_OP);
    t.accept(job, PER_OP);
    let left = PER_DAY - 2 * PER_OP;
    t.reject(job, left + 1, Error::AgentLimitExceeded);
    t.accept(job, left);
    t.reject(job, 1, Error::AgentLimitExceeded);
}

#[test]
fn topups_up_to_the_daily_limit() {
    use_up_the_day(&Scene::new(), Job::Topup);
}

#[test]
fn repayments_up_to_the_daily_limit() {
    use_up_the_day(&Scene::new(), Job::Repay);
}

#[test]
fn topups_and_repayments_are_counted_apart() {
    for (first, second) in [(Job::Topup, Job::Repay), (Job::Repay, Job::Topup)] {
        let t = Scene::new();
        use_up_the_day(&t, first);
        use_up_the_day(&t, second);
        let grant = t.grant().unwrap();
        assert_eq!(
            (grant.topups.used, grant.repayments.used),
            (PER_DAY, PER_DAY)
        );
    }
}

fn next_day(job: Job) {
    let t = Scene::new();
    // The tests start at 08:00 UTC, so the day is not 24 hours from now.
    let midnight = (START / DAY + 1) * DAY - START;
    assert!(midnight < DAY);
    use_up_the_day(&t, job);
    t.s.at(midnight - 1);
    t.reject(job, 1, Error::AgentLimitExceeded);
    t.s.at(midnight);
    use_up_the_day(&t, job);
}

#[test]
fn topups_start_again_at_midnight_utc_and_not_before() {
    next_day(Job::Topup);
}

#[test]
fn repayments_start_again_at_midnight_utc_and_not_before() {
    next_day(Job::Repay);
}

#[test]
fn what_is_not_used_does_not_add_up() {
    let t = Scene::new();
    t.s.at(5 * DAY);
    use_up_the_day(&t, Job::Topup);
    use_up_the_day(&t, Job::Repay);
}

#[test]
fn a_rejected_operation_uses_nothing() {
    let t = Scene::new();
    t.s.approve(&t.user, 0);
    t.reject(Job::Topup, PER_OP, contract_error(NO_ALLOWANCE));
    assert_eq!(t.grant().unwrap().topups.used, 0);
}

#[test]
fn limits_of_zero_allow_nothing() {
    let t = Scene::new();
    t.set_limits(AgentLimits {
        max_per_op: 0,
        max_per_day: 0,
        ..LIMITS
    });
    for job in JOBS {
        t.reject(job, 1, Error::AgentLimitExceeded);
    }
}

#[test]
fn the_largest_limits_do_not_overflow() {
    let t = Scene::new();
    // With more debt than the limit, offering more than the debt is no way past it.
    for amount in [PER_OP + 1, 500 * UNIT, i128::MAX] {
        t.reject(Job::Repay, amount, Error::AgentLimitExceeded);
    }
    t.set_limits(AgentLimits {
        max_per_op: i128::MAX,
        max_per_day: i128::MAX,
        expires_at: u64::MAX,
    });
    for job in JOBS {
        t.accept(job, UNIT);
        if job == Job::Topup {
            t.reject(job, i128::MAX, Error::AgentLimitExceeded);
        }
        t.accept(job, UNIT);
    }
    // Of a repayment only the debt counts, and it is within these limits.
    assert_eq!(t.run(Job::Repay, i128::MAX), Ok(()));
    assert_eq!(t.s.vault.position(&t.user).debt, 0);
}

// ---------- Expiry ----------

fn expiry(job: Job) {
    let t = Scene::new();
    t.s.at(LIMITS.expires_at - START);
    t.accept(job, 1);
    t.s.at(LIMITS.expires_at + 1 - START);
    t.reject(job, 1, Error::AgentExpired);
}

#[test]
fn topups_work_through_the_last_second() {
    expiry(Job::Topup);
}

#[test]
fn repayments_work_through_the_last_second() {
    expiry(Job::Repay);
}

/// The grant is checked before the amount and the limits.
#[test]
fn the_grant_is_checked_first() {
    let t = Scene::new();
    t.s.at(31 * DAY);
    let mallory = t.s.user(0);
    for job in JOBS {
        t.reject(job, 0, Error::AgentExpired);
        let outcome = t.run_as(&mallory, job, &t.user, 0);
        assert_eq!(outcome, Err(Error::NotAuthorized.into()));
    }
}

// ---------- Granting, replacing, revoking ----------

#[test]
fn a_new_grant_starts_empty_and_is_public() {
    let t = Scene::new();
    let unused = crate::DailyUse {
        day: START / DAY,
        used: 0,
    };
    let expected = AgentGrant {
        agent: t.agent.clone(),
        limits: LIMITS,
        topups: unused.clone(),
        repayments: unused,
    };
    assert_eq!(t.grant(), Some(expected));
    assert_eq!(t.s.vault.agent_of(&t.agent), None);
}

#[test]
fn granting_again_resets_both_counters() {
    let t = Scene::new();
    use_up_the_day(&t, Job::Topup);
    use_up_the_day(&t, Job::Repay);
    t.set_limits(LIMITS);
    use_up_the_day(&t, Job::Topup);
    use_up_the_day(&t, Job::Repay);
}

#[test]
fn a_new_agent_replaces_the_old_one() {
    let t = Scene::new();
    let other = t.s.user(0);
    t.s.vault.set_agent(&t.user, &other, &LIMITS);
    for job in JOBS {
        t.reject(job, 1, Error::NotAuthorized);
        assert_eq!(t.run_as(&other, job, &t.user, 1), Ok(()));
    }
}

#[test]
fn a_revoked_agent_can_do_nothing() {
    let t = Scene::new();
    t.s.vault.revoke_agent(&t.user);
    assert_eq!(t.grant(), None);
    for job in JOBS {
        t.reject(job, 1, Error::NotAuthorized);
    }
    // A new grant works again.
    t.set_limits(LIMITS);
    t.accept(Job::Topup, 1);
}

#[test]
fn revoking_without_an_agent_does_nothing() {
    let t = Scene::new();
    let nobody = t.s.user(0);
    t.s.vault.revoke_agent(&nobody);
    let events = t.s.env.events().all();
    assert_eq!(events.filter_by_contract(&t.s.vault.address).events(), []);
    assert!(t.grant().is_some(), "somebody else's agent stays");
    t.s.vault.revoke_agent(&t.user);
    t.s.vault.revoke_agent(&t.user);
}

#[test]
fn neither_the_user_nor_the_vault_can_be_the_agent() {
    let t = Scene::new();
    let before = t.grant();
    for agent in [&t.user, &t.s.vault.address] {
        let outcome = t.s.set_agent(&t.user, agent, &LIMITS);
        assert_eq!(outcome, Err(Error::InvalidRecipient.into()));
    }
    assert_eq!(t.grant(), before);
}

#[test]
fn limits_have_to_make_sense() {
    let t = Scene::new();
    let before = t.grant();
    let set = |max_per_op, max_per_day| {
        let limits = AgentLimits {
            max_per_op,
            max_per_day,
            ..LIMITS
        };
        t.s.set_agent(&t.user, &t.agent, &limits)
    };
    for (max_per_op, max_per_day) in [(-1, 5), (-1, -1), (0, -1), (6, 5)] {
        let outcome = set(max_per_op, max_per_day);
        assert_eq!(outcome, Err(Error::InvalidAmount.into()));
    }
    assert_eq!(t.grant(), before);
    assert_eq!(set(5, 5), Ok(()));
    assert_eq!(set(0, 5), Ok(()));
}

// ---------- Who is the agent, and of whom ----------

#[test]
fn only_the_named_agent_can_act() {
    let t = Scene::new();
    let mallory = t.s.user(0);
    for job in JOBS {
        for other in [&mallory, &t.user, &t.s.admin] {
            let outcome = t.run_as(other, job, &t.user, 1);
            assert_eq!(outcome, Err(Error::NotAuthorized.into()));
        }
    }
}

/// Neither somebody without an agent nor somebody with another one.
#[test]
fn an_agent_cannot_act_on_another_user() {
    let t = Scene::new();
    let bob = t.s.position(1_000 * UNIT, 500 * UNIT);
    t.s.approve(&bob, 1_000 * UNIT);
    let before = t.s.state(&bob);
    for with_agent in [false, true] {
        if with_agent {
            t.s.vault.set_agent(&bob, &t.s.supplier, &LIMITS);
        }
        for job in JOBS {
            let outcome = t.run_as(&t.agent, job, &bob, 1);
            assert_eq!(outcome, Err(Error::NotAuthorized.into()));
        }
    }
    assert_eq!(t.s.state(&bob), before);
}

/// The same key can serve two users, each with their own counters.
#[test]
fn one_agent_for_two_users_has_two_sets_of_limits() {
    let t = Scene::new();
    let bob = t.s.position(1_000 * UNIT, 500 * UNIT);
    t.s.vault.set_agent(&bob, &t.agent, &LIMITS);
    use_up_the_day(&t, Job::Repay);
    assert_eq!(t.run_as(&t.agent, Job::Repay, &bob, PER_OP), Ok(()));
}

// ---------- Allowance ----------

fn contract_error(code: u32) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(code)
}

#[test]
fn a_topup_without_an_allowance_changes_nothing() {
    let t = Scene::new();
    t.s.approve(&t.user, 0);
    t.reject(Job::Topup, 1, contract_error(NO_ALLOWANCE));
    // A repayment does not need it.
    t.accept(Job::Repay, 1);
}

#[test]
fn a_topup_above_the_allowance_changes_nothing() {
    let t = Scene::new();
    t.s.approve(&t.user, UNIT);
    t.reject(Job::Topup, UNIT + 1, contract_error(NO_ALLOWANCE));
    t.accept(Job::Topup, UNIT);
    t.reject(Job::Topup, 1, contract_error(NO_ALLOWANCE));
}

#[test]
fn an_expired_allowance_is_no_allowance() {
    let t = Scene::new();
    let last = t.s.env.ledger().sequence() + 100;
    let vault = &t.s.vault.address;
    t.s.bond.approve(&t.user, vault, &(10 * UNIT), &last);
    t.s.env.ledger().set_sequence_number(last);
    t.accept(Job::Topup, 1);
    t.s.env.ledger().set_sequence_number(last + 1);
    t.reject(Job::Topup, 1, contract_error(NO_ALLOWANCE));
}

// ---------- Real signatures ----------

/// The agent signs its own call and nothing else, and that is enough: the
/// user signs nothing at that moment.
#[test]
fn the_agents_signature_is_needed_and_enough() {
    let t = Scene::new();
    let args: Vec<Val> = (&t.agent, &t.user, UNIT).into_val(&t.s.env);
    for (job, function) in [(Job::Topup, "agent_topup"), (Job::Repay, "agent_repay")] {
        t.s.env.set_auths(&[]);
        assert_eq!(t.run(job, UNIT), unauthorized());
        for other in [&t.user, &t.s.admin] {
            sign(&t.s, other, function, &args, None);
            assert_eq!(t.run(job, UNIT), unauthorized());
        }
        sign(&t.s, &t.agent, function, &args, None);
        assert_eq!(t.run(job, UNIT + 1), unauthorized(), "another amount");
        sign(&t.s, &t.agent, function, &args, None);
        assert_eq!(t.run(job, UNIT), Ok(()));
    }
}

/// Every vault function that acts for the user, with its arguments.
fn forbidden(t: &Scene) -> std::vec::Vec<(&'static str, Vec<Val>)> {
    let env = &t.s.env;
    let (user, agent) = (&t.user, &t.agent);
    let mut calls: std::vec::Vec<_> = ALL_OPS.map(|op| t.s.call(op, user, UNIT)).into();
    calls.extend([
        ("pay", (user, agent, UNIT).into_val(env)),
        ("redeem_from", (user, UNIT, user).into_val(env)),
        ("close", (user, user).into_val(env)),
        ("set_agent", (user, agent, LIMITS).into_val(env)),
        ("revoke_agent", vec![env, user.to_val()]),
        ("pause", vec![env]),
        ("unpause", vec![env]),
        ("set_exit_only", (true,).into_val(env)),
        ("write_off_loss", vec![env]),
        ("release_position", vec![env, user.to_val()]),
    ]);
    calls
}

/// The agent signs the exact call, and the network still wants the user.
#[test]
fn the_agents_key_can_do_nothing_else() {
    let t = Scene::new();
    t.s.fund_reserve(10 * UNIT);
    let before = (t.s.state(&t.user), t.grant());
    let calls = forbidden(&t);
    assert_eq!(calls.len(), 17);
    for (function, args) in calls {
        sign(&t.s, &t.agent, function, &args, None);
        let outcome = t.s.invoke(function, args);
        assert_eq!(outcome, unauthorized(), "{function}");
    }
    assert_eq!((t.s.state(&t.user), t.grant()), before);

    // It was the signature: with everybody's, none of them fails that way.
    t.s.env.mock_all_auths();
    for (function, args) in forbidden(&t) {
        assert_ne!(t.s.invoke(function, args), unauthorized(), "{function}");
    }
}

/// Nor does it get anything at the tokens. The allowance is the vault's.
#[test]
fn the_agents_key_cannot_reach_the_tokens() {
    let t = Scene::new();
    let before = t.s.state(&t.user);
    let (user, agent, vault) = (&t.user, &t.agent, &t.s.vault.address);
    t.s.env.mock_all_auths();
    // Even with every signature, the agent has no allowance of its own.
    let stolen = t.s.bond.try_transfer_from(agent, user, agent, &1);
    assert!(stolen.is_err());
    t.s.env.set_auths(&[]);
    assert!(t.s.bond.try_transfer_from(vault, user, agent, &1).is_err());
    assert!(t.s.bond.try_transfer(user, agent, &1).is_err());
    assert!(t.s.bond.try_approve(user, agent, &1, &100).is_err());
    assert!(t.s.ptsi.try_transfer(user, agent, &1).is_err());
    assert!(t.s.ptsi.try_burn_from_vault(user, &1).is_err());
    assert_eq!(t.s.state(&t.user), before);
}

#[test]
fn only_the_user_grants_and_revokes() {
    let t = Scene::new();
    let env = &t.s.env;
    let set: Vec<Val> = (&t.user, &t.agent, LIMITS).into_val(env);
    let revoke: Vec<Val> = vec![env, t.user.to_val()];
    for (function, args) in [("set_agent", set), ("revoke_agent", revoke)] {
        env.set_auths(&[]);
        assert_eq!(t.s.invoke(function, args.clone()), unauthorized());
        for other in [&t.agent, &t.s.admin] {
            sign(&t.s, other, function, &args, None);
            assert_eq!(t.s.invoke(function, args.clone()), unauthorized());
        }
        assert!(t.grant().is_some());
        sign(&t.s, &t.user, function, &args, None);
        assert_eq!(t.s.invoke(function, args), Ok(()));
    }
    assert_eq!(t.grant(), None);
}

// ---------- Events ----------

#[test]
fn every_agent_operation_emits_one_event() {
    let t = Scene::new();
    let (user, agent) = (t.user.clone(), t.agent.clone());
    t.set_limits(LIMITS);
    t.assert_event(AgentSet {
        user: user.clone(),
        agent: agent.clone(),
        max_per_op: PER_OP,
        max_per_day: PER_DAY,
        expires_at: LIMITS.expires_at,
    });
    t.accept(Job::Topup, UNIT);
    t.assert_event(AgentToppedUp {
        user: user.clone(),
        agent: agent.clone(),
        amount: UNIT,
        collateral: 1_001 * UNIT,
    });
    t.accept(Job::Repay, UNIT);
    t.assert_event(AgentRepaid {
        user: user.clone(),
        agent: agent.clone(),
        amount: UNIT,
        debt: 499 * UNIT,
    });
    t.s.vault.revoke_agent(&user);
    t.assert_event(AgentRevoked { user, agent });
}

// ---------- Random sequences ----------

#[derive(Clone, Debug)]
enum Step {
    Run(Job, i128),
    /// One of `forbidden`.
    Forbidden(usize),
    Wait(u64),
}

fn step() -> impl Strategy<Value = Step> {
    let amount = prop_oneof![
        6 => 1i128..=PER_OP,
        1 => PER_OP - 1..=PER_OP + 1,
        1 => -1i128..=1_100 * UNIT,
    ];
    prop_oneof![
        8 => (any::<bool>(), amount)
            .prop_map(|(topup, amount)| Step::Run(JOBS[usize::from(topup)], amount)),
        1 => (0usize..17).prop_map(Step::Forbidden),
        3 => (1u64..2 * DAY).prop_map(Step::Wait),
    ]
}

/// Everything here is signed by the agent only. Returns how many top-ups and
/// repayments worked.
fn run_sequence(steps: &[Step]) -> (u32, u32) {
    let t = Scene::new();
    let mut done = (0, 0);
    let mut now = 0;
    let mut spent_today = (0, 0);
    for step in steps {
        let before = t.s.state(&t.user);
        match step {
            Step::Wait(secs) => {
                let day = (START + now) / DAY;
                now += secs;
                t.s.at(now);
                if (START + now) / DAY != day {
                    spent_today = (0, 0);
                }
            }
            Step::Forbidden(index) => {
                let (function, args) = forbidden(&t).swap_remove(*index);
                sign(&t.s, &t.agent, function, &args, None);
                assert_eq!(t.s.invoke(function, args), unauthorized());
            }
            Step::Run(job, amount) => {
                let args = (&t.agent, &t.user, *amount).into_val(&t.s.env);
                let function = match job {
                    Job::Topup => "agent_topup",
                    Job::Repay => "agent_repay",
                };
                sign(&t.s, &t.agent, function, &args, None);
                if t.s.invoke(function, args).is_ok() {
                    assert!(START + now <= LIMITS.expires_at);
                    assert!(*amount > 0 && *amount <= PER_OP);
                    let (spent, count) = match job {
                        Job::Topup => (&mut spent_today.0, &mut done.0),
                        Job::Repay => (&mut spent_today.1, &mut done.1),
                    };
                    *spent += amount;
                    *count += 1;
                }
            }
        }
        assert!(spent_today.0 <= PER_DAY && spent_today.1 <= PER_DAY);

        let after = t.s.state(&t.user);
        // The user's bonds are all still theirs, and only move inwards.
        let owned = |s: &State| s.user_bonds + s.position.collateral;
        assert_eq!(owned(&after), owned(&before));
        assert!(after.position.collateral >= before.position.collateral);
        // PTSI only disappears, together with the same debt.
        let repaid = before.position.debt - after.position.debt;
        assert!(repaid >= 0);
        assert_eq!(before.user_ptsi - after.user_ptsi, repaid);
        assert_eq!(before.supply - after.supply, repaid);
        assert_eq!(after.supplier_ptsi, before.supplier_ptsi);
        assert_eq!(t.s.bond.balance(&t.agent), 0);
        assert_eq!(t.s.ptsi.balance(&t.agent), 0);
    }
    done
}

/// Whatever the agent calls, the user's bonds only move into the user's own
/// position, their PTSI only cancels their own debt, and no limit is passed.
#[test]
fn no_sequence_of_agent_calls_harms_the_user() {
    let config = ProptestConfig {
        cases: 200,
        ..ProptestConfig::with_source_file(file!())
    };
    let total = std::cell::Cell::new((0, 0));
    TestRunner::new(config)
        .run(&proptest::collection::vec(step(), 25), |steps| {
            let (topups, repayments) = run_sequence(&steps);
            let (a, b) = total.get();
            total.set((a + topups, b + repayments));
            Ok(())
        })
        .unwrap();
    let (topups, repayments) = total.get();
    std::println!("{topups} top-ups and {repayments} repayments");
    assert!(topups > 0 && repayments > 0);
}
