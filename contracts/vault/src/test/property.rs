//! Random sequences by several users, checked after every step.
//!
//! `Model` is a second, separate implementation of the rules in
//! `docs/vault.md`. It predicts the exact result of every
//! operation, rejections included. The invariants are then checked on what
//! the contracts report, not on the model.
//!
//! The issuer takes part too: it freezes users and the vault, claws bonds back
//! from the vault and returns some. So the invariants about bonds are stated
//! together with what is missing, booked or not.

use std::cell::Cell;

use proptest::{prelude::*, test_runner::TestRunner};
use soroban_sdk::{Address, IntoVal};

use super::*;

const USERS: usize = 3;
const FRAGMENTS: usize = 20;
const START_BONDS: i128 = 10_000 * UNIT;
const BPS: i128 = 10_000;
/// What the bond answers when the vault does not hold enough.
const BOND_BALANCE: u32 = 100;
/// What the price contract answers to a second report within an hour.
const REPORT_TOO_SOON: u32 = 19;

/// An error of the vault, or of a contract behind it.
type Refusal = soroban_sdk::Error;

fn refuse(error: Error) -> Result<(), Refusal> {
    Err(error.into())
}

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
    /// The same without the oracles, or from the reserve without a target.
    Exit(usize, Option<usize>, Size),
    Settle(usize, Size),
    /// Caller and position.
    Close(usize, usize),
    /// Seconds to wait, and whether the issuer then reports a new value.
    Wait(u64, bool),
    /// Oracle price as a distance from the official value, in basis points.
    Oracles(i128),
    /// The issuer freezes or unfreezes a user, or the vault (`VAULT`).
    Freeze(usize, bool),
    /// The issuer takes this share of the vault's bonds, in basis points,
    /// plus some units.
    ClawBack(i128, i128),
    /// The issuer hands bonds to the vault.
    GiveBack(i128),
    Sync(usize),
    /// By the admin.
    WriteOff,
    Release(usize),
}

/// The vault, among those that can be frozen.
const VAULT: usize = USERS;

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
        2 => (0..USERS, proptest::option::of(0..USERS), size())
            .prop_map(|(caller, target, size)| Step::Exit(caller, target, size)),
        1 => (0..USERS, size()).prop_map(|(user, size)| Step::Settle(user, size)),
        4 => (0..USERS, 0..USERS).prop_map(|(caller, user)| Step::Close(caller, user)),
        3 => (1u64..30 * HOUR, any::<bool>()).prop_map(|(secs, report)| Step::Wait(secs, report)),
        1 => (-60i128..=60).prop_map(Step::Oracles),
        2 => (0..USERS).prop_map(Step::Sync),
        1 => Just(Step::WriteOff),
        1 => (0..USERS).prop_map(Step::Release),
    ]
}

/// What the issuer can do. A vault or a user that stays frozen would leave
/// little else to test, and so would a loss that is never booked, so most of
/// them end soon.
fn issuer() -> impl Strategy<Value = std::vec::Vec<Step>> {
    let share = prop_oneof![
        3 => 0i128..=500,
        2 => 0i128..=4_000,
        1 => 0i128..=BPS,
    ];
    let claw_back = (share, 0i128..=2).prop_map(|(bps, extra)| Step::ClawBack(bps, extra));
    let give_back = prop_oneof![1i128..=3, 1i128..=3_000 * UNIT].prop_map(Step::GiveBack);
    let short_freeze =
        (0..=VAULT, step(), 0..USERS, any::<bool>()).prop_map(|(account, during, synced, sync)| {
            let mut steps = std::vec![Step::Freeze(account, true), during];
            if sync {
                steps.push(Step::Sync(if account == VAULT { synced } else { account }));
            }
            steps.extend([Step::Freeze(account, false), Step::Sync(synced)]);
            steps
        });
    let seizure = (0..USERS, claw_back.clone(), 0..USERS, step(), any::<bool>()).prop_map(
        |(user, claw_back, synced, during, lift)| {
            let mut steps = std::vec![
                Step::User(user, Op::Deposit, Size::Share(1_000)),
                Step::Freeze(user, true),
                claw_back,
            ];
            // Somebody else first must not change who pays.
            let leave = Step::User(synced, Op::Withdraw, Size::Share(5_000));
            steps.extend([Step::Sync(synced), leave, during, Step::Sync(user)]);
            if lift {
                steps.extend([Step::Freeze(user, false), Step::Release(user)]);
            }
            steps.push(Step::WriteOff);
            steps
        },
    );
    prop_oneof![
        3 => short_freeze,
        1 => seizure,
        1 => (claw_back, 0..USERS).prop_map(|(step, user)| std::vec![
            step,
            Step::Sync(user),
            Step::WriteOff,
        ]),
        1 => (give_back, 0..USERS).prop_map(|(step, user)| std::vec![step, Step::Sync(user)]),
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
    // Only time passes, so nobody gets over the close line.
    let weekend = (0..USERS, 0..USERS, 12 * HOUR..50 * HOUR, 0u64..3).prop_map(
        |(caller, user, first, extra)| {
            std::vec![
                Step::Wait(first, false),
                Step::Close(caller, user),
                Step::Wait(DAY - 1 + extra, false),
                Step::Close(caller, user),
            ]
        },
    );
    // A full position on fresh data, and then the oracles fall.
    let close = (
        0..USERS,
        0..USERS,
        1i128..=BPS,
        -45i128..=0,
        0u64..3,
        any::<bool>(),
    )
        .prop_map(|(caller, user, share, fall, extra, recovers)| {
            let mut steps = std::vec![
                Step::Wait(HOUR, true),
                Step::Oracles(0),
                Step::User(user, Op::Deposit, Size::Share(share)),
                Step::User(user, Op::Mint, Size::Share(BPS)),
                Step::Oracles(fall),
                Step::Close(caller, user),
                Step::Wait(DAY - 1 + extra, false),
            ];
            if recovers {
                steps.push(Step::Oracles(0));
            }
            steps.push(Step::Close(caller, user));
            steps
        });
    // Redeeming all the reserve is worth burns more PTSI than the sale issued,
    // so less PTSI is left than debt.
    let settle =
        (0..USERS, 1i128..=5_000, 1i128..=5_000, size()).prop_map(|(user, locked, sold, size)| {
            std::vec![
                Step::User(user, Op::Deposit, Size::Share(locked)),
                Step::User(user, Op::Mint, Size::Share(9_000)),
                Step::User(user, Op::Sell, Size::Share(sold)),
                Step::User(user, Op::Redeem, Size::Limit(0)),
                Step::Settle(user, size),
            ]
        });
    prop_oneof![
        1 => settle,
        12 => step().prop_map(|step| std::vec![step]),
        2 => borrow,
        1 => weekend,
        2 => close,
        2 => issuer(),
    ]
}

/// Everything users can do and any wait, up to five days, while the price stays
/// where it is: the oracles do not move, and every report repeats the value.
fn quiet_fragment() -> impl Strategy<Value = std::vec::Vec<Step>> {
    let changes_no_price = |step: &Step| !matches!(step, Step::Oracles(_));
    let borrow = (0..USERS, 1i128..=BPS, 0i128..=50).prop_map(|(user, share, below)| {
        std::vec![
            Step::Wait(HOUR, true),
            Step::User(user, Op::Deposit, Size::Share(share)),
            Step::User(user, Op::Mint, Size::Share(BPS - below)),
        ]
    });
    let wait = (1u64..120 * HOUR, any::<bool>())
        .prop_map(|(secs, report)| std::vec![Step::Wait(secs, report)]);
    prop_oneof![
        6 => step()
            .prop_filter("moves the price", changes_no_price)
            .prop_map(|step| std::vec![step]),
        2 => borrow,
        2 => wait,
    ]
}

#[derive(Clone, Debug, Default, PartialEq)]
struct Account {
    bonds: i128,
    ptsi: i128,
    collateral: i128,
    debt: i128,
    over_limit_since: Option<u64>,
    /// As `position` shows it: by the issuer, or stored by the vault.
    halted: bool,
}

struct Model {
    accounts: [Account; USERS],
    /// By the issuer. The last one is the vault.
    frozen: [bool; USERS + 1],
    /// As the vault stored it in the last sync of each user.
    stored_frozen: [bool; USERS],
    lost_collateral: [bool; USERS],
    /// Bonds the vault really has.
    held: i128,
    shortfall: i128,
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
    /// For every report: its day, and the lowest and the highest official value
    /// since the one before.
    reports: std::vec::Vec<(u64, i128, i128)>,
}

impl Model {
    fn age(&self) -> i128 {
        i128::from(self.now - self.nav_time)
    }

    fn accrued(&self) -> i128 {
        self.grown(self.age().min(i128::from(7 * DAY)))
    }

    fn grown(&self, seconds: i128) -> i128 {
        self.nav + self.nav * 800 * seconds / (UNIT * i128::from(DAY))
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

    fn mint_price(&self) -> Result<i128, Error> {
        let accrued = self.accrued();
        if (accrued - self.oracle).abs() * BPS > accrued * 50 {
            return Err(Error::PriceDeviation);
        }
        Ok(accrued.min(self.oracle))
    }

    fn remembered(&self) -> impl Iterator<Item = &(u64, i128, i128)> {
        let today = self.now / DAY;
        self.reports
            .iter()
            .filter(move |(day, ..)| today <= day + 30)
    }

    /// What a debt is settled at.
    fn lowest(&self) -> i128 {
        let low = self.remembered().map(|(_, low, _)| *low).min();
        low.unwrap_or(self.nav).min(self.nav)
    }

    /// What bonds cost in PTSI, when they can be bought at all.
    fn charged(&self, exit: bool) -> i128 {
        let high = self.remembered().map(|(.., high)| *high).max();
        let high = high.unwrap_or(0);
        if exit {
            // The growth of a silence counts whole, and half a percent more,
            // rounded up.
            return (high.max(self.grown(self.age())) * 1_005 + 999) / 1_000;
        }
        high.max(self.accrued()).max(self.oracle)
    }

    fn report(&mut self, nav: i128) {
        // The growth of a silence counts whole here too.
        let highest = self.grown(self.age()).max(nav);
        let day = self.now / DAY;
        self.reports.push((day, self.nav.min(nav), highest));
        (self.nav, self.nav_time) = (nav, self.now);
    }

    /// Price x limit, which is what one unit of collateral allows.
    fn factor(&self) -> Result<i128, Error> {
        if self.ltv() == 0 {
            return Err(Error::StalePrice);
        }
        Ok(self.mint_price()? * self.ltv())
    }

    /// Whether the collateral covers the debt, without any division.
    fn covered(&self, collateral: i128, debt: i128) -> Result<bool, Error> {
        Ok(debt * UNIT * BPS <= collateral * self.factor()?)
    }

    /// Most PTSI worth no more than this many bonds.
    fn worth(&self, bonds: i128, exit: bool) -> i128 {
        ((bonds + 1) * self.charged(exit) - 1) / UNIT
    }

    /// Bonds that leave their source for this PTSI, and bonds paid out.
    fn redemption(&self, ptsi: i128, exit: bool) -> Result<(i128, i128), Error> {
        // It needs the same agreement as `mint_price`, and no fresh data.
        if !exit {
            self.mint_price()?;
        }
        let gross = ptsi * UNIT / self.charged(exit);
        // The fee is rounded up.
        Ok((gross, gross - (gross * 10 + BPS - 1) / BPS))
    }

    fn largest_from(&self, caller: usize, target: usize, exit: bool) -> i128 {
        let target = &self.accounts[target];
        let owed = target.debt * UNIT / self.charged(exit);
        let bonds = self.reserve + owed.min(target.collateral);
        self.worth(bonds, exit).min(self.accounts[caller].ptsi)
    }

    /// PTSI burned that cancelled no debt.
    fn cancel_sales(&mut self, amount: i128) {
        let cancelled = amount.min(self.sold);
        self.sold -= cancelled;
        self.surplus += amount - cancelled;
    }

    fn set_frozen(&mut self, account: usize, frozen: bool) {
        self.frozen[account] = frozen;
        if account != VAULT {
            self.accounts[account].halted = frozen || self.stored_frozen[account];
        }
    }

    /// Bonds missing that nobody has paid for. Negative for an excess.
    fn unbooked(&self) -> i128 {
        let collateral: i128 = self.accounts.iter().map(|a| a.collateral).sum();
        collateral + self.reserve - self.held - self.shortfall
    }

    /// Reserve and shortfall are one number here: what the vault owns, or
    /// lacks, once the collateral is set aside.
    fn settle(&mut self, change: i128) {
        let owned = self.reserve - self.shortfall + change;
        self.reserve = owned.max(0);
        self.shortfall = (-owned).max(0);
    }

    fn sync(&mut self, user: usize) {
        let missing = self.unbooked();
        if self.frozen[user] && missing > 0 {
            let paid = missing.min(self.accounts[user].collateral);
            self.accounts[user].collateral -= paid;
            self.lost_collateral[user] |= paid > 0;
        }
        self.settle((-missing).max(0));
        self.stored_frozen[user] = self.frozen[user] || self.lost_collateral[user];
        self.accounts[user].halted = self.stored_frozen[user];
    }

    fn write_off(&mut self) {
        let missing = self.unbooked();
        if missing > 0 {
            self.settle(-missing);
        }
    }

    fn release(&mut self, user: usize) -> Result<(), Refusal> {
        if self.frozen[user] {
            return refuse(Error::PositionFrozen);
        }
        if self.lost_collateral[user] {
            self.lost_collateral[user] = false;
            self.stored_frozen[user] = false;
            self.accounts[user].halted = false;
        }
        Ok(())
    }

    fn settled(&self) -> Result<(), Error> {
        if self.unbooked() > 0 {
            return Err(Error::UnbookedLoss);
        }
        Ok(())
    }

    /// The issuer stops this user's bonds, or everybody's.
    fn can_move(&self, user: usize) -> Result<(), Error> {
        if self.frozen[VAULT] {
            return Err(Error::VaultFrozen);
        }
        if self.accounts[user].halted {
            return Err(Error::PositionFrozen);
        }
        Ok(())
    }

    /// A redeemer needs no position, so only the issuer's flag counts.
    fn can_receive(&self, caller: usize) -> Result<(), Error> {
        if self.frozen[VAULT] {
            return Err(Error::VaultFrozen);
        }
        if self.frozen[caller] {
            return Err(Error::PositionFrozen);
        }
        Ok(())
    }

    /// Bonds leave the vault, if it still has them. The last check of all.
    fn send(&mut self, bonds: i128) -> Result<(), Refusal> {
        if bonds > self.held {
            return Err(Refusal::from_contract_error(BOND_BALANCE));
        }
        self.held -= bonds;
        Ok(())
    }

    fn redeem(&mut self, user: usize, amount: i128, exit: bool) -> Result<(), Refusal> {
        if amount <= 0 {
            return refuse(Error::InvalidAmount);
        }
        self.can_receive(user)?;
        self.settled()?;
        let (gross, out) = self.redemption(amount, exit)?;
        if out == 0 {
            return refuse(Error::AmountTooSmall);
        }
        if amount > self.accounts[user].ptsi {
            return refuse(Error::InsufficientBalance);
        }
        if gross > self.reserve {
            return refuse(Error::NotEnoughBacking);
        }
        self.send(out)?;
        self.accounts[user].ptsi -= amount;
        self.accounts[user].bonds += out;
        self.reserve -= out;
        self.cancel_sales(amount);
        Ok(())
    }

    fn redeem_from(
        &mut self,
        caller: usize,
        target: usize,
        amount: i128,
        exit: bool,
    ) -> Result<(), Refusal> {
        if amount <= 0 {
            return refuse(Error::InvalidAmount);
        }
        self.can_receive(caller)?;
        self.settled()?;
        let (gross, out) = self.redemption(amount, exit)?;
        if out == 0 {
            return refuse(Error::AmountTooSmall);
        }
        if amount > self.accounts[caller].ptsi {
            return refuse(Error::InsufficientBalance);
        }
        if gross <= self.reserve {
            return refuse(Error::ReserveSufficient);
        }
        let price = self.charged(exit);
        let from = self.accounts[target].clone();
        let line_price = if exit { self.lowest() } else { price };
        // Above 80%, that is debt / value > 4 / 5.
        if from.halted
            || from.collateral == 0
            || from.debt * UNIT * 5 <= from.collateral * line_price * 4
        {
            return refuse(Error::TargetNotEligible);
        }
        let taken = gross - self.reserve;
        if taken > from.collateral || taken * price > from.debt * UNIT {
            return refuse(Error::NotEnoughBacking);
        }
        self.send(out)?;
        let lowered = taken * price / UNIT;
        let from = &mut self.accounts[target];
        from.collateral -= taken;
        from.debt -= lowered;
        self.clear_if_healthy(target);
        self.reserve = gross - out;
        self.cancel_sales(amount - lowered);
        self.accounts[caller].ptsi -= amount;
        self.accounts[caller].bonds += out;
        Ok(())
    }

    /// Debt of everybody that all the PTSI there is cannot repay.
    fn unpayable(&self) -> i128 {
        let debt: i128 = self.accounts.iter().map(|a| a.debt).sum();
        let ptsi: i128 = self.accounts.iter().map(|a| a.ptsi).sum();
        debt - ptsi - self.supplier_ptsi
    }

    fn largest_settlement(&self, user: usize) -> i128 {
        self.accounts[user].debt.min(self.unpayable()).max(0)
    }

    fn settle_debt(&mut self, user: usize, amount: i128) -> Result<(), Refusal> {
        if amount <= 0 {
            return refuse(Error::InvalidAmount);
        }
        if self.accounts[user].debt == 0 {
            return refuse(Error::RepayExceedsDebt);
        }
        self.can_move(user)?;
        self.settled()?;
        if self.unpayable() <= 0 {
            return refuse(Error::PtsiExists);
        }
        let amount = amount.min(self.largest_settlement(user));
        // The fewest bonds that sell for this much, at 99.8% of their value.
        let per_bond = self.lowest() * 998;
        let bonds = (amount * UNIT * 1_000 + per_bond - 1) / per_bond;
        let account = &mut self.accounts[user];
        if bonds > account.collateral {
            return refuse(Error::InsufficientCollateral);
        }
        account.collateral -= bonds;
        account.debt -= amount;
        self.clear_if_healthy(user);
        self.reserve += bonds;
        self.surplus -= amount;
        Ok(())
    }

    /// At most 90% with its bonds at 1% under the official value, the most that
    /// any rules of the price contract let `close` go under it.
    fn clear_if_healthy(&mut self, user: usize) {
        let least = self.accrued() * 99 / 100;
        let account = &mut self.accounts[user];
        if account.debt * UNIT * 10 <= account.collateral * least * 9 {
            account.over_limit_since = None;
        }
    }

    fn close(&mut self, caller: usize, user: usize) -> Result<(), Refusal> {
        self.can_move(user)?;
        self.can_receive(caller)?;
        self.settled()?;
        let price = self.mint_price()?;
        let Account {
            collateral, debt, ..
        } = self.accounts[user];
        // At most 90%, however old the official value is.
        if debt * UNIT * 10 <= collateral * price * 9 {
            self.accounts[user].over_limit_since = None;
            return Ok(());
        }
        // A day to react, and two to act on the report.
        let since = match self.accounts[user].over_limit_since {
            Some(since) if self.now <= since + 3 * DAY => since,
            _ => {
                self.accounts[user].over_limit_since = Some(self.now);
                return Ok(());
            }
        };
        if self.now < since + DAY {
            return refuse(Error::NotClosable);
        }
        if self.accounts[caller].ptsi < debt {
            return refuse(Error::InsufficientBalance);
        }
        let seized = (debt * UNIT * 102 / (price * 100)).min(collateral);
        self.send(seized)?;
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
            Op::Redeem => self.worth(self.reserve, false).min(account.ptsi),
            Op::Withdraw if account.debt == 0 => account.collateral,
            Op::Withdraw if factor == 0 => 0,
            Op::Withdraw => {
                // Rounded up: the least collateral that still covers the debt.
                let needed = (account.debt * UNIT * BPS + factor - 1) / factor;
                (account.collateral - needed).max(0)
            }
        }
    }

    fn apply(&mut self, user: usize, op: Op, amount: i128) -> Result<(), Refusal> {
        if op == Op::Redeem {
            return self.redeem(user, amount, false);
        }
        if amount <= 0 {
            return refuse(Error::InvalidAmount);
        }
        match op {
            Op::Repay => {}
            Op::Withdraw if amount > self.accounts[user].collateral => {}
            Op::Deposit => self.can_move(user)?,
            _ => {
                self.can_move(user)?;
                self.settled()?;
            }
        }
        let mut next = self.accounts[user].clone();
        match op {
            Op::Deposit => {
                if amount > next.bonds {
                    return refuse(Error::InsufficientBalance);
                }
                next.bonds -= amount;
                next.collateral += amount;
                self.held += amount;
            }
            Op::Mint | Op::Pay => {
                next.debt += amount;
                if !self.covered(next.collateral, next.debt)? {
                    return refuse(Error::AboveLimit);
                }
                match op {
                    Op::Mint => next.ptsi += amount,
                    _ => self.supplier_ptsi += amount,
                }
            }
            Op::Repay => {
                if next.debt == 0 {
                    return refuse(Error::RepayExceedsDebt);
                }
                let amount = amount.min(next.debt);
                if amount > next.ptsi {
                    return refuse(Error::InsufficientBalance);
                }
                next.ptsi -= amount;
                next.debt -= amount;
            }
            Op::Withdraw => {
                if amount > next.collateral {
                    return refuse(Error::InsufficientCollateral);
                }
                next.collateral -= amount;
                if next.debt > 0 && !self.covered(next.collateral, next.debt)? {
                    return refuse(Error::AboveLimit);
                }
                self.send(amount)?;
                next.bonds += amount;
            }
            Op::Sell => {
                self.factor()?;
                let paid = amount * self.mint_price()? * 998 / (UNIT * 1_000);
                if paid == 0 {
                    return refuse(Error::AmountTooSmall);
                }
                if amount > next.bonds {
                    return refuse(Error::InsufficientBalance);
                }
                next.bonds -= amount;
                next.ptsi += paid;
                self.reserve += amount;
                self.held += amount;
                self.sold += paid;
            }
            Op::Redeem => unreachable!("done above"),
        }
        // `mint`, `pay` and `withdraw` have just proved it is within a limit
        // that is never above the close line.
        if matches!(op, Op::Mint | Op::Pay | Op::Withdraw) {
            next.over_limit_since = None;
        }
        self.accounts[user] = next;
        if matches!(op, Op::Deposit | Op::Repay) {
            self.clear_if_healthy(user);
        }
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
        halted: position.state == PositionState::Frozen,
    }
}

/// How often the rarer operations really succeeded, so that a change in the
/// generators cannot quietly stop testing them.
#[derive(Default)]
struct Reached {
    sold: Cell<u32>,
    redeemed: Cell<u32>,
    redeemed_from: Cell<u32>,
    exited: Cell<u32>,
    exited_from: Cell<u32>,
    settled: Cell<u32>,
    clock_started: Cell<u32>,
    closed: Cell<u32>,
    clawed_back: Cell<u32>,
    lost_by_position: Cell<u32>,
    lost_by_reserve: Cell<u32>,
    shortfall_raised: Cell<u32>,
    shortfall_lowered: Cell<u32>,
    refused_by_bond: Cell<u32>,
    refused_unbooked: Cell<u32>,
    written_off: Cell<u32>,
    released: Cell<u32>,
    /// Without any price move, a debt the age of the data puts above the
    /// borrowing limit.
    above_aged_limit: Cell<u32>,
}

/// What a new official value brings in a sequence.
#[derive(Clone, Copy, PartialEq)]
enum Yield {
    Assumed,
    /// Nothing: the price never changes, so nobody may become closable.
    None,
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

fn run_sequence(steps: &[Step], reached: &Reached, yields: Yield) {
    let s = Setup::new();
    let users: [Address; USERS] = std::array::from_fn(|_| s.user(START_BONDS));
    s.set_oracles(NAV);
    let mut model = Model {
        accounts: std::array::from_fn(|_| Account {
            bonds: START_BONDS,
            ..Account::default()
        }),
        frozen: [false; USERS + 1],
        stored_frozen: [false; USERS],
        lost_collateral: [false; USERS],
        held: 0,
        shortfall: 0,
        supplier_ptsi: 0,
        reserve: 0,
        sold: 0,
        surplus: 0,
        now: START,
        nav: NAV,
        nav_time: START,
        oracle: NAV,
        reports: std::vec![(START / DAY, NAV, NAV)],
    };
    let mut taken = Taken::default();
    let mut before: [Account; USERS] = std::array::from_fn(|i| read(&s, &users[i]));

    for step in steps {
        // Who this step was allowed to change.
        let mut involved = std::vec![];
        let accrued = s.price.nav_accrued();
        // What the vault pays for bonds, and what it asks for them.
        let (bought, charged) = match (s.price.try_mint_price(), s.price.try_redeem_price()) {
            (Ok(Ok(bought)), Ok(Ok(charged))) => (bought, charged),
            _ => (accrued, accrued),
        };
        assert!(bought <= accrued && accrued <= charged);
        match step {
            Step::User(user, op, size) => {
                let amount = resolve(size, model.largest(*user, *op));
                let expected = model.apply(*user, *op, amount);
                let outcome = s.run(*op, &users[*user], amount);
                if outcome == Err(Refusal::from_contract_error(BOND_BALANCE)) {
                    count(&reached.refused_by_bond);
                }
                if outcome == refuse(Error::UnbookedLoss) {
                    count(&reached.refused_unbooked);
                }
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
                            assert!((after.ptsi - old.ptsi) * UNIT <= amount * bought);
                            count(&reached.sold);
                        }
                        Op::Redeem => {
                            assert!((after.bonds - old.bonds) * charged <= amount * UNIT);
                            count(&reached.redeemed);
                        }
                        _ => {}
                    }
                }
            }
            Step::RedeemFrom(caller, target, size) => {
                let amount = resolve(size, model.largest_from(*caller, *target, false));
                let expected = model.redeem_from(*caller, *target, amount, false);
                let outcome = s.redeem_from(&users[*caller], amount, &users[*target]);
                assert_eq!(outcome, expected, "{step:?} {amount}");
                if outcome.is_ok() {
                    involved.extend([*caller, *target]);
                    count(&reached.redeemed_from);
                    // 6. For the caller, and for the target's debt.
                    let after = read(&s, &users[*caller]);
                    let received = after.bonds - before[*caller].bonds;
                    assert!(received * charged <= amount * UNIT);
                    let after = read(&s, &users[*target]);
                    let taken = before[*target].collateral - after.collateral;
                    let lowered = before[*target].debt - after.debt;
                    assert!(taken > 0 && lowered * UNIT <= taken * charged);
                }
            }
            Step::Exit(caller, target, size) => {
                let largest = match target {
                    Some(target) => model.largest_from(*caller, *target, true),
                    None => model
                        .worth(model.reserve, true)
                        .min(model.accounts[*caller].ptsi),
                };
                let amount = resolve(size, largest);
                let expected = match target {
                    Some(target) => model.redeem_from(*caller, *target, amount, true),
                    None => model.redeem(*caller, amount, true),
                };
                let price = s.price.exit_price();
                assert!(price >= charged);
                let outcome = s.exit(&users[*caller], amount, target.map(|i| &users[i]));
                assert_eq!(outcome, expected, "{step:?} {amount}");
                if outcome.is_ok() {
                    involved.push(*caller);
                    involved.extend(*target);
                    let counter = match target {
                        Some(_) => &reached.exited_from,
                        None => &reached.exited,
                    };
                    count(counter);
                    // 6. Nobody receives more than they paid in.
                    let after = read(&s, &users[*caller]);
                    let received = after.bonds - before[*caller].bonds;
                    assert!(received * price <= amount * UNIT);
                }
            }
            Step::Settle(user, size) => {
                let largest = model.largest_settlement(*user);
                let amount = resolve(size, largest);
                let expected = model.settle_debt(*user, amount);
                let tokens = (s.ptsi.total_supply(), s.bond.balance(&s.vault.address));
                let outcome = s.settle(&users[*user], amount);
                assert_eq!(outcome, expected, "{step:?} {amount}");
                // No token moves: only the books change.
                let after = (s.ptsi.total_supply(), s.bond.balance(&s.vault.address));
                assert_eq!(after, tokens);
                if outcome.is_ok() {
                    involved.push(*user);
                    count(&reached.settled);
                    // 6. No debt is forgiven: the bonds given are worth more.
                    let (old, new) = (&before[*user], read(&s, &users[*user]));
                    let amount = amount.min(largest);
                    assert_eq!(old.debt - new.debt, amount);
                    let given = old.collateral - new.collateral;
                    assert!(given * accrued > amount * UNIT);
                    assert_eq!((new.bonds, new.ptsi), (old.bonds, old.ptsi));
                }
            }
            Step::Close(caller, user) => {
                let expected = model.close(*caller, *user);
                let outcome = s.close(&users[*caller], &users[*user]);
                assert_eq!(outcome, expected, "{step:?}");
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
                if *report && model.now - model.nav_time < HOUR {
                    // Too soon after the last one, so the price does not move.
                    let outcome = s.price.try_report_nav(&model.nav, &model.now);
                    let too_soon = Refusal::from_contract_error(REPORT_TOO_SOON);
                    assert_eq!(outcome, Err(Ok(too_soon)));
                } else if *report {
                    // An assumed yield, invented: 0.0001150 a day.
                    let growth = model.nav * 1_150 * model.age() / (UNIT * i128::from(DAY));
                    let more = match yields {
                        Yield::Assumed => growth.min(model.nav / 100),
                        Yield::None => 0,
                    };
                    model.report(model.nav + more);
                    s.price.report_nav(&model.nav, &model.nav_time);
                }
            }
            Step::Oracles(bps) => {
                model.oracle = model.nav + model.nav * bps / BPS;
                s.set_oracles(model.oracle);
            }
            Step::Freeze(account, frozen) => {
                let address = users.get(*account).unwrap_or(&s.vault.address);
                if *frozen {
                    s.bond.freeze(address);
                } else {
                    s.bond.unfreeze(address);
                }
                model.set_frozen(*account, *frozen);
                involved.push(*account);
            }
            Step::ClawBack(bps, extra) => {
                let amount = (model.held * bps / BPS + extra).min(model.held);
                s.bond.clawback(&s.vault.address, &amount);
                model.held -= amount;
                taken.ever += amount;
                taken.not_booked += amount;
                count(&reached.clawed_back);
            }
            // The bond does not let a frozen vault receive.
            Step::GiveBack(_) if model.frozen[VAULT] => {}
            Step::GiveBack(amount) => {
                s.bond.mint(&s.vault.address, amount);
                model.held += amount;
                taken.ever -= amount;
                taken.not_booked -= amount;
            }
            Step::Sync(user) => {
                let old = (s.vault.totals(), s.vault.health());
                s.vault.sync_freeze(&users[*user]);
                model.sync(*user);
                involved.push(*user);
                let lost = check_sync(&s, &users[*user], &before[*user], old, reached);
                // An excess is booked at once, and a loss as far as it is paid.
                taken.not_booked = (taken.not_booked - lost).max(0);
            }
            Step::WriteOff => {
                let old = (s.vault.totals(), s.vault.health());
                s.vault.write_off_loss();
                model.write_off();
                let new = (s.vault.totals(), s.vault.health());
                if taken.not_booked > 0 {
                    assert!(new.1.shortfall == 0 || new.0.reserve == 0);
                    count(&reached.written_off);
                    count_changes(&old, &new, reached);
                } else {
                    assert_eq!(new, old);
                }
                taken.not_booked = taken.not_booked.min(0);
            }
            Step::Release(user) => {
                let expected = model.release(*user);
                let args = (&users[*user],).into_val(&s.env);
                let outcome = s.invoke("release_position", args);
                assert_eq!(outcome, expected, "{step:?}");
                involved.push(*user);
                let after = read(&s, &users[*user]);
                assert_eq!(after.collateral, before[*user].collateral);
                if before[*user].halted && !after.halted {
                    count(&reached.released);
                }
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
        check_books(&s, &after, &model, &taken);
        if yields == Yield::None {
            check_nobody_is_closable(&s, &users, &after, reached);
        }
    }
}

/// Reporting anybody does nothing: no clock starts, and nothing is seized.
fn check_nobody_is_closable(
    s: &Setup,
    users: &[Address; USERS],
    accounts: &[Account; USERS],
    reached: &Reached,
) {
    assert_eq!(s.price.mint_price(), NAV);
    let limit = i128::from(s.price.max_ltv_bps());
    for (user, account) in users.iter().zip(accounts) {
        assert_eq!(account.over_limit_since, None);
        assert_eq!(s.close(&s.supplier, user), Ok(()));
        assert_eq!(read(s, user), *account);
        if account.debt * UNIT * BPS > account.collateral * NAV * limit {
            count(&reached.above_aged_limit);
        }
    }
}

/// Bonds the issuer took from the vault, less what it returned.
#[derive(Default)]
struct Taken {
    ever: i128,
    /// Not paid for by anybody yet. Negative for bonds nobody expected.
    not_booked: i128,
}

fn count_changes(old: &(Totals, crate::Health), new: &(Totals, crate::Health), reached: &Reached) {
    for (happened, counter) in [
        (new.0.reserve < old.0.reserve, &reached.lost_by_reserve),
        (new.1.shortfall > old.1.shortfall, &reached.shortfall_raised),
        (
            new.1.shortfall < old.1.shortfall,
            &reached.shortfall_lowered,
        ),
    ] {
        if happened {
            count(counter);
        }
    }
}

/// What one sync may do, by what the contracts say. Returns what the user paid.
fn check_sync(
    s: &Setup,
    user: &Address,
    old_account: &Account,
    old: (Totals, crate::Health),
    reached: &Reached,
) -> i128 {
    let (new, totals, health) = (read(s, user), s.vault.totals(), s.vault.health());
    // Whatever is still missing is not hidden, and nothing is left over.
    let booked = totals.collateral + totals.reserve;
    assert!(health.bonds_held + health.shortfall <= booked);
    assert!(health.shortfall == 0 || totals.reserve == 0);
    // Only the admin raises the shortfall, and the reserve only pays for it.
    assert!(health.shortfall <= old.1.shortfall);
    let paid = old.1.shortfall - health.shortfall;
    assert!(totals.reserve >= old.0.reserve - paid);

    // The only position that may lose is the user's, if the issuer froze it.
    let lost = old_account.collateral - new.collateral;
    assert!(lost == 0 || (lost > 0 && s.bond.is_frozen(user)));
    assert_eq!(old.0.collateral - totals.collateral, lost);
    // Wallets, debt and the clock are not its business.
    let expected = Account {
        collateral: new.collateral,
        halted: new.halted,
        ..old_account.clone()
    };
    assert_eq!(new, expected);
    let ptsi = |totals: &Totals| (totals.debt, totals.sold, totals.surplus);
    assert_eq!(ptsi(&totals), ptsi(&old.0));
    if lost > 0 {
        count(&reached.lost_by_position);
    }
    count_changes(&old, &(totals.clone(), health.clone()), reached);

    // Again changes nothing.
    s.vault.sync_freeze(user);
    let again = (read(s, user), s.vault.totals(), s.vault.health());
    assert_eq!(again, (new, totals, health));
    lost
}

fn check_books(s: &Setup, accounts: &[Account; USERS], model: &Model, taken: &Taken) {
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
    // 2. The vault holds the collateral of everyone plus the reserve, except
    // for the shortfall and for what nobody has booked yet.
    let health = s.vault.health();
    assert_eq!(health.bonds_held, vault_bonds);
    assert_eq!(health.bonds_expected, collateral + totals.reserve);
    let missing = health.shortfall + taken.not_booked;
    assert_eq!(vault_bonds + missing, health.bonds_expected);
    assert!(totals.reserve >= 0 && health.shortfall >= 0);
    assert_eq!(
        (vault_bonds, health.shortfall),
        (model.held, model.shortfall)
    );
    assert_eq!(health.frozen, model.frozen[VAULT]);
    assert_eq!((totals.collateral, totals.debt), (collateral, debt));
    // Only the issuer creates or destroys bonds.
    let without_issuer = vault_bonds + taken.ever;
    assert_eq!(
        without_issuer + sum(|a| a.bonds),
        USERS as i128 * START_BONDS
    );
    // 5. The bonds held, had the issuer not taken any, are worth at least the
    // PTSI in circulation.
    assert!(without_issuer * s.price.nav_accrued() >= supply * UNIT);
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
                run_sequence(&fragments.concat(), &reached, Yield::Assumed);
                Ok(())
            },
        )
        .unwrap();
    for (name, counter) in [
        ("sold", &reached.sold),
        ("redeemed", &reached.redeemed),
        ("redeemed from a position", &reached.redeemed_from),
        ("left without the oracles", &reached.exited),
        ("left so from a position", &reached.exited_from),
        ("settled a debt with collateral", &reached.settled),
        ("started a clock", &reached.clock_started),
        ("closed", &reached.closed),
        ("clawed bonds back", &reached.clawed_back),
        ("took a loss from a position", &reached.lost_by_position),
        ("took a loss from the reserve", &reached.lost_by_reserve),
        ("raised the shortfall", &reached.shortfall_raised),
        ("lowered the shortfall", &reached.shortfall_lowered),
        ("wrote a loss off", &reached.written_off),
        ("released a position", &reached.released),
        ("stopped for an unbooked loss", &reached.refused_unbooked),
    ] {
        std::println!("{name}: {} times", counter.get());
        assert!(counter.get() > 0, "no sequence ever {name}");
    }
    // Rare, and covered by a test in `freeze.rs`: not required here.
    let refused = reached.refused_by_bond.get();
    std::println!("ran out of bonds in the vault: {refused} times");
}

fn run_without_price_moves(cases: u32) {
    let config = ProptestConfig {
        cases,
        ..ProptestConfig::with_source_file(file!())
    };
    let reached = Reached::default();
    TestRunner::new(config)
        .run(
            &proptest::collection::vec(quiet_fragment(), FRAGMENTS),
            |fragments| {
                run_sequence(&fragments.concat(), &reached, Yield::None);
                Ok(())
            },
        )
        .unwrap();
    assert_eq!((reached.clock_started.get(), reached.closed.get()), (0, 0));
    for (name, counter) in [
        ("redeemed from a position", &reached.redeemed_from),
        ("aged above the borrowing limit", &reached.above_aged_limit),
    ] {
        std::println!("{name}: {} times", counter.get());
        assert!(counter.get() > 0, "no sequence ever {name}");
    }
}

/// While the price stays the same, no sequence of calls and no passing of time
/// puts a position over the close line.
#[test]
fn nobody_becomes_closable_while_the_price_does_not_change() {
    run_without_price_moves(200);
}

/// The same as `nobody_becomes_closable_while_the_price_does_not_change`, for longer.
#[test]
#[ignore = "long run"]
fn nobody_becomes_closable_in_three_thousand_sequences_without_a_price_change() {
    run_without_price_moves(3_000);
}

/// After every call by users, issuer, admin and oracles, the six invariants of the
/// vault hold and each result is the one an independent model predicts.
#[test]
fn invariants_hold_in_random_sequences() {
    run(500);
}

/// The same as `invariants_hold_in_random_sequences`, for longer.
#[test]
#[ignore = "long run"]
fn invariants_hold_in_ten_thousand_random_sequences() {
    run(10_000);
}
