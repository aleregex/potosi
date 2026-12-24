//! Random sequences by several users, checked after every step.
//!
//! `Model` is a second, separate implementation of the rules in
//! `lib/potosi/mock/world.ts`. It predicts the exact result of every
//! operation, rejections included. The invariants are then checked on what
//! the contracts report, not on the model.

use proptest::{prelude::*, test_runner::TestRunner};
use soroban_sdk::Address;

use super::*;

const USERS: usize = 3;
const STEPS: usize = 24;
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
    ];
    prop_oneof![
        12 => (0..USERS, op, size()).prop_map(|(user, op, size)| Step::User(user, op, size)),
        2 => (1u64..30 * HOUR, any::<bool>()).prop_map(|(secs, report)| Step::Wait(secs, report)),
        1 => (-60i128..=60).prop_map(Step::Oracles),
    ]
}

#[derive(Clone, Debug, Default, PartialEq)]
struct Account {
    bonds: i128,
    ptsi: i128,
    collateral: i128,
    debt: i128,
}

struct Model {
    accounts: [Account; USERS],
    supplier_ptsi: i128,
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
    }
}

fn run_sequence(steps: &[Step]) {
    let s = Setup::new();
    let users: [Address; USERS] = std::array::from_fn(|_| s.user(START_BONDS));
    s.set_oracles(NAV);
    let mut model = Model {
        accounts: std::array::from_fn(|_| Account {
            bonds: START_BONDS,
            ..Account::default()
        }),
        supplier_ptsi: 0,
        now: START,
        nav: NAV,
        nav_time: START,
        oracle: NAV,
    };
    let mut before: [Account; USERS] = std::array::from_fn(|i| read(&s, &users[i]));

    for step in steps {
        let mut actor = None;
        match step {
            Step::User(user, op, size) => {
                let largest = model.largest(*user, *op);
                let amount = match size {
                    Size::Limit(extra) => largest + extra,
                    Size::Share(bps) => largest * bps / BPS,
                    Size::Exact(amount) => *amount,
                };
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
                actor = outcome.is_ok().then_some(*user);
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
            // 4. Only the person who acted changes. No PTSI goes between users.
            if actor != Some(i) {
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

    // 1. PTSI in circulation is the sum of all debts, and somebody holds it.
    assert_eq!(supply, debt);
    assert_eq!(supply, sum(|a| a.ptsi) + supplier_ptsi);
    assert_eq!(supplier_ptsi, model.supplier_ptsi);
    // 2. The vault holds the collateral of everyone plus the reserve.
    assert_eq!(vault_bonds, collateral + totals.reserve);
    assert_eq!((totals.collateral, totals.debt), (collateral, debt));
    // No bond is created or lost.
    assert_eq!(vault_bonds + sum(|a| a.bonds), USERS as i128 * START_BONDS);
    // 5. The collateral is worth at least the PTSI in circulation.
    assert!(collateral * s.price.nav_accrued() >= supply * UNIT);
}

fn run(cases: u32) {
    let config = ProptestConfig {
        cases,
        ..ProptestConfig::with_source_file(file!())
    };
    TestRunner::new(config)
        .run(&proptest::collection::vec(step(), STEPS), |steps| {
            run_sequence(&steps);
            Ok(())
        })
        .unwrap();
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
