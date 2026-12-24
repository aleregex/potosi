//! `sync_freeze`: who pays for a clawback, the shortfall, and the state of a
//! position. Every sync here goes through `Scene::sync`, which also checks
//! the books and that nobody else's position moved.

use soroban_sdk::{
    testutils::{storage::Persistent as _, Events as _},
    xdr::ContractEvent,
    Address, Event,
};

use super::*;
use crate::{
    ExcessBooked, LossBooked, PositionFrozen, PositionUnfrozen, ShortfallCovered, VaultFrozen,
    VaultUnfrozen,
};

/// Alice, Bob and Carol with 1,000 bonds each; Alice and Carol owe 500 PTSI.
struct Scene {
    s: Setup,
    alice: Address,
    bob: Address,
    carol: Address,
}

impl Scene {
    fn new(reserve: i128) -> Self {
        let s = Setup::new();
        let alice = s.position(1_000 * UNIT, 500 * UNIT);
        let bob = s.position(1_000 * UNIT, 0);
        let carol = s.position(1_000 * UNIT, 500 * UNIT);
        if reserve > 0 {
            s.fund_reserve(reserve);
        }
        Self {
            s,
            alice,
            bob,
            carol,
        }
    }

    fn claw_back(&self, amount: i128) {
        self.s.bond.clawback(&self.s.vault.address, &amount);
    }

    /// The issuer hands bonds to the vault outside of any vault function.
    fn give_back(&self, amount: i128) {
        self.s.bond.mint(&self.s.vault.address, &amount);
    }

    fn events(&self) -> std::vec::Vec<ContractEvent> {
        let all = self.s.env.events().all();
        all.filter_by_contract(&self.s.vault.address)
            .events()
            .to_vec()
    }

    fn xdr(&self, event: impl Event) -> ContractEvent {
        event.to_xdr(&self.s.env, &self.s.vault.address)
    }

    /// Syncs without a single signature and returns the events.
    #[track_caller]
    fn sync(&self, user: &Address) -> std::vec::Vec<ContractEvent> {
        let everyone = [&self.alice, &self.bob, &self.carol];
        let before = everyone.map(|user| self.s.state(user));
        let supply = self.s.ptsi.total_supply();
        self.s.env.set_auths(&[]);
        self.s.vault.sync_freeze(user);
        let events = self.events();
        self.s.env.mock_all_auths();

        for (other, old) in everyone.iter().zip(before) {
            let new = self.s.state(other);
            let wallets = |state: &State| (state.user_bonds, state.user_ptsi);
            assert_eq!(wallets(&new), wallets(&old));
            if *other != user {
                assert_eq!(new.position, old.position, "somebody else moved");
            }
            assert_eq!(new.position.debt, old.position.debt);
        }
        assert_eq!(self.s.ptsi.total_supply(), supply);
        let (health, totals) = (self.s.vault.health(), self.s.vault.totals());
        assert_eq!(health.bonds_expected, totals.collateral + totals.reserve);
        assert_eq!(health.bonds_expected, health.bonds_held + health.shortfall);
        assert!(health.shortfall == 0 || totals.reserve == 0);
        events
    }

    /// Collateral of the user, reserve and shortfall, in whole bonds.
    #[track_caller]
    fn assert_split(&self, user: &Address, collateral: i128, reserve: i128, shortfall: i128) {
        let found = (
            self.s.vault.position(user).collateral,
            self.s.vault.totals().reserve,
            self.s.vault.health().shortfall,
        );
        let expected = (collateral * UNIT, reserve * UNIT, shortfall * UNIT);
        assert_eq!(found, expected);
    }

    fn state_of(&self, user: &Address) -> PositionState {
        self.s.vault.position(user).state
    }

    fn loss(&self, user: &Address, parts: (i128, i128, i128)) -> ContractEvent {
        let (from_position, from_reserve, to_shortfall) = parts;
        self.xdr(LossBooked {
            user: user.clone(),
            missing: (from_position + from_reserve + to_shortfall) * UNIT,
            from_position: from_position * UNIT,
            from_reserve: from_reserve * UNIT,
            to_shortfall: to_shortfall * UNIT,
        })
    }
}

// ---------- Clawback with a frozen user ----------

#[test]
fn a_partial_clawback_comes_out_of_the_frozen_position() {
    let t = Scene::new(100 * UNIT);
    t.s.bond.freeze(&t.alice);
    t.claw_back(400 * UNIT);
    let events = t.sync(&t.alice);
    t.assert_split(&t.alice, 600, 100, 0);
    let frozen = PositionFrozen {
        user: t.alice.clone(),
    };
    assert_eq!(events, [t.loss(&t.alice, (400, 0, 0)), t.xdr(frozen)]);
    assert_eq!(t.state_of(&t.alice), PositionState::Frozen);
    assert_eq!(t.state_of(&t.bob), PositionState::Active);
}

#[test]
fn a_clawback_of_exactly_all_the_collateral_leaves_the_reserve_alone() {
    let t = Scene::new(100 * UNIT);
    t.s.bond.freeze(&t.alice);
    t.claw_back(1_000 * UNIT);
    t.sync(&t.alice);
    t.assert_split(&t.alice, 0, 100, 0);
    // The debt stays, and can still be repaid.
    t.s.accept(Op::Repay, &t.alice, 500 * UNIT);
}

#[test]
fn one_unit_above_the_collateral_comes_out_of_the_reserve() {
    let t = Scene::new(100 * UNIT);
    t.s.bond.freeze(&t.alice);
    t.claw_back(1_000 * UNIT + 1);
    t.sync(&t.alice);
    assert_eq!(t.s.vault.position(&t.alice).collateral, 0);
    assert_eq!(t.s.vault.totals().reserve, 100 * UNIT - 1);
    assert_eq!(t.s.vault.health().shortfall, 0);
}

#[test]
fn a_clawback_above_the_collateral_uses_the_reserve_and_then_shortfall() {
    let t = Scene::new(100 * UNIT);
    t.s.bond.freeze(&t.alice);
    t.claw_back(1_250 * UNIT);
    let events = t.sync(&t.alice);
    t.assert_split(&t.alice, 0, 0, 150);
    assert_eq!(events[0], t.loss(&t.alice, (1_000, 100, 150)));
}

#[test]
fn everything_the_vault_holds_can_be_clawed_back() {
    let t = Scene::new(100 * UNIT);
    t.s.bond.freeze(&t.alice);
    t.claw_back(3_100 * UNIT);
    t.sync(&t.alice);
    t.assert_split(&t.alice, 0, 0, 2_000);
    assert_eq!(t.s.vault.health().bonds_held, 0);
}

#[test]
fn a_second_clawback_takes_more_from_the_same_position() {
    let t = Scene::new(0);
    t.s.bond.freeze(&t.alice);
    t.claw_back(400 * UNIT);
    t.sync(&t.alice);
    t.claw_back(100 * UNIT);
    let events = t.sync(&t.alice);
    t.assert_split(&t.alice, 500, 0, 0);
    // It was already frozen, so there is no second transition.
    assert_eq!(events, [t.loss(&t.alice, (100, 0, 0))]);
}

#[test]
fn a_frozen_user_without_a_position_pays_nothing() {
    let t = Scene::new(100 * UNIT);
    let nobody = t.s.user(0);
    t.s.bond.freeze(&nobody);
    t.claw_back(30 * UNIT);
    t.sync(&nobody);
    t.assert_split(&nobody, 0, 70, 0);
    assert_eq!(t.state_of(&nobody), PositionState::Frozen);
    // Nothing was lost, so the freeze can be lifted.
    t.s.bond.unfreeze(&nobody);
    t.sync(&nobody);
    assert_eq!(t.state_of(&nobody), PositionState::Active);
    t.s.bond.mint(&nobody, &UNIT);
    t.s.accept(Op::Deposit, &nobody, UNIT);
}

// ---------- Clawback nobody can be blamed for ----------

#[test]
fn without_a_frozen_user_the_reserve_pays() {
    let t = Scene::new(100 * UNIT);
    t.claw_back(40 * UNIT);
    let events = t.sync(&t.alice);
    t.assert_split(&t.alice, 1_000, 60, 0);
    assert_eq!(events, [t.loss(&t.alice, (0, 40, 0))]);
    assert_eq!(t.state_of(&t.alice), PositionState::Active);
}

/// The numbers of the same test in `lib/potosi`.
#[test]
fn without_a_frozen_user_the_rest_is_shortfall() {
    let t = Scene::new(100 * UNIT);
    t.claw_back(150 * UNIT);
    let events = t.sync(&t.alice);
    t.assert_split(&t.alice, 1_000, 0, 50);
    assert_eq!(events, [t.loss(&t.alice, (0, 100, 50))]);
    t.sync(&t.alice);
    t.assert_split(&t.alice, 1_000, 0, 50);
}

#[test]
fn with_an_empty_reserve_all_of_it_is_shortfall() {
    let t = Scene::new(0);
    t.claw_back(150 * UNIT);
    t.sync(&t.bob);
    t.assert_split(&t.bob, 1_000, 0, 150);
}

/// The limit of the design, written down: see `docs/freeze.md`. The vault
/// cannot tell whose bonds they were, so the first sync decides.
#[test]
fn syncing_somebody_else_first_moves_the_loss_to_the_reserve() {
    let t = Scene::new(100 * UNIT);
    t.s.bond.freeze(&t.alice);
    t.claw_back(150 * UNIT);
    t.sync(&t.bob);
    t.assert_split(&t.bob, 1_000, 0, 50);
    // Too late: the loss is booked, and a shortfall is never moved to a user.
    t.sync(&t.alice);
    t.assert_split(&t.alice, 1_000, 0, 50);
    assert_eq!(t.state_of(&t.alice), PositionState::Frozen);
}

#[test]
fn a_user_frozen_after_the_loss_was_booked_does_not_pay_for_it() {
    let t = Scene::new(0);
    t.claw_back(150 * UNIT);
    t.sync(&t.carol);
    t.s.bond.freeze(&t.alice);
    t.sync(&t.alice);
    t.assert_split(&t.alice, 1_000, 0, 150);
    t.s.bond.unfreeze(&t.alice);
    t.sync(&t.alice);
    assert_eq!(t.state_of(&t.alice), PositionState::Active);
}

// ---------- Two frozen users ----------

#[test]
fn two_frozen_positions_pay_for_their_own_clawbacks() {
    let t = Scene::new(100 * UNIT);
    t.s.bond.freeze(&t.alice);
    t.claw_back(400 * UNIT);
    t.sync(&t.alice);
    t.s.bond.freeze(&t.carol);
    t.claw_back(250 * UNIT);
    t.sync(&t.carol);
    t.assert_split(&t.alice, 600, 100, 0);
    t.assert_split(&t.carol, 750, 100, 0);
    assert_eq!(t.state_of(&t.bob), PositionState::Active);
}

/// Booked together, the first frozen user synced pays up to its collateral.
#[test]
fn two_clawbacks_booked_at_once_fall_on_the_first_one_synced() {
    let t = Scene::new(0);
    t.s.bond.freeze(&t.alice);
    t.s.bond.freeze(&t.carol);
    t.claw_back(400 * UNIT);
    t.claw_back(250 * UNIT);
    t.sync(&t.carol);
    t.sync(&t.alice);
    t.assert_split(&t.carol, 350, 0, 0);
    t.assert_split(&t.alice, 1_000, 0, 0);
}

// ---------- Twice, or without a reason ----------

#[test]
fn a_loss_is_counted_once() {
    let t = Scene::new(100 * UNIT);
    t.s.bond.freeze(&t.alice);
    t.claw_back(1_250 * UNIT);
    t.sync(&t.alice);
    for user in [&t.alice, &t.bob, &t.alice] {
        let before = (t.s.state(user), t.s.vault.health());
        assert_eq!(t.sync(user), [], "no event");
        assert_eq!((t.s.state(user), t.s.vault.health()), before);
    }
}

#[test]
fn nothing_happened_so_nothing_changes() {
    let t = Scene::new(100 * UNIT);
    for user in [&t.alice, &t.bob, &t.s.vault.address, &t.s.user(0)] {
        let before = (t.s.state(user), t.s.vault.health());
        assert_eq!(t.sync(user), [], "no event");
        assert_eq!((t.s.state(user), t.s.vault.health()), before);
    }
}

/// A sync that finds nothing does not even create an entry for the user.
#[test]
fn syncing_a_stranger_stores_nothing() {
    let t = Scene::new(0);
    let nobody = t.s.user(0);
    t.sync(&nobody);
    t.s.env.as_contract(&t.s.vault.address, || {
        let key = crate::storage::DataKey::Position(nobody.clone());
        assert!(!t.s.env.storage().persistent().has(&key));
    });
}

// ---------- State of the position ----------

#[test]
fn a_freeze_without_a_loss_is_lifted_with_the_issuers() {
    let t = Scene::new(0);
    let before = t.s.state(&t.alice);
    t.s.bond.freeze(&t.alice);
    let user = t.alice.clone();
    assert_eq!(t.sync(&t.alice), [t.xdr(PositionFrozen { user })]);
    t.s.bond.unfreeze(&t.alice);
    // Still halted until somebody syncs.
    assert_eq!(t.state_of(&t.alice), PositionState::Frozen);
    let user = t.alice.clone();
    assert_eq!(t.sync(&t.alice), [t.xdr(PositionUnfrozen { user })]);
    assert_eq!(t.s.state(&t.alice), before);
    t.s.accept(Op::Mint, &t.alice, 1);
}

#[test]
fn a_position_that_lost_collateral_stays_frozen_for_good() {
    let t = Scene::new(0);
    t.s.bond.freeze(&t.alice);
    t.claw_back(1);
    t.sync(&t.alice);
    t.s.bond.unfreeze(&t.alice);
    assert_eq!(t.sync(&t.alice), []);
    assert_eq!(t.state_of(&t.alice), PositionState::Frozen);
    t.s.reject(Op::Withdraw, &t.alice, 1, Error::PositionFrozen);
    // Not even returning the bonds reopens it: they go to the reserve.
    t.give_back(1);
    t.sync(&t.alice);
    assert_eq!(t.s.vault.totals().reserve, 1);
    assert_eq!(t.state_of(&t.alice), PositionState::Frozen);
    t.s.accept(Op::Repay, &t.alice, 500 * UNIT);
    assert_eq!(t.state_of(&t.alice), PositionState::Frozen);
}

/// The mark that keeps it frozen lives as long as the position.
#[test]
fn the_mark_of_a_clawback_does_not_expire_early() {
    let t = Scene::new(0);
    t.s.bond.freeze(&t.alice);
    t.claw_back(1);
    t.sync(&t.alice);
    t.s.env.as_contract(&t.s.vault.address, || {
        let key = crate::storage::DataKey::ClawedBack(t.alice.clone());
        let store = t.s.env.storage();
        assert_eq!(store.persistent().get_ttl(&key), store.max_ttl());
    });
}

#[test]
fn freezing_the_wallet_only_is_not_a_loss() {
    let t = Scene::new(0);
    t.s.bond.freeze(&t.alice);
    t.s.bond.clawback(&t.alice, &(300 * UNIT));
    t.sync(&t.alice);
    t.assert_split(&t.alice, 1_000, 0, 0);
    t.s.bond.unfreeze(&t.alice);
    t.sync(&t.alice);
    assert_eq!(t.state_of(&t.alice), PositionState::Active);
}

// ---------- The vault's own freeze ----------

#[test]
fn a_freeze_of_the_vault_is_announced_once_each_way() {
    let t = Scene::new(0);
    let vault = t.s.vault.address.clone();
    t.s.bond.freeze(&vault);
    assert_eq!(t.sync(&t.bob), [t.xdr(VaultFrozen {})]);
    assert_eq!(t.sync(&t.alice), []);
    t.s.bond.unfreeze(&vault);
    assert_eq!(t.sync(&t.alice), [t.xdr(VaultUnfrozen {})]);
    assert_eq!(t.sync(&t.bob), []);
    t.s.bond.freeze(&vault);
    assert_eq!(t.sync(&t.bob), [t.xdr(VaultFrozen {})]);
}

#[test]
fn a_clawback_from_a_frozen_vault_is_booked_too() {
    let t = Scene::new(0);
    t.s.bond.freeze(&t.s.vault.address);
    t.s.bond.freeze(&t.alice);
    t.claw_back(400 * UNIT);
    let events = t.sync(&t.alice);
    let user = t.alice.clone();
    assert_eq!(
        events,
        [
            t.xdr(VaultFrozen {}),
            t.loss(&t.alice, (400, 0, 0)),
            t.xdr(PositionFrozen { user }),
        ]
    );
    t.assert_split(&t.alice, 600, 0, 0);
    assert!(t.s.vault.health().frozen);
}

// ---------- Bonds that come back ----------

#[test]
fn returned_bonds_lower_the_shortfall_first() {
    let t = Scene::new(0);
    t.claw_back(150 * UNIT);
    t.sync(&t.bob);
    t.give_back(40 * UNIT);
    let returned = ExcessBooked {
        excess: 40 * UNIT,
        to_shortfall: 40 * UNIT,
        to_reserve: 0,
    };
    assert_eq!(t.sync(&t.bob), [t.xdr(returned)]);
    t.assert_split(&t.bob, 1_000, 0, 110);

    t.give_back(110 * UNIT + 7);
    let returned = ExcessBooked {
        excess: 110 * UNIT + 7,
        to_shortfall: 110 * UNIT,
        to_reserve: 7,
    };
    assert_eq!(t.sync(&t.bob), [t.xdr(returned)]);
    assert_eq!(t.s.vault.health().shortfall, 0);
    assert_eq!(t.s.vault.totals().reserve, 7);
}

#[test]
fn extra_bonds_without_a_shortfall_go_to_the_reserve() {
    let t = Scene::new(0);
    t.give_back(25 * UNIT);
    t.sync(&t.alice);
    t.assert_split(&t.alice, 1_000, 25, 0);
    // They are real reserve: PTSI can be redeemed for them.
    t.s.accept(Op::Redeem, &t.carol, 20 * UNIT);
}

#[test]
fn a_loss_and_a_return_before_the_sync_only_count_as_the_difference() {
    let t = Scene::new(100 * UNIT);
    t.claw_back(150 * UNIT);
    t.give_back(120 * UNIT);
    assert_eq!(t.sync(&t.bob), [t.loss(&t.bob, (0, 30, 0))]);
    t.assert_split(&t.bob, 1_000, 70, 0);
}

#[test]
fn what_the_reserve_gains_later_covers_the_shortfall() {
    let t = Scene::new(0);
    t.claw_back(150 * UNIT);
    t.sync(&t.bob);
    t.s.fund_reserve(60 * UNIT);
    let covered = |amount: i128, shortfall: i128| {
        t.xdr(ShortfallCovered {
            amount: amount * UNIT,
            shortfall: shortfall * UNIT,
        })
    };
    assert_eq!(t.sync(&t.bob), [covered(60, 90)]);
    t.assert_split(&t.bob, 1_000, 0, 90);
    t.s.fund_reserve(100 * UNIT);
    assert_eq!(t.sync(&t.bob), [covered(90, 0)]);
    t.assert_split(&t.bob, 1_000, 10, 0);
}

/// The fee of a redemption is the reserve's gain in this one.
#[test]
fn redemption_fees_cover_the_shortfall() {
    let t = Scene::new(0);
    let target = t.s.position(1_000 * UNIT, LIMIT_1000);
    t.claw_back(UNIT);
    t.sync(&t.bob);
    assert_eq!(t.s.redeem_from(&t.carol, 100 * UNIT, &target), Ok(()));
    let fee = t.s.vault.totals().reserve;
    assert_eq!(fee, 921_659);
    t.sync(&t.bob);
    assert_eq!(t.s.vault.totals().reserve, 0);
    assert_eq!(t.s.vault.health().shortfall, UNIT - fee);
}

#[test]
fn a_new_loss_adds_to_an_old_shortfall() {
    let t = Scene::new(0);
    t.claw_back(150 * UNIT);
    t.sync(&t.bob);
    t.s.bond.freeze(&t.alice);
    t.claw_back(1_020 * UNIT);
    t.sync(&t.alice);
    t.assert_split(&t.alice, 0, 0, 170);
}

/// The whole reserve covers an old loss and a new one in the same call.
#[test]
fn a_new_loss_and_an_old_shortfall_share_the_reserve() {
    let t = Scene::new(0);
    t.claw_back(50 * UNIT);
    t.sync(&t.bob);
    t.s.fund_reserve(100 * UNIT);
    t.claw_back(30 * UNIT);
    let covered = ShortfallCovered {
        amount: 50 * UNIT,
        shortfall: 0,
    };
    let events = t.sync(&t.bob);
    assert_eq!(events, [t.loss(&t.bob, (0, 30, 0)), t.xdr(covered)]);
    t.assert_split(&t.bob, 1_000, 20, 0);
}

// ---------- Before anybody syncs ----------

#[test]
fn health_shows_a_clawback_before_it_is_booked() {
    let t = Scene::new(0);
    t.claw_back(400 * UNIT);
    let health = t.s.vault.health();
    assert_eq!(health.bonds_expected, 3_000 * UNIT);
    assert_eq!(health.bonds_held, 2_600 * UNIT);
    assert_eq!(health.shortfall, 0);
}

/// A shortfall is a queue: whoever withdraws last does not get everything,
/// and the bond's own refusal leaves the books untouched.
#[test]
fn a_shortfall_falls_on_the_last_to_withdraw() {
    let t = Scene::new(0);
    t.s.accept(Op::Repay, &t.alice, 500 * UNIT);
    t.s.accept(Op::Repay, &t.carol, 500 * UNIT);
    t.claw_back(150 * UNIT);
    t.sync(&t.bob);
    t.s.accept(Op::Withdraw, &t.alice, 1_000 * UNIT);
    t.s.accept(Op::Withdraw, &t.carol, 1_000 * UNIT);
    let before = t.s.state(&t.bob);
    let refused = t.s.run(Op::Withdraw, &t.bob, 1_000 * UNIT);
    let bond_balance = soroban_sdk::Error::from_contract_error(100);
    assert_eq!(refused, Err(bond_balance));
    assert_eq!(t.s.state(&t.bob), before);
    t.s.accept(Op::Withdraw, &t.bob, 850 * UNIT);
    t.sync(&t.bob);
    t.assert_split(&t.bob, 150, 0, 150);
}
