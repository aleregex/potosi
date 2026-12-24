//! Freezes and clawbacks by the bond issuer. What happens in each case, in
//! plain words: `docs/freeze.md`.
//!
//! After every `sync`, exactly:
//!
//! ```text
//! total collateral + reserve == bonds held + shortfall
//! ```

use soroban_sdk::{Address, Env};

use crate::external::BondClient;
use crate::math::{add, sub};
use crate::storage;
use crate::types::{
    Error, ExcessBooked, LossBooked, Position, PositionFrozen, PositionState, PositionUnfrozen,
    ShortfallCovered, Totals, VaultFrozen, VaultUnfrozen,
};

/// Everything a sync can change, except the state of the position.
#[derive(Clone, PartialEq)]
struct Books {
    position: Position,
    totals: Totals,
    shortfall: i128,
}

/// Brings the books in line with the bonds held and with the issuer's flags.
/// Only the position of `user` can lose collateral, and only while the issuer
/// has that user frozen.
pub fn sync(env: &Env, user: &Address) -> Result<(), Error> {
    let bond = BondClient::new(env, &storage::contracts(env).bond);
    let vault = env.current_contract_address();
    observe_vault(env, bond.is_frozen(&vault));

    let user_frozen = bond.is_frozen(user);
    let before = Books {
        position: storage::position(env, user),
        totals: storage::totals(env),
        shortfall: storage::shortfall(env),
    };
    let mut books = before.clone();
    let expected = add(books.totals.collateral, books.totals.reserve)?;
    let accounted = add(bond.balance(&vault), books.shortfall)?;
    if expected > accounted {
        book_loss(
            env,
            user,
            user_frozen,
            &mut books,
            sub(expected, accounted)?,
        )?;
    } else if accounted > expected {
        book_excess(env, &mut books, sub(accounted, expected)?)?;
    }
    cover_shortfall(env, &mut books)?;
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

/// Missing bonds come out of the position if the issuer froze it, then out of
/// the reserve. The rest is shortfall.
fn book_loss(
    env: &Env,
    user: &Address,
    user_frozen: bool,
    books: &mut Books,
    missing: i128,
) -> Result<(), Error> {
    let from_position = if user_frozen {
        missing.min(books.position.collateral)
    } else {
        0
    };
    let rest = sub(missing, from_position)?;
    let from_reserve = rest.min(books.totals.reserve);
    let to_shortfall = sub(rest, from_reserve)?;

    books.position.collateral = sub(books.position.collateral, from_position)?;
    books.totals.collateral = sub(books.totals.collateral, from_position)?;
    books.totals.reserve = sub(books.totals.reserve, from_reserve)?;
    books.shortfall = add(books.shortfall, to_shortfall)?;
    if from_position > 0 {
        storage::mark_clawed_back(env, user);
    }
    LossBooked {
        user: user.clone(),
        missing,
        from_position,
        from_reserve,
        to_shortfall,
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
fn cover_shortfall(env: &Env, books: &mut Books) -> Result<(), Error> {
    let amount = books.shortfall.min(books.totals.reserve);
    if amount == 0 {
        return Ok(());
    }
    books.shortfall = sub(books.shortfall, amount)?;
    books.totals.reserve = sub(books.totals.reserve, amount)?;
    ShortfallCovered {
        amount,
        shortfall: books.shortfall,
    }
    .publish(env);
    Ok(())
}

/// Frozen while the issuer says so, and for good after losing collateral.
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
