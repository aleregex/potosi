//! Random sequences by several users, checked after every step.
//!
//! `Model` is a second, separate implementation of the rules in
//! `docs/vault.md`. It predicts the exact result of every
//! operation, rejections included. The invariants are then checked on what
//! the contracts report, not on the model.

use std::cell::Cell;

use proptest::{prelude::*, test_runner::TestRunner};
use soroban_sdk::Address;

use super::*;

const USERS: usize = 3;
const FRAGMENTS: usize = 20;
const START_BONDS: i128 = 10_000 * UNIT;
const BPS: i128 = 10_000;

#[derive(Clone, Debug)]
enum Size {
    /// The largest amount the rules allow, plus this.
    Limit(i128),
    /// This share of it, in basis points.
    Share(i128),
    Exact(i128),
}

#[derive(Clone, Debug)]
enum Step {
    User(usize, Op, Size),
    /// Caller, target and amount.
    RedeemFrom(usize, usize, Size),
    /// Caller and position.
    Close(usize, usize),
    /// Seconds to wait, and whether the issuer then reports a new value.
    Wait(u64, bool),
    /// Oracle price as a distance from the official value, in basis points.
    Oracles(i128),
}

fn size() -> impl Strategy<Value = Size> {
    prop_oneof![
        2 => (-1i128..=1).prop_map(Size::Limit),
        6 => (1i128..=BPS).prop_map(Size::Share),
        1 => (0i128..=5).prop_map(Size::Exact),
        1 => (1i128..=5_000 * UNIT).prop_map(Size::Exact),
    ]
}

fn step() -> impl Strategy<Value = Step> {
    let op = prop_oneof![
        3 => Just(Op::Deposit),
        3 => Just(Op::Mint),
        2 => Just(Op::Repay),
        2 => Just(Op::Withdraw),
        2 => Just(Op::Pay),
        2 => Just(Op::Sell),
        2 => Just(Op::Redeem),
    ];
    prop_oneof![
        12 => (0..USERS, op, size()).prop_map(|(user, op, size)| Step::User(user, op, size)),
        3 => (0..USERS, 0..USERS, size())
            .prop_map(|(caller, target, size)| Step::RedeemFrom(caller, target, size)),
        4 => (0..USERS, 0..USERS).prop_map(|(caller, user)| Step::Close(caller, user)),
        3 => (1u64..30 * HOUR, any::<bool>()).prop_map(|(secs, report)| Step::Wait(secs, report)),
        1 => (-60i128..=60).prop_map(Step::Oracles),
    ]
}

/// Steps that only matter in a certain order, next to single random ones.
fn fragment() -> impl Strategy<Value = std::vec::Vec<Step>> {
    let borrow = (0..USERS, 1i128..=BPS, 0i128..=300).prop_map(|(user, share, below)| {
        let near_limit = Size::Share(BPS - below);
        std::vec![
            Step::User(user, Op::Deposit, Size::Share(share)),
            Step::User(user, Op::Mint, near_limit),
        ]
    });
    let close = (0..USERS, 0..USERS, 12 * HOUR..50 * HOUR, 0u64..3).prop_map(
        |(caller, user, first, extra)| {
            std::vec![
                Step::Wait(first, false),
                Step::Close(caller, user),
                Step::Wait(DAY - 1 + extra, false),
                Step::Close(caller, user),
            ]
        },
    );
    prop_oneof![
        12 => step().prop_map(|step| std::vec![step]),
        2 => borrow,
        1 => close,
    ]
}

#[derive(Clone, Debug, Default, PartialEq)]
struct Account {
    bonds: i128,
    ptsi: i128,
    collateral: i128,
    debt: i128,
    over_limit_since: Option<u64>,
}

struct Model {
    accounts: [Account; USERS],
    supplier_ptsi: i128,
    reserve: i128,
    sold: i128,
    /// PTSI redeemed that cancelled neither debt nor sales. It comes from the
    /// fees and accrual the reserve gained, and from rounding.
    surplus: i128,
    now: u64,
    nav: i128,
    nav_time: u64,
    oracle: i128,
}

impl Model {
    fn age(&self) -> i128 {
        i128::from(self.now - self.nav_time)
    }

    fn accrued(&self) -> i128 {
        let counted = self.age().min(i128::from(7 * DAY));
        self.nav + self.nav * 1_000 * counted / (UNIT * i128::from(DAY))
    }

    fn ltv(&self) -> i128 {
        let (age, hour) = (self.age(), i128::from(HOUR));
        if age <= 12 * hour {
            9_000
        } else if age < 72 * hour {
            // Rounded down.
            (9_000 * 60 * hour - 1_000 * (age - 12 * hour)) / (60 * hour)
        } else if age <= 96 * hour {
            8_000
        } else {
            0
        }
    }

    /// Price x limit, which is what one unit of collateral allows.
    fn factor(&self) -> Result<i128, Error> {
        if self.ltv() == 0 {
            return Err(Error::StalePrice);
        }
        let accrued = self.accrued();
        if (accrued - self.oracle).abs() * BPS > accrued * 50 {
            return Err(Error::PriceDeviation);
        }
        Ok(accrued.min(self.oracle) * self.ltv())
    }

    /// Whether the collateral covers the debt, without any division.
    fn covered(&self, collateral: i128, debt: i128) -> Result<bool, Error> {
        Ok(debt * UNIT * BPS <= collateral * self.factor()?)
    }

    /// Most PTSI worth no more than this many bonds.
    fn worth(&self, bonds: i128) -> i128 {
        ((bonds + 1) * self.accrued() - 1) / UNIT
    }

    /// Bonds that leave their source for this PTSI, and bonds paid out.
    fn redemption(&self, ptsi: i128) -> (i128, i128) {
        let gross = ptsi * UNIT / self.accrued();
        // The fee is rounded up.
        (gross, gross - (gross * 10 + BPS - 1) / BPS)
    }

    fn largest_from(&self, caller: usize, target: usize) -> i128 {
        let target = &self.accounts[target];
        let owed = target.debt * UNIT / self.accrued();
        let bonds = self.reserve + owed.min(target.collateral);
        self.worth(bonds).min(self.accounts[caller].ptsi)
    }

    /// PTSI burned that cancelled no debt.
    fn cancel_sales(&mut self, amount: i128) {
        let cancelled = amount.min(self.sold);
        self.sold -= cancelled;
        self.surplus += amount - cancelled;
    }

    fn redeem_from(&mut self, caller: usize, target: usize, amount: i128) -> Result<(), Error> {
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let (gross, out) = self.redemption(amount);
        if out == 0 {
            return Err(Error::AmountTooSmall);
        }
        if amount > self.accounts[caller].ptsi {
            return Err(Error::InsufficientBalance);
        }
        if gross <= self.reserve {
            return Err(Error::ReserveSufficient);
        }
        let price = self.accrued();
        let from = &mut self.accounts[target];
        // Above 80%, that is debt / value > 4 / 5.
        if from.collateral == 0 || from.debt * UNIT * 5 <= from.collateral * price * 4 {
            return Err(Error::TargetNotEligible);
        }
        let taken = gross - self.reserve;
        if taken > from.collateral || taken * price > from.debt * UNIT {
            return Err(Error::NotEnoughBacking);
        }
        let lowered = taken * price / UNIT;
        from.collateral -= taken;
        from.debt -= lowered;
        if from.debt == 0 {
            from.over_limit_since = None;
        }
        self.reserve = gross - out;
        self.cancel_sales(amount - lowered);
        self.accounts[caller].ptsi -= amount;
        self.accounts[caller].bonds += out;
        Ok(())
    }

    fn close(&mut self, caller: usize, user: usize) -> Result<(), Error> {
        self.factor()?;
        let price = self.accrued().min(self.oracle);
        let Account {
            collateral, debt, ..
        } = self.accounts[user];
        if self.covered(collateral, debt)? {
            self.accounts[user].over_limit_since = None;
            return Ok(());
        }
        let Some(since) = self.accounts[user].over_limit_since else {
            self.accounts[user].over_limit_since = Some(self.now);
            return Ok(());
        };
        if self.now < since + DAY {
            return Err(Error::NotClosable);
        }
        if self.accounts[caller].ptsi < debt {
            return Err(Error::InsufficientBalance);
        }
        let seized = (debt * UNIT * 102 / (price * 100)).min(collateral);
        self.accounts[caller].ptsi -= debt;
        self.accounts[caller].bonds += seized;
        self.accounts[user].collateral -= seized;
        self.accounts[user].debt = 0;
        self.accounts[user].over_limit_since = None;
        Ok(())
    }

    /// Largest amount the rules allow for this operation right now.
    fn largest(&self, user: usize, op: Op) -> i128 {
        let account = &self.accounts[user];
        let factor = self.factor().unwrap_or(0);
        match op {
            Op::Deposit => account.bonds,
            Op::Repay => account.debt.min(account.ptsi),
            Op::Mint | Op::Pay => {
                (account.collateral * factor / (UNIT * BPS) - account.debt).max(0)
            }
            Op::Sell => account.bonds,
            Op::Redeem => self.worth(self.reserve).min(account.ptsi),
            Op::Withdraw if account.debt == 0 => account.collateral,
            Op::Withdraw if factor == 0 => 0,
            Op::Withdraw => {
                // Rounded up: the least collateral that still covers the debt.
                let needed = (account.debt * UNIT * BPS + factor - 1) / factor;
                (account.collateral - needed).max(0)
            }
        }
    }

    fn apply(&mut self, user: usize, op: Op, amount: i128) -> Result<(), Error> {
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let mut next = self.accounts[user].clone();
        match op {
            Op::Deposit => {
                if amount > next.bonds {
                    return Err(Error::InsufficientBalance);
                }
                next.bonds -= amount;
                next.collateral += amount;
            }
            Op::Mint | Op::Pay => {
                next.debt += amount;
                if !self.covered(next.collateral, next.debt)? {
                    return Err(Error::AboveLimit);
                }
                match op {
                    Op::Mint => next.ptsi += amount,
                    _ => self.supplier_ptsi += amount,
                }
            }
            Op::Repay => {
                if amount > next.debt {
                    return Err(Error::RepayExceedsDebt);
                }
                if amount > next.ptsi {
                    return Err(Error::InsufficientBalance);
                }
                next.ptsi -= amount;
                next.debt -= amount;
            }
            Op::Withdraw => {
                if amount > next.collateral {
                    return Err(Error::InsufficientCollateral);
                }
                next.collateral -= amount;
                if next.debt > 0 && !self.covered(next.collateral, next.debt)? {
                    return Err(Error::AboveLimit);
                }
                next.bonds += amount;
            }
            Op::Sell => {
                self.factor()?;
                let paid = amount * self.accrued() * 998 / (UNIT * 1_000);
                if paid == 0 {
                    return Err(Error::AmountTooSmall);
                }
                if amount > next.bonds {
                    return Err(Error::InsufficientBalance);
                }
                next.bonds -= amount;
                next.ptsi += paid;
                self.reserve += amount;
                self.sold += paid;
            }
            Op::Redeem => {
                let (gross, out) = self.redemption(amount);
                if out == 0 {
                    return Err(Error::AmountTooSmall);
                }
                if amount > next.ptsi {
                    return Err(Error::InsufficientBalance);
                }
                if gross > self.reserve {
                    return Err(Error::NotEnoughBacking);
                }
                next.ptsi -= amount;
                next.bonds += out;
                self.reserve -= out;
                self.cancel_sales(amount);
            }
        }
        // `mint`, `pay` and `withdraw` have just proved it is within the limit.
        let proved = matches!(op, Op::Mint | Op::Pay | Op::Withdraw);
        if proved || next.debt == 0 {
            next.over_limit_since = None;
        }
        self.accounts[user] = next;
        Ok(())
    }
}

fn read(s: &Setup, user: &Address) -> Account {
    let position = s.vault.position(user);
    Account {
        bonds: s.bond.balance(user),
        ptsi: s.ptsi.balance(user),
        collateral: position.collateral,
        debt: position.debt,
        over_limit_since: s.vault.over_limit_since(user),
    }
}

/// How often the rarer operations really succeeded, so that a change in the
/// generators cannot quietly stop testing them.
#[derive(Default)]
struct Reached {
    sold: Cell<u32>,
    redeemed: Cell<u32>,
    redeemed_from: Cell<u32>,
    clock_started: Cell<u32>,
    closed: Cell<u32>,
}

fn count(counter: &Cell<u32>) {
    counter.set(counter.get() + 1);
}

fn resolve(size: &Size, largest: i128) -> i128 {
    match size {
        Size::Limit(extra) => largest + extra,
        Size::Share(bps) => largest * bps / BPS,
        Size::Exact(amount) => *amount,
    }
}

fn run_sequence(steps: &[Step], reached: &Reached) {
    let s = Setup::new();
    let users: [Address; USERS] = std::array::from_fn(|_| s.user(START_BONDS));
    s.set_oracles(NAV);
    let mut model = Model {
        accounts: std::array::from_fn(|_| Account {
            bonds: START_BONDS,
            ..Account::default()
        }),
        supplier_ptsi: 0,
        reserve: 0,
        sold: 0,
        surplus: 0,
        now: START,
        nav: NAV,
        nav_time: START,
        oracle: NAV,
    };
    let mut before: [Account; USERS] = std::array::from_fn(|i| read(&s, &users[i]));

    for step in steps {
        // Who this step was allowed to change.
        let mut involved = std::vec![];
        let accrued = s.price.nav_accrued();
        match step {
            Step::User(user, op, size) => {
                let amount = resolve(size, model.largest(*user, *op));
                let expected = model.apply(*user, *op, amount).map_err(Into::into);
                let outcome = s.run(*op, &users[*user], amount);
                assert_eq!(outcome, expected, "{step:?} {amount}");
                // 3. Nothing that adds risk leaves a position above the limit.
                // Written without a division, so any rounding in the user's
                // favor (6) would show up here.
                let after = read(&s, &users[*user]);
                let adds_risk = matches!(op, Op::Mint | Op::Pay | Op::Withdraw);
                if outcome.is_ok() && adds_risk && after.debt > 0 {
                    let factor = s.price.mint_price() * i128::from(s.price.max_ltv_bps());
                    assert!(after.debt * UNIT * BPS <= after.collateral * factor);
                }
                if outcome.is_ok() {
                    involved.push(*user);
                    // 6. Nobody receives more than they paid in.
                    let old = &before[*user];
                    match op {
                        Op::Sell => {
                            assert!((after.ptsi - old.ptsi) * UNIT <= amount * accrued);
                            count(&reached.sold);
                        }
                        Op::Redeem => {
                            assert!((after.bonds - old.bonds) * accrued <= amount * UNIT);
                            count(&reached.redeemed);
                        }
                        _ => {}
                    }
                }
            }
            Step::RedeemFrom(caller, target, size) => {
                let amount = resolve(size, model.largest_from(*caller, *target));
                let expected = model.redeem_from(*caller, *target, amount);
                let outcome = s.redeem_from(&users[*caller], amount, &users[*target]);
                assert_eq!(outcome, expected.map_err(Into::into), "{step:?} {amount}");
                if outcome.is_ok() {
                    involved.extend([*caller, *target]);
                    count(&reached.redeemed_from);
                    // 6. For the caller, and for the target's debt.
                    let after = read(&s, &users[*caller]);
                    let received = after.bonds - before[*caller].bonds;
                    assert!(received * accrued <= amount * UNIT);
                    let after = read(&s, &users[*target]);
                    let taken = before[*target].collateral - after.collateral;
                    let lowered = before[*target].debt - after.debt;
                    assert!(taken > 0 && lowered * UNIT <= taken * accrued);
                }
            }
            Step::Close(caller, user) => {
                let expected = model.close(*caller, *user);
                let outcome = s.close(&users[*caller], &users[*user]);
                assert_eq!(outcome, expected.map_err(Into::into), "{step:?}");
                if outcome.is_ok() {
                    involved.push(*user);
                    let (old, new) = (&before[*user], read(&s, &users[*user]));
                    if new.debt < old.debt {
                        involved.push(*caller);
                        count(&reached.closed);
                        // 6. The bonus, and nothing above it.
                        let seized = old.collateral - new.collateral;
                        let price = s.price.mint_price();
                        assert!(seized * price * 100 <= old.debt * UNIT * 102);
                    } else if new.over_limit_since > old.over_limit_since {
                        count(&reached.clock_started);
                    }
                }
            }
            Step::Wait(secs, report) => {
                model.now += secs;
                s.at(model.now - START);
                if *report {
                    // The simulated real yield: 0.0001150 a day.
                    let growth = model.nav * 1_150 * model.age() / (UNIT * i128::from(DAY));
                    model.nav += growth.min(model.nav / 100);
                    model.nav_time = model.now;
                    s.price.report_nav(&model.nav, &model.nav_time);
                }
            }
            Step::Oracles(bps) => {
                model.oracle = model.nav + model.nav * bps / BPS;
                s.set_oracles(model.oracle);
            }
        }

        let after: [Account; USERS] = std::array::from_fn(|i| read(&s, &users[i]));
        for i in 0..USERS {
            assert_eq!(after[i], model.accounts[i], "user {i} after {step:?}");
            // 4. Only the people involved change, by what the model says.
            if !involved.contains(&i) {
                assert_eq!(after[i], before[i], "user {i} moved on {step:?}");
            }
        }
        before = after.clone();
        check_books(&s, &after, &model);
    }
}

fn check_books(s: &Setup, accounts: &[Account; USERS], model: &Model) {
    let sum = |field: fn(&Account) -> i128| accounts.iter().map(field).sum::<i128>();
    let (collateral, debt) = (sum(|a| a.collateral), sum(|a| a.debt));
    let totals = s.vault.totals();
    let supply = s.ptsi.total_supply();
    let vault_bonds = s.bond.balance(&s.vault.address);
    let supplier_ptsi = s.ptsi.balance(&s.supplier);

    // 1. PTSI in circulation plus surplus is all debt plus sales, by what the
    // contracts say, and somebody holds it.
    assert!(totals.sold >= 0 && totals.surplus >= 0);
    assert_eq!(supply + totals.surplus, totals.debt + totals.sold);
    assert_eq!(totals.surplus, model.surplus);
    assert_eq!((totals.sold, totals.reserve), (model.sold, model.reserve));
    assert_eq!(supply, sum(|a| a.ptsi) + supplier_ptsi);
    assert_eq!(supplier_ptsi, model.supplier_ptsi);
    // 2. The vault holds the collateral of everyone plus the reserve.
    assert_eq!(vault_bonds, collateral + totals.reserve);
    let health = s.vault.health();
    assert_eq!(health.bonds_held, vault_bonds);
    assert_eq!(health.bonds_expected, vault_bonds);
    assert_eq!((totals.collateral, totals.debt), (collateral, debt));
    // No bond is created or lost.
    assert_eq!(vault_bonds + sum(|a| a.bonds), USERS as i128 * START_BONDS);
    // 5. The bonds held are worth at least the PTSI in circulation.
    assert!(vault_bonds * s.price.nav_accrued() >= supply * UNIT);
}

fn run(cases: u32) {
    let config = ProptestConfig {
        cases,
        ..ProptestConfig::with_source_file(file!())
    };
    let reached = Reached::default();
    TestRunner::new(config)
        .run(
            &proptest::collection::vec(fragment(), FRAGMENTS),
            |fragments| {
                run_sequence(&fragments.concat(), &reached);
                Ok(())
            },
        )
        .unwrap();
    for (name, counter) in [
        ("sold", &reached.sold),
        ("redeemed", &reached.redeemed),
        ("redeemed from a position", &reached.redeemed_from),
        ("started a clock", &reached.clock_started),
        ("closed", &reached.closed),
    ] {
        std::println!("{name}: {} times", counter.get());
        assert!(counter.get() > 0, "no sequence ever {name}");
    }
}

#[test]
fn invariants_hold_in_random_sequences() {
    run(500);
}

#[test]
#[ignore = "long run"]
fn invariants_hold_in_ten_thousand_random_sequences() {
    run(10_000);
}
