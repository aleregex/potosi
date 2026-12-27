use super::*;
use crate::pricing::{self, MAX_NAV};
use oracles::test_oracle::Mode;
use proptest::prelude::*;

/// What one oracle will answer. The price is relative to the official value.
#[derive(Clone, Debug)]
struct Source {
    price: i128,
    decimals: u32,
    /// Seconds before now; negative means in the future.
    age: i64,
    mode: Mode,
}

fn price(nav: i128) -> impl Strategy<Value = i128> {
    prop_oneof![
        // Around the 0.50% deviation limit, then around the 5% range limit.
        12 => (9_945i128..=10_075).prop_map(move |bps| nav * bps / 10_000),
        3 => (9_400i128..=10_600).prop_map(move |bps| nav * bps / 10_000),
        1 => any::<i128>(),
        1 => prop_oneof![Just(0), Just(i128::MAX), Just(i128::MIN)],
    ]
}

fn source(nav: i128) -> impl Strategy<Value = Source> {
    let decimals = prop_oneof![16 => Just(7u32), 1 => 0u32..60];
    let age = prop_oneof![4 => 0i64..HOUR as i64, 1 => -600i64..3 * HOUR as i64];
    let mode = prop_oneof![
        20 => Just(Mode::Healthy),
        1 => Just(Mode::NoData),
        1 => Just(Mode::PanicOnPrice),
        1 => Just(Mode::PanicOnDecimals),
    ];
    (price(nav), decimals, age, mode).prop_map(|(price, decimals, age, mode)| Source {
        price,
        decimals,
        age,
        mode,
    })
}

fn scenario() -> impl Strategy<Value = (i128, u64, std::vec::Vec<Source>)> {
    let nav = prop_oneof![4 => 9_000_000i128..12_000_000, 1 => 1i128..=MAX_NAV / 10];
    (nav, 0..30 * DAY).prop_flat_map(|(nav, elapsed)| {
        let sources = proptest::collection::vec(source(nav), 0..8);
        (Just(nav), Just(elapsed), sources)
    })
}

proptest! {
    #![proptest_config(ProptestConfig {
        failure_persistence: None,
        ..ProptestConfig::with_cases(512)
    })]

    /// Whatever the oracles answer, the mint price is above zero and at most the
    /// accrual price, or the call fails with a known error. So it is also at most
    /// a value that grows at the assumed yield, which says nothing about a real
    /// bond.
    #[test]
    fn mint_price_fails_cleanly_or_is_at_most_the_accrual_price(
        (nav, elapsed, sources) in scenario()
    ) {
        let s = Setup::with(nav, &std::vec![nav; sources.len()]);
        s.at(elapsed);
        let now = (START + elapsed) as i64;
        for (oracle, source) in s.oracles.iter().zip(&sources) {
            oracle.set_price(&source.price, &((now - source.age) as u64));
            oracle.set_decimals(&source.decimals);
            oracle.set_mode(&source.mode);
        }
        match s.client.try_mint_price() {
            Ok(Ok(price)) => {
                prop_assert!(price > 0);
                prop_assert!(price <= assumed_value(nav, elapsed));
                prop_assert!(price <= s.client.nav_accrued());
            }
            Err(Ok(error)) => prop_assert!(
                error == Error::NotEnoughOracles.into() || error == Error::PriceDeviation.into(),
                "unexpected {error:?}"
            ),
            other => prop_assert!(false, "unexpected {other:?}"),
        }
    }

    /// The accrual price never falls as time passes, and stays under a value that
    /// grows at an assumed 0.0001150 a day, faster than the contract's 0.0000800.
    /// A real bond can grow slower: `accrual::accrual_against_the_real_history`.
    #[test]
    fn accrual_grows_with_time_and_stays_under_an_assumed_yield(
        nav in 1i128..=MAX_NAV, earlier in 0..30 * DAY, more in 0..30 * DAY
    ) {
        let params = default_params();
        let first = pricing::nav_accrued(nav, earlier, &params);
        let second = pricing::nav_accrued(nav, earlier + more, &params);
        prop_assert!(nav <= first && first <= second);
        prop_assert!(second <= assumed_value(nav, earlier + more));
    }

    /// The mint limit never rises as the official value ages, and is either zero
    /// or between 80% and 90%.
    #[test]
    fn limit_stays_in_bounds_and_never_rises(earlier in 0..120 * HOUR, more in 0..120 * HOUR) {
        let params = default_params();
        let first = pricing::max_ltv_bps(earlier, &params);
        let second = pricing::max_ltv_bps(earlier + more, &params);
        prop_assert!(second <= first && first <= 9_000);
        prop_assert!(first == 0 || first >= 8_000);
    }

    /// Whatever price and number of decimals an oracle reports, the price in 7
    /// decimals is the reported one with the rest cut, or is refused because it
    /// does not fit. Nothing stops the contract.
    #[test]
    fn normalizing_cuts_or_refuses_and_never_panics(
        price in prop_oneof![any::<i128>(), -1_000_000_000_000i128..1_000_000_000_000],
        decimals in any::<u32>()
    ) {
        for decimals in [decimals, decimals % 64] {
            let normalized = pricing::normalize(price, decimals);
            if decimals <= 7 {
                // Units added: exact, or too large for the type.
                let scale = 10u128.pow(7 - decimals);
                let fits = price.unsigned_abs() <= i128::MIN.unsigned_abs() / scale;
                prop_assert_eq!(normalized.is_some(), fits);
                if let Some(value) = normalized {
                    prop_assert_eq!(value.signum(), price.signum());
                    prop_assert_eq!(value.unsigned_abs() / scale, price.unsigned_abs());
                    prop_assert_eq!(value.unsigned_abs() % scale, 0);
                }
            } else {
                // Units cut. 10^38 is the largest power of ten the type holds.
                prop_assert_eq!(normalized.is_some(), decimals <= 7 + 38);
                if let Some(value) = normalized {
                    let scale = 10i128.pow(decimals - 7);
                    let cut = price - value * scale;
                    prop_assert!(cut.unsigned_abs() < scale.unsigned_abs());
                    prop_assert!(cut == 0 || cut.signum() == price.signum());
                }
            }
        }
    }
}
