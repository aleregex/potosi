//! Conservative price for a tokenized Treasury bond.
//!
//! Between official values the price accrues at a rate below the real yield.
//! It is checked against the median of several SEP-40 oracles, and the mint
//! limit falls as the official value ages. The admin changes the rules only
//! after a delay and within fixed bounds. See `docs/price.md`.
#![no_std]

mod oracle;
mod pricing;
mod types;

#[cfg(test)]
mod test;

use soroban_sdk::{contract, contractimpl, panic_with_error, vec, Address, Env, Vec};

pub use types::{
    AdminCancelled, AdminChanged, AdminProposed, Asset, DataKey, DayRange, Error, NavPoint,
    NavReported, Params, PendingAdmin, PendingRules, ReporterSuspended, Rules, RulesCancelled,
    RulesProposed, ValueInForce,
};

/// Ledgers in a day, at about 5 seconds each.
const LEDGERS_PER_DAY: u32 = 17_280;
/// A write keeps the contract available for about 30 more days.
const TTL_LEDGERS: u32 = 30 * LEDGERS_PER_DAY;
/// Nothing is extended while more than about 7 days remain.
const TTL_THRESHOLD_LEDGERS: u32 = 7 * LEDGERS_PER_DAY;

#[contract]
pub struct PriceContract;

#[contractimpl]
impl PriceContract {
    /// `nav` and `timestamp` are the first official data point, so the
    /// contract never exists without one.
    #[allow(clippy::too_many_arguments)]
    pub fn __constructor(
        env: Env,
        admin: Address,
        reporter: Address,
        params: Params,
        oracles: Vec<Address>,
        asset: Asset,
        nav: i128,
        timestamp: u64,
    ) {
        let point = NavPoint { nav, timestamp };
        let rules = Rules {
            params,
            reporter,
            oracles,
            asset,
        };
        require_valid(&env, &rules);
        let now = env.ledger().timestamp();
        require(&env, pricing::nav_valid(&point, now), Error::InvalidReport);

        let storage = env.storage().instance();
        storage.set(&DataKey::Admin, &admin);
        storage.set(&DataKey::Rules, &rules);
        storage.set(&DataKey::Nav, &point);
        let recent = vec![&env, ValueInForce { nav, since: now }];
        storage.set(&DataKey::Recent, &recent);
        let mut days = Vec::new(&env);
        pricing::remember(&mut days, now, nav, nav);
        storage.set(&DataKey::Days, &days);
    }

    // ---- Reporter ----

    /// Records an official value and the time it refers to. It must come at
    /// least `min_report_gap_secs` after the last one, and be within
    /// `max_nav_jump_bps` of every value in force during the last 24 hours.
    pub fn report_nav(env: Env, nav: i128, timestamp: u64) {
        let rules = rules(&env);
        rules.reporter.require_auth();
        let suspended = Self::reporter_suspended(env.clone());
        require(&env, !suspended, Error::ReporterSuspended);
        let params = &rules.params;
        let point = NavPoint { nav, timestamp };
        let last = Self::last_report(env.clone());
        let now = env.ledger().timestamp();
        let mut recent = Self::recent_values(env.clone());
        let since = recent.last_unchecked().since;

        let newer = pricing::nav_valid(&point, now) && timestamp > last.timestamp;
        require(&env, newer, Error::InvalidReport);
        let spaced = pricing::report_spaced(&point, &last, since, now, params.min_report_gap_secs);
        require(&env, spaced, Error::ReportTooSoon);
        pricing::prune(&mut recent, now);
        let near = pricing::nav_near_all(nav, &recent, params.max_nav_jump_bps);
        require(&env, near, Error::InvalidReport);

        // The value that ends here grew until now, also after a silence longer
        // than `accrual_cap_secs`: `exit_price` counted that, and goes on doing so.
        let mut days = Self::daily_values(env.clone());
        let grown = pricing::nav_grown(last.nav, now - last.timestamp, params);
        pricing::remember(&mut days, now, nav.min(last.nav), nav.max(grown));
        env.storage().instance().set(&DataKey::Days, &days);

        recent.push_back(ValueInForce { nav, since: now });
        env.storage().instance().set(&DataKey::Nav, &point);
        env.storage().instance().set(&DataKey::Recent, &recent);
        extend_ttl(&env);
        NavReported { nav, timestamp }.publish(&env);
    }

    // ---- Prices ----

    /// Last official value plus conservative accrual.
    pub fn nav_accrued(env: Env) -> i128 {
        accrued(&env, &rules(&env))
    }

    /// Median of the valid oracle readings, the lower middle one when their
    /// count is even.
    pub fn oracle_median(env: Env) -> i128 {
        read_market(&env).1.lower
    }

    /// The lower of `nav_accrued` and `oracle_median`: what a bond is worth
    /// when PTSI is issued for it. It fails when the oracles are too few, or
    /// when their median or the newest of them contradicts the official value.
    pub fn mint_price(env: Env) -> i128 {
        let (accrued, middle, max_deviation_bps) = agreed_market(&env);
        let price = pricing::mint_price(accrued, middle.lower, max_deviation_bps);
        near_or_fail(&env, price)
    }

    /// What a bond costs when it is paid with PTSI: the higher of the highest
    /// official value of the last thirty days and the oracles' median, the upper
    /// middle one when their count is even. Never below what `mint_price` was
    /// at any moment of those days, so nobody gains by going in and out,
    /// whatever the reporter and the oracles say. It fails when the oracles
    /// are too few or contradict the official value, like `mint_price`, and does
    /// not depend on how old that value is.
    pub fn redeem_price(env: Env) -> i128 {
        let (accrued, middle, max_deviation_bps) = agreed_market(&env);
        let (_, highest) = remembered(&env, accrued);
        let price = pricing::redeem_price(accrued, highest, middle.upper, max_deviation_bps);
        near_or_fail(&env, price)
    }

    /// What a bond costs without asking the oracles: the highest official value
    /// of the last thirty days, plus `max_deviation_bps`. It always answers, and
    /// never less than `redeem_price`. Here the value in force grows for as
    /// long as nobody reports, or a long silence would make bonds cheap.
    pub fn exit_price(env: Env) -> i128 {
        let rules = rules(&env);
        let nav = Self::last_report(env.clone()).nav;
        let grown = pricing::nav_grown(nav, Self::staleness_secs(env.clone()), &rules.params);
        let (_, highest) = remembered(&env, grown);
        pricing::exit_price(highest, rules.params.max_deviation_bps)
    }

    /// The lowest official value of the last thirty days: what a bond is worth
    /// when it pays a debt without asking the oracles. It always answers.
    pub fn floor_price(env: Env) -> i128 {
        remembered(&env, Self::last_report(env.clone()).nav).0
    }

    /// Age of the last official value.
    pub fn staleness_secs(env: Env) -> u64 {
        // Never negative: a report is not accepted from the future.
        env.ledger().timestamp() - Self::last_report(env).timestamp
    }

    /// Mint limit for the current age of the official value. Zero means paused.
    pub fn max_ltv_bps(env: Env) -> u32 {
        let staleness = Self::staleness_secs(env.clone());
        pricing::max_ltv_bps(staleness, &Self::params(env))
    }

    // ---- Admin ----

    /// Proposes the whole set of rules, in place of any set still waiting.
    /// They come into force by themselves `CHANGE_DELAY_SECS` from now, and
    /// until then anybody can read them in `pending_rules`.
    pub fn propose_rules(env: Env, rules: Rules) {
        Self::admin(env.clone()).require_auth();
        require_valid(&env, &rules);
        let effective_at = env.ledger().timestamp() + pricing::CHANGE_DELAY_SECS;
        let storage = env.storage().instance();
        // Keeps a set that came into force before its place is taken, and what
        // it did to a suspension.
        if !Self::reporter_suspended(env.clone()) {
            storage.remove(&DataKey::Suspended);
        }
        storage.set(&DataKey::Rules, &self::rules(&env));
        let pending = PendingRules {
            rules: rules.clone(),
            effective_at,
        };
        storage.set(&DataKey::PendingRules, &pending);
        extend_ttl(&env);
        RulesProposed {
            rules,
            effective_at,
        }
        .publish(&env);
    }

    /// Drops the rules that are waiting. Those already in force stay.
    pub fn cancel_rules(env: Env) {
        Self::admin(env.clone()).require_auth();
        let waiting = Self::pending_rules(env.clone()).is_some();
        require(&env, waiting, Error::NothingPending);
        env.storage().instance().remove(&DataKey::PendingRules);
        extend_ttl(&env);
        RulesCancelled {}.publish(&env);
    }

    /// Stops the reports at once, for a reporter key that may be stolen. It can
    /// only take a power away, so it does not wait. The reporter comes back, or
    /// another one takes over, with rules proposed from now on. Rules that were
    /// already waiting only end it if they name another reporter.
    pub fn suspend_reporter(env: Env) {
        Self::admin(env.clone()).require_auth();
        let now = env.ledger().timestamp();
        env.storage().instance().set(&DataKey::Suspended, &now);
        extend_ttl(&env);
        ReporterSuspended {}.publish(&env);
    }

    /// Proposes another admin, in place of any other still waiting. Nothing
    /// changes until they accept, `CHANGE_DELAY_SECS` from now at the soonest.
    pub fn propose_admin(env: Env, admin: Address) {
        Self::admin(env.clone()).require_auth();
        let effective_at = env.ledger().timestamp() + pricing::CHANGE_DELAY_SECS;
        let pending = PendingAdmin {
            admin: admin.clone(),
            effective_at,
        };
        env.storage()
            .instance()
            .set(&DataKey::PendingAdmin, &pending);
        extend_ttl(&env);
        AdminProposed {
            admin,
            effective_at,
        }
        .publish(&env);
    }

    /// The current admin takes the proposal back. Possible until it is accepted.
    pub fn cancel_admin(env: Env) {
        Self::admin(env.clone()).require_auth();
        let waiting = Self::pending_admin(env.clone()).is_some();
        require(&env, waiting, Error::NothingPending);
        env.storage().instance().remove(&DataKey::PendingAdmin);
        extend_ttl(&env);
        AdminCancelled {}.publish(&env);
    }

    /// The proposed admin takes over. The signature proves the address works.
    pub fn accept_admin(env: Env) {
        let Some(pending) = Self::pending_admin(env.clone()) else {
            panic_with_error!(&env, Error::NothingPending);
        };
        pending.admin.require_auth();
        let now = env.ledger().timestamp();
        require(&env, now >= pending.effective_at, Error::TooEarly);
        let storage = env.storage().instance();
        storage.set(&DataKey::Admin, &pending.admin);
        storage.remove(&DataKey::PendingAdmin);
        extend_ttl(&env);
        AdminChanged {
            admin: pending.admin,
        }
        .publish(&env);
    }

    // ---- Views. The constructor sets every key, so the reads cannot fail. ----

    pub fn admin(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Admin).unwrap()
    }

    pub fn pending_admin(env: Env) -> Option<PendingAdmin> {
        env.storage().instance().get(&DataKey::PendingAdmin)
    }

    /// The rules that are waiting, and when they come into force. None once
    /// they have.
    pub fn pending_rules(env: Env) -> Option<PendingRules> {
        let now = env.ledger().timestamp();
        stored_pending(&env).filter(|pending| now < pending.effective_at)
    }

    pub fn reporter(env: Env) -> Address {
        rules(&env).reporter
    }

    /// Whether the admin stopped the reports and no rules that end that have come
    /// into force since (`suspend_reporter`).
    pub fn reporter_suspended(env: Env) -> bool {
        let Some(suspended) = env.storage().instance().get::<_, u64>(&DataKey::Suspended) else {
            return false;
        };
        let now = env.ledger().timestamp();
        !stored_pending(&env).is_some_and(|pending| {
            // Then `Rules` still holds those of the reporter who was stopped.
            let later = now >= pending.effective_at && pending.effective_at > suspended;
            let proposed_after = pending.effective_at - pricing::CHANGE_DELAY_SECS >= suspended;
            later && (proposed_after || pending.rules.reporter != stored_rules(&env).reporter)
        })
    }

    pub fn params(env: Env) -> Params {
        rules(&env).params
    }

    pub fn oracles(env: Env) -> Vec<Address> {
        rules(&env).oracles
    }

    pub fn asset(env: Env) -> Asset {
        rules(&env).asset
    }

    pub fn last_report(env: Env) -> NavPoint {
        env.storage().instance().get(&DataKey::Nav).unwrap()
    }

    /// The values a new report is compared with, oldest first, as of the last
    /// report. Those replaced more than 24 hours ago no longer count.
    pub fn recent_values(env: Env) -> Vec<ValueInForce> {
        env.storage().instance().get(&DataKey::Recent).unwrap()
    }

    /// The range of the official value on each day with a report, oldest
    /// first, as of the last one. Those of over thirty days ago no longer count.
    pub fn daily_values(env: Env) -> Vec<DayRange> {
        env.storage().instance().get(&DataKey::Days).unwrap()
    }
}

fn require(env: &Env, condition: bool, error: Error) {
    if !condition {
        panic_with_error!(env, error);
    }
}

fn require_valid(env: &Env, rules: &Rules) {
    let Rules {
        params, oracles, ..
    } = rules;
    require(env, pricing::params_valid(params), Error::InvalidParams);
    let listed = oracle::list_valid(oracles, params.min_oracles);
    require(env, listed, Error::InvalidOracles);
}

/// The rules in force at this moment.
fn rules(env: &Env) -> Rules {
    let now = env.ledger().timestamp();
    match stored_pending(env) {
        Some(pending) if now >= pending.effective_at => pending.rules,
        _ => stored_rules(env),
    }
}

/// The rules in force before those of `stored_pending`.
fn stored_rules(env: &Env) -> Rules {
    env.storage().instance().get(&DataKey::Rules).unwrap()
}

/// The last proposal that was not cancelled, in force or not.
fn stored_pending(env: &Env) -> Option<PendingRules> {
    env.storage().instance().get(&DataKey::PendingRules)
}

fn accrued(env: &Env, rules: &Rules) -> i128 {
    let nav = PriceContract::last_report(env.clone()).nav;
    let elapsed = PriceContract::staleness_secs(env.clone());
    pricing::nav_accrued(nav, elapsed, &rules.params)
}

/// The lowest and the highest official value of the last thirty days. `accrued` is
/// the one now. A new accrual rate applies back to the last report, so the value
/// can have been higher under the old one: by 0.28% at most, less than going in
/// and out of the vault costs.
fn remembered(env: &Env, accrued: i128) -> (i128, i128) {
    let days = PriceContract::daily_values(env.clone());
    let nav = PriceContract::last_report(env.clone()).nav;
    pricing::remembered(&days, env.ledger().timestamp(), nav, accrued)
}

/// The accrual price, the middle of the oracles, and how far apart they may be.
fn read_market(env: &Env) -> (i128, oracle::Middle, u32) {
    let rules = rules(env);
    let accrued = accrued(env, &rules);
    match oracle::middle(env, &rules, accrued) {
        Some(middle) => (accrued, middle, rules.params.max_deviation_bps),
        None => panic_with_error!(env, Error::NotEnoughOracles),
    }
}

/// The same, once the newest reading agrees with the official value. Without
/// this, two sources that stopped before a fall would outvote the live one.
fn agreed_market(env: &Env) -> (i128, oracle::Middle, u32) {
    let (accrued, middle, max_deviation_bps) = read_market(env);
    let agrees = pricing::within_bps(middle.newest, accrued, max_deviation_bps);
    require(env, agrees, Error::PriceDeviation);
    (accrued, middle, max_deviation_bps)
}

fn near_or_fail(env: &Env, price: Option<i128>) -> i128 {
    match price {
        Some(price) => price,
        None => panic_with_error!(env, Error::PriceDeviation),
    }
}

/// Every write renews the contract's lifetime. Reports arrive every business
/// day, so the instance does not expire while the reporter is alive.
fn extend_ttl(env: &Env) {
    let max = env.storage().max_ttl();
    let (threshold, extend_to) = (TTL_THRESHOLD_LEDGERS.min(max), TTL_LEDGERS.min(max));
    env.storage().instance().extend_ttl(threshold, extend_to);
}
