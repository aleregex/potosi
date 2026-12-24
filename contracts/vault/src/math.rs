//! Checked arithmetic. Every overflow is a rejection.

use crate::types::Error;

/// One whole unit: amounts and prices have 7 decimals.
const SCALE: i128 = 10_000_000;
/// 100% in basis points.
pub const BPS: i128 = 10_000;

pub fn add(a: i128, b: i128) -> Result<i128, Error> {
    a.checked_add(b).ok_or(Error::MathOverflow)
}

pub fn sub(a: i128, b: i128) -> Result<i128, Error> {
    a.checked_sub(b).ok_or(Error::MathOverflow)
}

fn mul(a: i128, b: i128) -> Result<i128, Error> {
    a.checked_mul(b).ok_or(Error::MathOverflow)
}

/// a x b / divisor. Every caller passes non-negative numbers, so it rounds down.
fn mul_div(a: i128, b: i128, divisor: i128) -> Result<i128, Error> {
    mul(a, b)?.checked_div(divisor).ok_or(Error::MathOverflow)
}

/// What `bonds` are worth in PTSI.
pub fn value_of(bonds: i128, price: i128) -> Result<i128, Error> {
    mul_div(bonds, price, SCALE)
}

/// How many bonds `ptsi` is worth.
pub fn bonds_for(ptsi: i128, price: i128) -> Result<i128, Error> {
    mul_div(ptsi, SCALE, price)
}

/// PTSI paid for `bonds`, after the fee. Divides once, at the end.
pub fn sale_proceeds(bonds: i128, price: i128, fee_bps: u32) -> Result<i128, Error> {
    let kept = sub(BPS, i128::from(fee_bps))?;
    mul_div(mul(bonds, price)?, kept, SCALE * BPS)
}

/// Bonds whose sale pays at least `ptsi`, after the fee. Rounds up.
pub fn bonds_to_raise(ptsi: i128, price: i128, fee_bps: u32) -> Result<i128, Error> {
    let kept = mul(price, sub(BPS, i128::from(fee_bps))?)?;
    let needed = mul(ptsi, SCALE * BPS)?;
    add(needed, sub(kept, 1)?)?
        .checked_div(kept)
        .ok_or(Error::MathOverflow)
}

/// What is left of `amount` after the fee.
pub fn less_fee(amount: i128, fee_bps: u32) -> Result<i128, Error> {
    let kept = sub(BPS, i128::from(fee_bps))?;
    mul_div(amount, kept, BPS)
}

/// Bonds worth `debt` plus the bonus. Divides once, at the end.
pub fn bonds_with_bonus(debt: i128, price: i128, bonus_bps: u32) -> Result<i128, Error> {
    let share = add(BPS, i128::from(bonus_bps))?;
    mul_div(mul(debt, share)?, SCALE, mul(price, BPS)?)
}

/// Whether `debt` is above `ltv_bps` of what `collateral` is worth. No
/// division, so nothing is rounded.
pub fn debt_above(debt: i128, collateral: i128, price: i128, ltv_bps: u32) -> Result<bool, Error> {
    let threshold = mul(mul(collateral, price)?, i128::from(ltv_bps))?;
    Ok(mul(debt, SCALE * BPS)? > threshold)
}

/// Largest debt `collateral` can carry: collateral x price x limit. None of
/// the factors is negative, so the division rounds down, against the user.
pub fn max_debt(collateral: i128, price: i128, ltv_bps: u32) -> Result<i128, Error> {
    collateral
        .checked_mul(price)
        .and_then(|value| value.checked_mul(i128::from(ltv_bps)))
        .map(|scaled| scaled / (SCALE * BPS))
        .ok_or(Error::MathOverflow)
}
