//! Freezes and clawbacks by the bond issuer. What happens in each case, in
//! plain words: `docs/freeze.md`.
//!
//! The books, exactly and at any moment:
//!
//! ```text
//! total collateral + reserve == bonds held + shortfall + unbooked loss
//! ```
//!
//! The unbooked loss is not stored: it is whatever is missing. Below zero it
//! is an excess, and the next `sync` books it.

use soroban_sdk::{Address, Env};

use crate::external::{is_frozen, BondClient};
use crate::math::{add, sub};
use crate::storage;
use crate::types::{
    Error, ExcessBooked, LossBooked, LossWrittenOff, Position, PositionFrozen, PositionReleased,
    PositionState, PositionUnfrozen, ShortfallCovered, Totals, VaultFrozen, VaultUnfrozen,
};
use crate::{bond_client, require};

/// Everything a sync can change, except the state of the position.
#[derive(Clone, PartialEq)]
struct Books {
    position: Position,
    totals: Totals,
    shortfall: i128,
}

/// Brings the books in line with the issuer's flags and with the bonds held.
/// Only `user` can pay for missing bonds, and only while the issuer has that
/// user frozen. What they cannot pay stays unbooked.
pub fn sync(env: &Env, user: &Address) -> Result<(), Error> {
    let bond = bond_client(env);
    observe_vault(env, is_frozen(&bond, &env.current_contract_address()));

    let user_frozen = is_frozen(&bond, user);
    let before = Books {
        position: storage::position(env, user),
        totals: storage::totals(env),
        shortfall: storage::shortfall(env),
    };
    let mut books = before.clone();
    let missing = missing_bonds(env, &bond, &books.totals, books.shortfall)?;
    if missing > 0 && user_frozen {
        charge_position(env, user, &mut books, missing)?;
    } else if missing < 0 {
        book_excess(env, &mut books, sub(0, missing)?)?;
    }
    cover_shortfall(env, &mut books.totals, &mut books.shortfall)?;
    update_state(env, user, user_frozen, &mut books.position);

    if books.position != before.position {
        storage::save(env, user, &books.position, &books.totals);
    } else if books.totals != before.totals {
        storage::save_totals(env, &books.totals);
    }
    if books.shortfall != before.shortfall {
        storage::set_shortfall(env, books.shortfall);
    }
    Ok(())
}

/// Books the whole unbooked loss: the reserve pays first, and the rest is
/// shortfall. The caller has authorized the admin.
pub fn write_off(env: &Env) -> Result<(), Error> {
    let mut totals = storage::totals(env);
    let mut shortfall = storage::shortfall(env);
    let missing = missing_bonds(env, &bond_client(env), &totals, shortfall)?;
    if missing <= 0 {
        return Ok(());
    }
    let from_reserve = missing.min(totals.reserve);
    let to_shortfall = sub(missing, from_reserve)?;
    totals.reserve = sub(totals.reserve, from_reserve)?;
    shortfall = add(shortfall, to_shortfall)?;
    LossWrittenOff {
        missing,
        from_reserve,
        to_shortfall,
    }
    .publish(env);
    cover_shortfall(env, &mut totals, &mut shortfall)?;
    storage::save_totals(env, &totals);
    storage::set_shortfall(env, shortfall);
    Ok(())
}

/// Reopens a position that lost collateral, once the issuer has unfrozen the
/// user. The caller has authorized the admin.
pub fn release(env: &Env, user: Address) -> Result<(), Error> {
    require(!is_frozen(&bond_client(env), &user), Error::PositionFrozen)?;
    if !storage::clawed_back(env, &user) {
        return Ok(());
    }
    storage::clear_clawed_back(env, &user);
    let mut position = storage::position(env, &user);
    position.state = PositionState::Active;
    storage::save(env, &user, &position, &storage::totals(env));
    PositionReleased { user }.publish(env);
    Ok(())
}

/// Nobody leaves, and no PTSI is issued, while bonds are missing and it is not
/// settled who pays for them.
pub fn require_no_unbooked_loss(env: &Env, bond: &BondClient) -> Result<(), Error> {
    let totals = storage::totals(env);
    let missing = missing_bonds(env, bond, &totals, storage::shortfall(env))?;
    require(missing <= 0, Error::UnbookedLoss)
}

/// Bonds the books expect that are neither held nor known to be lost.
/// Negative when there are more bonds than expected.
fn missing_bonds(
    env: &Env,
    bond: &BondClient,
    totals: &Totals,
    shortfall: i128,
) -> Result<i128, Error> {
    let expected = add(totals.collateral, totals.reserve)?;
    let held = bond.balance(&env.current_contract_address());
    sub(expected, add(held, shortfall)?)
}

/// Takes missing bonds out of the position, as far as its collateral goes.
fn charge_position(
    env: &Env,
    user: &Address,
    books: &mut Books,
    missing: i128,
) -> Result<(), Error> {
    let amount = missing.min(books.position.collateral);
    if amount == 0 {
        return Ok(());
    }
    books.position.collateral = sub(books.position.collateral, amount)?;
    books.totals.collateral = sub(books.totals.collateral, amount)?;
    storage::mark_clawed_back(env, user);
    LossBooked {
        user: user.clone(),
        amount,
        collateral: books.position.collateral,
        unbooked: sub(missing, amount)?,
    }
    .publish(env);
    Ok(())
}

/// Bonds nobody expected lower the shortfall first. The rest is reserve.
fn book_excess(env: &Env, books: &mut Books, excess: i128) -> Result<(), Error> {
    let to_shortfall = excess.min(books.shortfall);
    let to_reserve = sub(excess, to_shortfall)?;
    books.shortfall = sub(books.shortfall, to_shortfall)?;
    books.totals.reserve = add(books.totals.reserve, to_reserve)?;
    ExcessBooked {
        excess,
        to_shortfall,
        to_reserve,
    }
    .publish(env);
    Ok(())
}

/// What the reserve gained since the loss (fees, sales) pays for it. After
/// this, a shortfall is only possible with an empty reserve.
fn cover_shortfall(env: &Env, totals: &mut Totals, shortfall: &mut i128) -> Result<(), Error> {
    let amount = totals.reserve.min(*shortfall);
    if amount == 0 {
        return Ok(());
    }
    *shortfall = sub(*shortfall, amount)?;
    totals.reserve = sub(totals.reserve, amount)?;
    ShortfallCovered {
        amount,
        shortfall: *shortfall,
    }
    .publish(env);
    Ok(())
}

/// Frozen while the issuer says so, and after losing collateral until the
/// admin releases the position.
fn update_state(env: &Env, user: &Address, user_frozen: bool, position: &mut Position) {
    let frozen = user_frozen || storage::clawed_back(env, user);
    if frozen && position.state != PositionState::Frozen {
        position.state = PositionState::Frozen;
        PositionFrozen { user: user.clone() }.publish(env);
    } else if !frozen && position.state == PositionState::Frozen {
        position.state = PositionState::Active;
        PositionUnfrozen { user: user.clone() }.publish(env);
    }
}

/// Announces that the issuer froze or unfroze the vault, once per change.
fn observe_vault(env: &Env, frozen: bool) {
    if frozen == storage::vault_seen_frozen(env) {
        return;
    }
    storage::set_vault_seen_frozen(env, frozen);
    if frozen {
        VaultFrozen {}.publish(env);
    } else {
        VaultUnfrozen {}.publish(env);
    }
}
