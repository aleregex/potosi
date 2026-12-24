//! How long the contract stays available. The ledgers are written out so that
//! a change in `lib.rs` is noticed.

use soroban_sdk::testutils::{storage::Instance as _, Ledger as _};

use super::*;

/// 30 days of ledgers, at 5 seconds each.
const THIRTY_DAYS: u32 = 518_400;
/// 7 days.
const SEVEN_DAYS: u32 = 120_960;

/// About 30 days, not the network's maximum, and only when less than about 7
/// days remain.
#[test]
fn a_report_keeps_the_contract_alive_for_30_days() {
    let s = Setup::new();
    s.env.mock_all_auths();
    let left = || {
        s.env
            .as_contract(&s.client.address, || s.env.storage().instance().get_ttl())
    };
    let report_after = |ledgers: u32| {
        let sequence = s.env.ledger().sequence();
        s.env.ledger().set_sequence_number(sequence + ledgers);
        let now = s.env.ledger().timestamp() + HOUR;
        s.env.ledger().set_timestamp(now);
        s.client.report_nav(&ONE, &now);
    };
    report_after(0);
    assert_eq!(left(), THIRTY_DAYS);
    report_after(100);
    assert_eq!(left(), THIRTY_DAYS - 100, "too soon to extend");
    report_after(THIRTY_DAYS - 100 - SEVEN_DAYS - 1);
    assert_eq!(left(), SEVEN_DAYS + 1);
    report_after(2);
    assert_eq!(left(), THIRTY_DAYS);
}
