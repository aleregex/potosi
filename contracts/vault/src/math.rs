//! Checked arithmetic. Every overflow is a rejection.

use crate::external::Terms;
use crate::types::Error;

/// One whole unit: amounts and prices have 7 decimals.
const SCALE: i128 = 10_000_000;
/// 100% in basis points.
const BPS: i128 = 10_000;

pub fn add(a: i128, b: i128) -> Result<i128, Error> {
    a.checked_add(b).ok_or(Error::MathOverflow)
}

pub fn sub(a: i128, b: i128) -> Result<i128, Error> {
    a.checked_sub(b).ok_or(Error::MathOverflow)
}

/// Largest debt `collateral` can carry: collateral x price x limit. None of
/// the factors is negative, so the division rounds down, against the user.
pub fn max_debt(collateral: i128, terms: &Terms) -> Result<i128, Error> {
    collateral
        .checked_mul(terms.price)
        .and_then(|value| value.checked_mul(i128::from(terms.ltv_bps)))
        .map(|scaled| scaled / (SCALE * BPS))
        .ok_or(Error::MathOverflow)
}
