//! Replacing the admin: proposed by the old one, accepted by the new one, and
//! never before the delay.

use soroban_sdk::{Address, Env};

use crate::types::{AdminCancelled, AdminChanged, AdminProposed, Error, PendingAdmin};
use crate::{storage, SECS_PER_DAY};

/// The same delay as in `contracts/price`: 4 days to leave, after 1 to notice.
const CHANGE_DELAY_SECS: u64 = 5 * SECS_PER_DAY;

pub fn propose(env: &Env, admin: Address) {
    let effective_at = env.ledger().timestamp() + CHANGE_DELAY_SECS;
    let pending = PendingAdmin {
        admin: admin.clone(),
        effective_at,
    };
    storage::set_pending_admin(env, &pending);
    AdminProposed {
        admin,
        effective_at,
    }
    .publish(env);
}

pub fn cancel(env: &Env) -> Result<(), Error> {
    storage::pending_admin(env).ok_or(Error::NothingPending)?;
    storage::clear_pending_admin(env);
    AdminCancelled {}.publish(env);
    Ok(())
}

pub fn accept(env: &Env) -> Result<(), Error> {
    let pending = storage::pending_admin(env).ok_or(Error::NothingPending)?;
    pending.admin.require_auth();
    if env.ledger().timestamp() < pending.effective_at {
        return Err(Error::TooEarly);
    }
    storage::replace_admin(env, &pending.admin);
    AdminChanged {
        admin: pending.admin,
    }
    .publish(env);
    Ok(())
}
