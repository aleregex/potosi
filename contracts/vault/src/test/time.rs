//! The mint limit falls as the official value ages (rule 4).

use super::*;

#[test]
fn the_age_of_the_data_drives_the_limit() {
    // Age, limit in basis points, and what 1,000 bonds at 1.0850000 allow.
    let table = [
        (0, 9_000, LIMIT_1000),
        (12 * HOUR, 9_000, LIMIT_1000),
        (42 * HOUR, 8_500, 9_222_500_000),
        (72 * HOUR, 8_000, 8_680_000_000),
        (96 * HOUR, 8_000, 8_680_000_000),
    ];
    for (age, bps, limit) in table {
        let s = Setup::new();
        let user = s.position(1_000 * UNIT, 0);
        s.at(age);
        assert_eq!(s.price.max_ltv_bps(), bps);
        s.reject(Op::Mint, &user, limit + 1, Error::AboveLimit);
        s.reject(Op::Pay, &user, limit + 1, Error::AboveLimit);
        s.accept(Op::Mint, &user, limit);
        s.reject(Op::Withdraw, &user, 1, Error::AboveLimit);
    }
}

#[test]
fn a_healthy_position_ends_up_above_the_limit_on_its_own() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, LIMIT_1000);
    let before = s.state(&user);
    s.at(72 * HOUR);
    assert_eq!(s.state(&user), before);
    s.reject(Op::Mint, &user, 1, Error::AboveLimit);
    s.reject(Op::Pay, &user, 1, Error::AboveLimit);
    s.reject(Op::Withdraw, &user, 1, Error::AboveLimit);

    // Repaying down to the new limit makes it healthy again.
    s.accept(Op::Repay, &user, LIMIT_1000 - 8_680_000_000);
    s.reject(Op::Mint, &user, 1, Error::AboveLimit);
    s.accept(Op::Repay, &user, 1);
    s.accept(Op::Mint, &user, 1);
}

#[test]
fn issuance_pauses_after_96_hours() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 100 * UNIT);
    let debt_free = s.position(UNIT, 0);
    s.at(96 * HOUR);
    s.accept(Op::Mint, &user, 1);
    s.accept(Op::Withdraw, &user, 1);

    s.at(96 * HOUR + 1);
    assert_eq!(s.price.max_ltv_bps(), 0);
    for op in [Op::Mint, Op::Pay, Op::Withdraw] {
        s.reject(op, &user, 1, Error::StalePrice);
    }
    s.accept(Op::Withdraw, &debt_free, UNIT);
    s.accept(Op::Repay, &user, 100 * UNIT + 1);
    s.accept(Op::Withdraw, &user, 1_000 * UNIT - 1);
}

#[test]
fn a_new_official_value_resumes_issuance() {
    let s = Setup::new();
    let user = s.position(1_000 * UNIT, 0);
    s.at(100 * HOUR);
    s.reject(Op::Mint, &user, 1, Error::StalePrice);
    s.price.report_nav(&NAV, &(START + 100 * HOUR));
    s.accept(Op::Mint, &user, LIMIT_1000);
}
