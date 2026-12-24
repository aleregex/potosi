use super::*;
use crate::pricing::{MAX_ACCRUAL_CAP_SECS, MAX_ACCRUAL_RATE_PER_DAY, MAX_NAV};
use crate::{OraclesChanged, ParamsChanged, ReporterChanged};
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

fn deploy(params: Params, oracles: &[Address], nav: i128, timestamp: u64) {
    let env = new_env();
    let someone = Address::generate(&env);
    let oracles = Vec::from_slice(&env, oracles);
    let args = (&someone, &someone, params, oracles, asset(), nav, timestamp);
    env.register(PriceContract, args);
}

#[test]
fn constructor_accepts_the_bounds() {
    deploy(default_params(), &[], MAX_NAV, START);
}

#[test]
#[should_panic(expected = "Error(Contract, #100)")]
fn constructor_rejects_invalid_params() {
    let mut params = default_params();
    params.min_oracles = 0;
    deploy(params, &[], ONE, START);
}

#[test]
#[should_panic(expected = "Error(Contract, #18)")]
fn constructor_rejects_a_value_of_zero() {
    deploy(default_params(), &[], 0, START);
}

#[test]
#[should_panic(expected = "Error(Contract, #18)")]
fn constructor_rejects_a_time_in_the_future() {
    deploy(default_params(), &[], ONE, START + 1);
}

#[test]
fn set_params_stores_and_emits() {
    let s = Setup::new();
    let mut params = default_params();
    params.max_deviation_bps = 25;
    s.client.mock_all_auths().set_params(&params);
    let event = ParamsChanged {
        params: params.clone(),
    };
    let expected = [event.to_xdr(&s.env, &s.client.address)];
    assert_eq!(s.env.events().all(), expected);
    assert_eq!(s.client.params(), params);
}

#[test]
fn set_params_accepts_the_bounds() {
    let s = Setup::new();
    s.tune(|p| {
        p.ltv_fresh_bps = 10_000;
        p.ltv_aged_bps = 10_000;
        p.pause_secs = p.aged_secs;
        p.max_deviation_bps = 10_000;
        p.oracle_range_bps = 10_000;
        p.max_nav_jump_bps = 10_000;
        p.accrual_rate_per_day = MAX_ACCRUAL_RATE_PER_DAY;
        p.accrual_cap_secs = MAX_ACCRUAL_CAP_SECS;
        p.min_oracles = 10;
        p.min_report_gap_secs = DAY;
    });
    s.tune(|p| {
        p.accrual_rate_per_day = 0;
        p.min_oracles = 1;
    });
}

#[test]
fn set_params_rejects_every_inconsistent_set() {
    let changes: [fn(&mut Params); 15] = [
        |p| p.fresh_secs = p.aged_secs,
        |p| p.fresh_secs = p.aged_secs + 1,
        |p| p.pause_secs = p.aged_secs - 1,
        |p| p.ltv_fresh_bps = 10_001,
        |p| p.ltv_aged_bps = p.ltv_fresh_bps + 1,
        |p| p.max_deviation_bps = 10_001,
        |p| p.oracle_range_bps = 10_001,
        |p| p.max_nav_jump_bps = 10_001,
        |p| p.accrual_rate_per_day = -1,
        |p| p.accrual_rate_per_day = MAX_ACCRUAL_RATE_PER_DAY + 1,
        |p| p.accrual_cap_secs = MAX_ACCRUAL_CAP_SECS + 1,
        |p| p.min_oracles = 0,
        |p| p.min_oracles = 11,
        |p| p.min_report_gap_secs = HOUR - 1,
        |p| p.min_report_gap_secs = DAY + 1,
    ];
    let s = Setup::new();
    for (i, change) in changes.iter().enumerate() {
        let mut params = default_params();
        change(&mut params);
        let outcome = s.client.mock_all_auths().try_set_params(&params);
        assert!(outcome.is_err(), "set {i} was accepted");
        assert_rejected(outcome, Error::InvalidParams);
    }
    assert_eq!(s.client.params(), default_params());
}

#[test]
fn set_reporter_stores_and_emits() {
    let s = Setup::new();
    let reporter = Address::generate(&s.env);
    s.client.mock_all_auths().set_reporter(&reporter);
    let event = ReporterChanged {
        reporter: reporter.clone(),
    };
    let expected = [event.to_xdr(&s.env, &s.client.address)];
    assert_eq!(s.env.events().all(), expected);
    assert_eq!(s.client.reporter(), reporter);
}

#[test]
fn set_oracles_stores_and_emits() {
    let s = Setup::new();
    let oracles = vec![&s.env, s.oracles[2].address.clone()];
    let asset = Asset::Stellar(Address::generate(&s.env));
    s.client.mock_all_auths().set_oracles(&oracles, &asset);
    let event = OraclesChanged {
        oracles: oracles.clone(),
        asset: asset.clone(),
    };
    let expected = [event.to_xdr(&s.env, &s.client.address)];
    assert_eq!(s.env.events().all(), expected);
    assert_eq!(s.client.oracles(), oracles);
    assert_eq!(s.client.asset(), asset);
}

#[track_caller]
fn assert_oracles_rejected(s: &Setup, oracles: &Vec<Address>) {
    let outcome = s.client.mock_all_auths().try_set_oracles(oracles, &asset());
    assert_rejected(outcome, Error::InvalidOracles);
}

#[test]
fn set_oracles_rejects_duplicates() {
    let s = Setup::new();
    let mut oracles = s.client.oracles();
    oracles.push_back(oracles.get_unchecked(0));
    assert_oracles_rejected(&s, &oracles);
}

#[test]
fn set_oracles_rejects_more_than_ten() {
    let s = Setup::with_prices(&[ONE; 10]);
    let mut oracles = s.client.oracles();
    oracles.push_back(s.env.register(TestOracle, ()));
    assert_oracles_rejected(&s, &oracles);
}

#[test]
fn set_oracles_rejects_addresses_that_are_not_wasm_contracts() {
    use soroban_sdk::testutils::MockAuthContract;
    let s = Setup::new();
    let missing = Address::generate(&s.env);
    assert_oracles_rejected(&s, &vec![&s.env, missing]);
    let token = s
        .env
        .register_stellar_asset_contract_v2(s.admin.clone())
        .address();
    assert_oracles_rejected(&s, &vec![&s.env, token]);
    // Control: any Wasm contract is accepted here and ignored when it fails.
    let other = s.env.register(MockAuthContract, ());
    let client = s.client.mock_all_auths();
    client.set_oracles(&vec![&s.env, other], &asset());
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

#[test]
fn only_the_admin_changes_params() {
    let s = Setup::new();
    let params = default_params();
    let set = |signer: &Address| {
        let args = (params.clone(),).into_val(&s.env);
        signed_by(&s, signer, "set_params", args, |c| {
            c.try_set_params(&params)
        })
    };
    assert_auth_failure(s.client.try_set_params(&params));
    assert_auth_failure(set(&s.reporter));
    assert_eq!(set(&s.admin), Ok(Ok(())));
}

#[test]
fn only_the_admin_changes_the_reporter() {
    let s = Setup::new();
    let next = Address::generate(&s.env);
    let set = |signer: &Address| {
        let args = (next.clone(),).into_val(&s.env);
        signed_by(&s, signer, "set_reporter", args, |c| {
            c.try_set_reporter(&next)
        })
    };
    assert_auth_failure(s.client.try_set_reporter(&next));
    assert_auth_failure(set(&s.reporter));
    assert_eq!(set(&s.admin), Ok(Ok(())));
}

#[test]
fn only_the_admin_changes_the_oracles() {
    let s = Setup::new();
    let oracles = s.client.oracles();
    let set = |signer: &Address| {
        let args = (oracles.clone(), asset()).into_val(&s.env);
        signed_by(&s, signer, "set_oracles", args, |c| {
            c.try_set_oracles(&oracles, &asset())
        })
    };
    assert_auth_failure(s.client.try_set_oracles(&oracles, &asset()));
    assert_auth_failure(set(&s.reporter));
    assert_eq!(set(&s.admin), Ok(Ok(())));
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
        (Error::InvalidParams, 100),
        (Error::InvalidOracles, 101),
    ];
    for (error, code) in codes {
        assert_eq!(error as u32, code);
    }
}
