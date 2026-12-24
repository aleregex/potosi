//! The permission a user gives to one agent: to add collateral and to repay,
//! within limits. See `docs/agent.md`.

use soroban_sdk::{Address, Env};

use crate::math::{add, sub};
use crate::storage;
use crate::types::{AgentGrant, AgentLimits, AgentRevoked, AgentSet, DailyUse, Error};
use crate::{require, SECS_PER_DAY};

/// Stores a grant with nothing used. The caller has authorized `user`.
pub fn set(env: &Env, user: Address, agent: Address, limits: AgentLimits) -> Result<(), Error> {
    let other = agent != user && agent != env.current_contract_address();
    require(other, Error::InvalidRecipient)?;
    let ordered = limits.max_per_op >= 0 && limits.max_per_day >= limits.max_per_op;
    require(ordered, Error::InvalidAmount)?;

    let unused = DailyUse {
        day: today(env),
        used: 0,
    };
    let grant = AgentGrant {
        agent: agent.clone(),
        limits: limits.clone(),
        topups: unused.clone(),
        repayments: unused,
    };
    storage::set_agent(env, &user, &grant);
    AgentSet {
        user,
        agent,
        max_per_op: limits.max_per_op,
        max_per_day: limits.max_per_day,
        expires_at: limits.expires_at,
    }
    .publish(env);
    Ok(())
}

/// The caller has authorized `user`.
pub fn revoke(env: &Env, user: Address) {
    if let Some(grant) = storage::agent(env, &user) {
        storage::remove_agent(env, &user);
        let agent = grant.agent;
        AgentRevoked { user, agent }.publish(env);
    }
}

/// Counts a top-up against the limits. The caller has authorized `agent`.
pub fn use_topup(env: &Env, agent: &Address, user: &Address, amount: i128) -> Result<(), Error> {
    let mut grant = valid_grant(env, agent, user)?;
    grant.topups = spend(env, &grant.limits, &grant.topups, amount)?;
    storage::set_agent(env, user, &grant);
    Ok(())
}

/// Counts a repayment against the limits. The caller has authorized `agent`.
pub fn use_repayment(
    env: &Env,
    agent: &Address,
    user: &Address,
    amount: i128,
) -> Result<(), Error> {
    let mut grant = valid_grant(env, agent, user)?;
    grant.repayments = spend(env, &grant.limits, &grant.repayments, amount)?;
    storage::set_agent(env, user, &grant);
    Ok(())
}

/// The grant of `user`, if it names this agent and has not expired.
fn valid_grant(env: &Env, agent: &Address, user: &Address) -> Result<AgentGrant, Error> {
    let grant = storage::agent(env, user).ok_or(Error::NotAuthorized)?;
    require(grant.agent == *agent, Error::NotAuthorized)?;
    let now = env.ledger().timestamp();
    require(now <= grant.limits.expires_at, Error::AgentExpired)?;
    Ok(grant)
}

/// The counter after using `amount` today.
fn spend(
    env: &Env,
    limits: &AgentLimits,
    counter: &DailyUse,
    amount: i128,
) -> Result<DailyUse, Error> {
    require(amount > 0, Error::InvalidAmount)?;
    let day = today(env);
    let used = if counter.day == day { counter.used } else { 0 };
    // Same as `used + amount <= max_per_day`, in a form that cannot overflow.
    let left_today = sub(limits.max_per_day, used)?;
    let allowed = amount <= limits.max_per_op && amount <= left_today;
    require(allowed, Error::AgentLimitExceeded)?;
    let used = add(used, amount)?;
    Ok(DailyUse { day, used })
}

/// The UTC day of the ledger.
fn today(env: &Env) -> u64 {
    env.ledger().timestamp() / SECS_PER_DAY
}
