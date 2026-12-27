//! 22 February 2026, replayed on these contracts. One trade moved the market
//! price of a real tokenized bond about 100 times, and a lending pool lent
//! against that price. See `docs/february.md`.
//!
//! The numbers are the public record in `docs/evidence/february-2026.json`,
//! read here as it is: with a copy, the two could differ.
//! `lib/potosi/february.ts` reads it too, and both have to reach the figures
//! under `expected`.

use proptest::prelude::*;
use soroban_sdk::testutils::Ledger as _;

use super::*;
use crate::math::max_debt;

const RECORD: &str = include_str!("../../../../docs/evidence/february-2026.json");

/// The whole number in `"field": "123"` or `"field": 123`.
fn number(text: &str, field: &str) -> i128 {
    let key = std::format!("\"{field}\": ");
    let (_, value) = text
        .split_once(&key)
        .unwrap_or_else(|| panic!("no {field}"));
    let value = value.trim_start_matches('"');
    let end = value.find(|c: char| !c.is_ascii_digit()).unwrap();
    value[..end].parse().unwrap()
}

/// The text of one fact, up to the next one.
fn fact(id: &str) -> &'static str {
    let (_, rest) = RECORD
        .split_once(&std::format!("\"id\": \"{id}\""))
        .unwrap_or_else(|| panic!("the record has no {id}"));
    rest.split("\"id\": ").next().unwrap()
}

fn units(id: &str) -> i128 {
    number(fact(id), "units")
}

fn time(id: &str) -> u64 {
    number(fact(id), "unix") as u64
}

fn expected(figure: &str) -> i128 {
    number(RECORD.split_once("\"expected\": ").unwrap().1, figure)
}

struct Loan {
    at: u64,
    /// Locked since the loan before.
    bonds: i128,
    /// In dollars.
    asked: i128,
}

/// The three loans of that day. USDC counts as a dollar; the last one was in
/// XLM, at the price the same feed gave.
fn loans() -> [Loan; 3] {
    let loan = |id: &str, bonds: &[&str]| Loan {
        at: time(id),
        bonds: bonds.iter().map(|id| units(id)).sum(),
        asked: units(id),
    };
    let earlier = ["bonds-1", "bonds-2", "bonds-3", "bonds-4", "bonds-5"];
    let mut third = loan("loan-3", &["bonds-7"]);
    third.asked = third.asked * units("xlm-0020") / UNIT;
    [
        loan("loan-1", &earlier),
        loan("loan-2", &["bonds-6"]),
        third,
    ]
}

/// The contracts over the official value of 20 February, at 00:20 of the 22nd,
/// with these readings.
fn that_day(sources: [i128; 3]) -> Setup {
    let s = Setup::with_official(units("official-value"), time("official-value"));
    s.env.ledger().set_timestamp(time("reading-0020"));
    publish(&s, sources);
    s
}

fn publish(s: &Setup, sources: [i128; 3]) {
    for (oracle, price) in s.oracles.iter().zip(sources) {
        oracle.set_price(&price);
        oracle.stall();
    }
}

/// The naive rule: the market price is believed, whatever it is. A model of
/// that rule, not the code of any real lender. The limit is Potosí's own.
fn naive_lender_lends(asked: i128, owed: i128, bonds: i128, market: i128, limit: u32) -> bool {
    owed + asked <= max_debt(bonds, market, limit).unwrap()
}

#[test]
fn the_february_loans_are_refused_and_a_naive_lender_gives_them() {
    let pushed = units("reading-0020");
    let s = that_day([pushed; 3]);
    let user = s.user(expected("bonds"));

    let (mut bonds, mut naive) = (0, 0);
    for loan in loans() {
        s.env.ledger().set_timestamp(loan.at);
        s.accept(Op::Deposit, &user, loan.bonds);
        bonds += loan.bonds;
        let limit = s.price.max_ltv_bps();
        assert!(naive_lender_lends(loan.asked, naive, bonds, pushed, limit));
        naive += loan.asked;
        // Every source is dropped: too far from the official value.
        s.reject(Op::Mint, &user, loan.asked, Error::NotEnoughOracles);
        // Not even the smallest amount.
        s.reject(Op::Mint, &user, 1, Error::NotEnoughOracles);
    }

    let worth = bonds * s.price.nav_accrued() / UNIT;
    assert_eq!(bonds, expected("bonds"));
    assert_eq!(naive, expected("naiveLent"));
    assert_eq!(worth, expected("bondsWorth"));
    assert_eq!(naive - worth, expected("naiveShortfall"));
    assert_eq!(s.ptsi.total_supply(), expected("potosiLent"));

    // Five minutes later the market was back, and so is the vault.
    s.env.ledger().set_timestamp(time("reading-0025"));
    publish(&s, [units("reading-0025"); 3]);
    let price = s.price.mint_price();
    let allowed = max_debt(bonds, price, s.price.max_ltv_bps()).unwrap();
    assert_eq!(price, expected("laterPrice"));
    assert_eq!(allowed, expected("laterLent"));
    s.reject(Op::Mint, &user, allowed + 1, Error::AboveLimit);
    s.accept(Op::Mint, &user, allowed);
}

#[test]
fn one_pushed_source_of_three_does_not_move_the_price() {
    let official = units("official-value");
    let s = that_day([units("reading-0020"), official, official]);
    s.env.ledger().set_timestamp(time("loan-3"));
    let user = s.user(expected("bonds"));
    s.accept(Op::Deposit, &user, expected("bonds"));

    let price = s.price.mint_price();
    let limit = max_debt(expected("bonds"), price, s.price.max_ltv_bps()).unwrap();
    assert_eq!(price, expected("oneSourcePrice"));
    assert_eq!(limit, expected("oneSourceLimit"));
    s.reject(Op::Mint, &user, expected("naiveLent"), Error::AboveLimit);
    s.accept(Op::Mint, &user, limit);
}

/// How far above the accrual price a source may be, limit included.
const ALLOWED_BPS: i128 = 50;

proptest! {
    #![proptest_config(ProptestConfig {
        failure_persistence: None,
        ..ProptestConfig::with_cases(128)
    })]

    /// For any market price above the official value by more than the allowed
    /// distance, no new dollars are issued, whatever the amount and the way.
    #[test]
    fn a_market_price_too_far_above_the_official_value_issues_nothing(
        nav in 5_000_000i128..=20_000_000,
        elapsed in 0u64..=96 * HOUR,
        // Units above the highest price allowed: near it, or up to 1,000 dollars.
        above in proptest::array::uniform3(prop_oneof![1i128..=1_000_000, 1i128..=10_000 * UNIT]),
        amount in prop_oneof![Just(1i128), 1i128..=1_000_000 * UNIT],
    ) {
        let s = Setup::with_official(nav, START);
        let user = s.position(1_000 * UNIT, 0);
        s.at(elapsed);
        let highest = s.price.nav_accrued() * (10_000 + ALLOWED_BPS) / 10_000;

        // At the limit the vault works, so the refusals below are about the price.
        s.set_oracles(highest);
        prop_assert_eq!(s.price.mint_price(), s.price.nav_accrued());
        prop_assert_eq!(s.run(Op::Mint, &user, 1), Ok(()));
        let before = s.state(&user);

        publish(&s, above.map(|units| highest + units));
        for op in [Op::Mint, Op::Pay, Op::Sell] {
            let outcome = s.run(op, &user, amount);
            prop_assert!(
                outcome == Err(Error::PriceDeviation.into()) || outcome == Err(Error::NotEnoughOracles.into()),
                "{op:?} {outcome:?}"
            );
        }
        prop_assert_eq!(s.state(&user), before);
    }
}
