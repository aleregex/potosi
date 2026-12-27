use super::*;
use crate::pricing::MAX_NAV;
use crate::RulesProposed;
use soroban_sdk::{
    testutils::{Events as _, MockAuth, MockAuthInvoke},
    vec, Event as _, IntoVal, Val,
};

#[test]
fn constructor_stores_the_configuration() {
    let s = Setup::new();
    assert_eq!(s.client.admin(), s.admin);
    assert_eq!(s.client.reporter(), s.reporter);
    assert_eq!(s.client.params(), default_params());
    assert_eq!(s.client.asset(), asset());
    assert_eq!(s.client.oracles().len(), 3);
    assert_eq!(s.client.last_report().nav, ONE);
}

fn deploy(params: Params, oracles: usize, nav: i128, timestamp: u64) {
    let env = new_env();
    let someone = Address::generate(&env);
    let mut list = Vec::new(&env);
    for _ in 0..oracles {
        list.push_back(silent_oracle(&env));
    }
    let oracles = list;
    let args = (&someone, &someone, params, oracles, asset(), nav, timestamp);
    env.register(PriceContract, args);
}

#[test]
fn constructor_accepts_the_bounds() {
    deploy(default_params(), 2, MAX_NAV, START);
}

#[test]
#[should_panic(expected = "Error(Contract, #100)")]
fn constructor_rejects_invalid_params() {
    let mut params = default_params();
    params.min_oracles = 0;
    deploy(params, 2, ONE, START);
}

#[test]
#[should_panic(expected = "Error(Contract, #101)")]
fn constructor_rejects_fewer_sources_than_a_price_needs() {
    deploy(default_params(), 1, ONE, START);
}

#[test]
#[should_panic(expected = "Error(Contract, #18)")]
fn constructor_rejects_a_value_of_zero() {
    deploy(default_params(), 2, 0, START);
}

#[test]
#[should_panic(expected = "Error(Contract, #18)")]
fn constructor_rejects_a_time_in_the_future() {
    deploy(default_params(), 2, ONE, START + 1);
}

/// Proposes `change` to the rules in force, waits for it, and checks both.
#[track_caller]
fn propose_and_wait(s: &Setup, change: impl FnOnce(&mut Rules)) -> Rules {
    let before = s.rules();
    let mut rules = before.clone();
    change(&mut rules);
    let now = s.env.ledger().timestamp();
    s.client.mock_all_auths().propose_rules(&rules);
    let event = RulesProposed {
        rules: rules.clone(),
        effective_at: now + DELAY,
    };
    let expected = [event.to_xdr(&s.env, &s.client.address)];
    assert_eq!(s.env.events().all(), expected);
    assert_eq!(s.rules(), before);
    s.env.ledger().set_timestamp(now + DELAY);
    assert_eq!(s.rules(), rules);
    rules
}

#[test]
fn new_params_are_announced_and_come_into_force() {
    let s = Setup::new();
    let rules = propose_and_wait(&s, |rules| rules.params.max_deviation_bps = 25);
    assert_eq!(s.client.params(), rules.params);
    assert_ne!(s.client.params(), default_params());
}

#[test]
fn a_new_reporter_is_announced_and_comes_into_force() {
    let s = Setup::new();
    let reporter = Address::generate(&s.env);
    propose_and_wait(&s, |rules| rules.reporter = reporter.clone());
    assert_eq!(s.client.reporter(), reporter);
    assert_eq!(s.client.params(), default_params());
}

#[test]
fn new_oracles_are_announced_and_come_into_force() {
    let s = Setup::new();
    let oracles = vec![
        &s.env,
        s.oracles[2].address.clone(),
        s.oracles[0].address.clone(),
    ];
    let asset = Asset::Stellar(Address::generate(&s.env));
    propose_and_wait(&s, |rules| {
        rules.oracles = oracles.clone();
        rules.asset = asset.clone();
    });
    assert_eq!(s.client.oracles(), oracles);
    assert_eq!(s.client.asset(), asset);
}

#[track_caller]
fn assert_oracles_rejected(s: &Setup, oracles: &Vec<Address>) {
    let mut rules = s.rules();
    rules.oracles = oracles.clone();
    let outcome = s.client.mock_all_auths().try_propose_rules(&rules);
    assert_rejected(outcome, Error::InvalidOracles);
    assert_eq!(s.client.pending_rules(), None);
}

#[test]
fn a_proposal_rejects_duplicate_oracles() {
    let s = Setup::new();
    let mut oracles = s.client.oracles();
    oracles.push_back(oracles.get_unchecked(0));
    assert_oracles_rejected(&s, &oracles);
}

#[test]
fn a_proposal_rejects_more_than_ten_oracles() {
    let s = Setup::with_prices(&[ONE; 10]);
    let mut oracles = s.client.oracles();
    oracles.push_back(s.env.register(TestOracle, ()));
    assert_oracles_rejected(&s, &oracles);
}

#[test]
fn a_proposal_rejects_oracles_that_are_not_wasm_contracts() {
    use soroban_sdk::testutils::MockAuthContract;
    let s = Setup::new();
    let good = s.oracles[0].address.clone();
    let missing = Address::generate(&s.env);
    assert_oracles_rejected(&s, &vec![&s.env, good.clone(), missing]);
    let token = s
        .env
        .register_stellar_asset_contract_v2(s.admin.clone())
        .address();
    assert_oracles_rejected(&s, &vec![&s.env, good.clone(), token]);
    // Control: any Wasm contract is accepted here and ignored when it fails.
    let other = s.env.register(MockAuthContract, ());
    let mut rules = s.rules();
    rules.oracles = vec![&s.env, good, other];
    s.client.mock_all_auths().propose_rules(&rules);
}

/// Fewer sources than a price needs would stop everything that has a price.
#[test]
fn a_proposal_needs_as_many_oracles_as_a_price() {
    let s = Setup::new();
    let one = s.oracles[0].address.clone();
    assert_oracles_rejected(&s, &vec![&s.env, one]);
    assert_oracles_rejected(&s, &vec![&s.env]);
    let mut rules = s.rules();
    rules.params.min_oracles = 4;
    let outcome = s.client.mock_all_auths().try_propose_rules(&rules);
    assert_rejected(outcome, Error::InvalidOracles);
    rules.params.min_oracles = 3;
    s.client.mock_all_auths().propose_rules(&rules);
}

/// Two answers out of four could be the two that lie.
#[test]
fn a_price_needs_more_than_half_of_the_oracles() {
    let s = Setup::with_prices(&[ONE; 6]);
    for (listed, needed) in [(2, 2), (3, 2), (4, 3), (5, 3), (6, 4)] {
        let mut rules = s.rules();
        rules.oracles = rules.oracles.slice(..listed);
        rules.params.min_oracles = needed;
        s.client.mock_all_auths().propose_rules(&rules);
        s.client.mock_all_auths().cancel_rules();
        if listed > 3 {
            rules.params.min_oracles = needed - 1;
            let outcome = s.client.mock_all_auths().try_propose_rules(&rules);
            assert_rejected(outcome, Error::InvalidOracles);
        }
    }
}

/// Signs `fn_name(args)` as `signer` and as nobody else.
fn signed_by<T>(
    s: &Setup,
    signer: &Address,
    fn_name: &str,
    args: Vec<Val>,
    call: impl FnOnce(&PriceContractClient) -> T,
) -> T {
    let invoke = MockAuthInvoke {
        contract: &s.client.address,
        fn_name,
        args,
        sub_invokes: &[],
    };
    let auth = MockAuth {
        address: signer,
        invoke: &invoke,
    };
    call(&s.client.mock_auths(core::slice::from_ref(&auth)))
}

/// Every function of the admin, with nobody's signature, the reporter's and
/// the admin's.
#[test]
fn only_the_admin_proposes_and_cancels() {
    let s = Setup::new();
    let rules = s.rules();
    let next = Address::generate(&s.env);
    let none = Vec::<Val>::new(&s.env);
    type Call = std::boxed::Box<dyn Fn(&PriceContractClient) -> Outcome<()>>;
    let (r, n) = (rules.clone(), next.clone());
    let calls: [(&str, Vec<Val>, Call); 5] = [
        (
            "propose_rules",
            (rules,).into_val(&s.env),
            std::boxed::Box::new(move |c| c.try_propose_rules(&r)),
        ),
        (
            "cancel_rules",
            none.clone(),
            std::boxed::Box::new(|c| c.try_cancel_rules()),
        ),
        (
            "propose_admin",
            (next,).into_val(&s.env),
            std::boxed::Box::new(move |c| c.try_propose_admin(&n)),
        ),
        (
            "suspend_reporter",
            none.clone(),
            std::boxed::Box::new(|c| c.try_suspend_reporter()),
        ),
        (
            "cancel_admin",
            none,
            std::boxed::Box::new(|c| c.try_cancel_admin()),
        ),
    ];
    for (name, args, call) in &calls {
        assert_auth_failure(call(&s.client));
        assert_auth_failure(signed_by(&s, &s.reporter, name, args.clone(), call));
        let outcome = signed_by(&s, &s.admin, name, args.clone(), call);
        assert_eq!(outcome, Ok(Ok(())), "{name}");
    }
}

#[test]
fn error_codes_match_the_shared_list() {
    let codes = [
        (Error::NotAuthorized, 1),
        (Error::StalePrice, 5),
        (Error::PriceDeviation, 6),
        (Error::NotEnoughOracles, 7),
        (Error::InvalidReport, 18),
        (Error::ReportTooSoon, 19),
        (Error::NothingPending, 20),
        (Error::TooEarly, 21),
        (Error::ReporterSuspended, 22),
        (Error::InvalidParams, 100),
        (Error::InvalidOracles, 101),
    ];
    for (error, code) in codes {
        assert_eq!(error as u32, code);
    }
}
