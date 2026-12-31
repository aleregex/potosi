# Price contract

> This page describes the release `delays-and-bounds`, which testnet runs since 2026-12-30, with the two changes [deployed on 2026-12-31](release.md#the-second-deployment). [release.md](release.md) lists every difference with the contracts before it.

`contracts/price` computes the price at which PTSI can be minted against a tokenized Treasury bond, and how much can be minted.

A Treasury bond's official value (NAV) rises a little every day in a nearly predictable way. Between two official values the contract adds a deliberately slow accrual, checks the result against several oracles, and uses the lower number. As the official value ages, the mint limit falls until minting pauses.

Prices are dollars per bond with 7 decimals. The formulas give the same integers as `lib/potosi/pricing.ts`.

## Functions

| Function | Who | Result |
|---|---|---|
| `report_nav(nav, timestamp)` | reporter | Records an official value, within the [report limits](#report-limits) |
| `nav_accrued()` | anyone | Official value plus accrual |
| `oracle_median()` | anyone | Median of the valid oracle readings |
| `mint_price()` | anyone | The lower of the two: what a bond counts for when PTSI is issued |
| `redeem_price()` | anyone | What a bond costs when it is paid with PTSI: the highest official value of [thirty days](#thirty-days-of-memory), or the market if that is higher |
| `exit_price()` | anyone | The same without asking any oracle, for more: never refused |
| `floor_price()` | anyone | The lowest official value of thirty days. Never refused |
| `daily_values()` | anyone | The lowest and highest official value of each day remembered |
| `suspend_reporter()` | admin | Stops the reporter at once. The next rules that come into force lift it |
| `reporter_suspended()` | anyone | Whether reports are stopped |
| `staleness_secs()` | anyone | Age of the last official value |
| `max_ltv_bps()` | anyone | Mint limit in basis points, 0 when paused |
| `propose_rules(rules)` | admin | Announces a whole set of rules: parameters, reporter, oracles and asset. In force [five days later](#changes-of-rules) |
| `cancel_rules()` | admin | Drops the set that is waiting |
| `propose_admin(admin)`, `cancel_admin()` | admin | Announces another admin, or takes that back |
| `accept_admin()` | the proposed admin | Takes over, five days after the proposal at the soonest |
| `pending_rules()`, `pending_admin()` | anyone | What is waiting and when it can take effect, or nothing |
| `recent_values()` | anyone | The values a new report is compared with, and when each came into force |
| `admin()`, `reporter()`, `params()`, `oracles()`, `asset()`, `last_report()` | anyone | Current configuration and last official value |

The constructor takes `admin, reporter, params, oracles, asset, nav, timestamp`. It requires a first official value, so the contract never exists without one.

Events: `nav_reported`, `reporter_suspended`, `rules_proposed`, `rules_cancelled`, `admin_proposed`, `admin_cancelled`, `admin_changed`. The constructor emits none, and nothing is emitted when announced rules come into force: `rules_proposed` carries the time.

**Callers must check `max_ltv_bps()` as well as `mint_price()`.** `mint_price()` does not fail because the official value is old. The pause after 96 hours is `max_ltv_bps() == 0`.

## Formulas

**Accrual**

```
nav + floor(nav * rate_per_day * min(elapsed, accrual_cap_secs) / (10^7 * 86400))
```

`elapsed` is ledger time minus the time of the report, not the time it arrived.

**Oracle median.** Each oracle is read through SEP-40 (`decimals` and `lastprice`) and rescaled to 7 decimals, rounding down. A reading is dropped when:

- the call failed, or the reply is not a price and a time;
- the price is zero or negative, or rescaling it overflows;
- its time is in the future, or more than `oracle_max_age_secs` ago;
- it is more than `oracle_range_bps` away from the accrual price.

At least `min_oracles` readings must remain. With an even count the lower of the two middle values is used.

**Mint price.** `min(accrued, median)`. Fails if `|accrued - median| * 10000 > accrued * max_deviation_bps`. Exactly at the limit passes.

**The newest reading has to agree too.** `mint_price` and `redeem_price` also fail with `PriceDeviation` when the last reading written, whichever source it is from, is further than `max_deviation_bps` from the accrual price. A reading may be 12 hours old, so without this two sources that stopped before a fall would outvote the one that shows it. A time in the future or a price of zero is not a reading. Of several written at the same moment, one has to agree. Only the newest is asked, so with three or more sources a slow one that writes last can still hide a fall for minutes ([S-23](security.md#s-23)). The price of this is that any single source can stop both ([S-4](security.md#s-4)). `price/src/test/newest.rs`.

**Redeem price.** `max(highest, upper)`. `highest` is the highest official value of the last thirty days, accrual included, and `upper` is the median, or the higher of the two middle values with an even count. It fails in the same way, by the distance between `upper` and the accrual price of the moment. It is never below any mint price of the last thirty days, and does not depend on the age of the official value.

**Exit price.** `highest * (10^4 + max_deviation_bps) / 10^4`, rounded up. Here the accrual of the value in force has no cap in time, or after months without a report bonds would be cheap. The market can be at most that much above the official value when `redeem_price` answers, so this is never lower.

**Floor price.** The lowest official value of the last thirty days.

**Mint limit**

| Age of the official value | Limit |
|---|---|
| up to 12 h | 9000 |
| 12 h to 72 h | `9000 - ceil(1000 * (age - 12 h) / 60 h)` |
| 72 h to 96 h, included | 8000 |
| older than 96 h | 0 |

`docs/price-week.md` shows a simulated week hour by hour.

## Report limits

A report is accepted only if all of this holds:

1. The value is positive and its time is not in the future, and is later than that of the last report. Otherwise `InvalidReport`.
2. Its time is at least `min_report_gap_secs` (one hour) after the time of the last report, and it arrives at least that long after the last one arrived. Otherwise `ReportTooSoon`.
3. It is at most `max_nav_jump_bps` (1%) away, up or down, from **every value that was in force at any moment of the last 24 hours**. Otherwise `InvalidReport`.

- A value is in force from the ledger in which its report arrives until the next one arrives. The value that was in force 24 hours ago counts, however old it is.
- The percentage is of the older value. Exactly 1% passes.
- So between any two moments up to 24 hours apart, the official value differs by at most 1%, however many reports there are. After several days the most is 1% for each day: 9.6% down after 10 days.
- The ledger's clock is used, not the time in the report. After a silence of a month, reports dated along that month do not open more room.

**Storage is bounded.** The contract keeps the values of the last 24 hours. `min_report_gap_secs` cannot be set below one hour, so there are at most 25. With the real bond there are two or three.

**With the real bond.** Over the 644 values of USTRY in [evidence/accrual-history.json](evidence/accrual-history.json):

- Rule 3 refuses none. The largest move within 24 hours was 1.452 basis points; the limit is 100.
- Rule 2 refuses 154. The values usually come 12 hours apart, but the feed often stores another one minutes or even 10 seconds after the last. The value already accepted was less than an hour older and within 0.05 basis points of the refused one, so nothing is lost but up to an hour of age.

**After a real move above 1%** the value follows it at 1% a day. The admin can propose up to 2% a day, which takes five days to apply. Until the value has caught up nothing that needs a price works, `redeem` included. The same applies when a wrong value has to be corrected by more than 1%: `node scripts/report-nav.ts --recover` walks it back.

## Thirty days of memory

The contract keeps the lowest and the highest official value of each of the last thirty UTC days, today apart, in at most 31 entries. Each report adds the value it brings, and what the one before it had grown to.

- A bond is never given for less than the highest of them, and `settle` never takes one for more than the lowest. So moving the value away and back gains nothing in that time, even when the oracles follow it ([S-14](security.md#s-14)).
- **Why thirty days.** A stolen reporter key can walk the value down 1% a day, and `exit` asks no source. Bonds stay at the old price while it is remembered. That covers a theft noticed within twelve days: five more to put a new reporter in force, and twelve to walk the value back. After that, or if nobody acts, `exit` gives too many bonds.
- It costs whoever redeems within thirty days of a real fall: they pay the value from before it. USTRY's official value fell by a few basis points at most.
- The days are those of the ledger's clock, and a day is forgotten whole, so a value counts for between 30 and 31 days.

Tests: `price/src/test/memory.rs`.

## Changes of rules

- `propose_rules` takes the whole set and checks it against the [accepted values](#parameters). It replaces any set still waiting, and the delay starts again.
- The set is in force from `effective_at`, that second included, without any other call. `params()`, `reporter()`, `oracles()` and `asset()` give the rules in force; `pending_rules()` gives those that are waiting.
- **The delay is five days**, a constant of the code that no key changes: four to leave, a long weekend included, and one to notice ([parameters.md](parameters.md#the-delay)).
- The new admin has to sign to take over, so a wrong address cannot lock the contract. The old one keeps every power until then, and can cancel.
- **One thing is faster, and only takes a power away:** `suspend_reporter()` stops the reports at once. It lasts until rules proposed after it come into force, so the proposal that follows brings the new reporter. Rules that were already waiting end it only if they name another reporter: look at them, and cancel them if they are not yours. Without reports minting pauses after 96 hours; repaying, withdrawing and `exit` go on.
- Rules that are waiting stay when the admin changes. The new one should look at `pending_rules()`.

## Why this is conservative

- While the bond's real yield stays above the accrual rate, about 2.92% a year, and its official value does not fall, the price stays at or below the real value, give or take one unit of rounding. **A real bond does not always meet those conditions:** USTRY grew faster than the rate on average over its on-chain history, but its official value sometimes fell. Replayed over that history, the accrual price was above the next official value in 82 of 643 updates, by at most 1.816 basis points. The measurement is in [accrual.md](accrual.md), and `price/src/test/accrual.rs::accrual_against_the_real_history` repeats it with the contract's own code. The comments in the contract's source that say the accrual stays below the real yield mean these conditions; the source is left as it was deployed.
- Accrual rounds down and stops after 7 days without a report.
- Oracles can lower the mint price or block minting. They can never raise it above the accrual price.
- Oracles can raise the redeem price or block `redeem`. They can never lower it below the highest official value of thirty days, and have no say in `exit_price`.
- Every rounding and tie goes to the lower value.
- With too few oracles, or a wide disagreement, there is no price rather than a guess.
- `nav_accrued()`, `max_ltv_bps()`, `exit_price()` and `floor_price()` do not call any oracle, so an oracle outage cannot affect them.

## Parameters

Reasons for the values and for their bounds are in [parameters.md](parameters.md). The contract has no built-in defaults: they are passed to the constructor. The bounds are constants, for the constructor and for every proposal.

| Parameter | Default | Accepted |
|---|---:|---|
| `ltv_fresh_bps` | 9000 | up to 9000 |
| `ltv_aged_bps` | 8000 | up to `ltv_fresh_bps` |
| `fresh_secs` | 43200 (12 h) | below `aged_secs` |
| `aged_secs` | 259200 (72 h) | up to `pause_secs` |
| `pause_secs` | 345600 (96 h) | from `aged_secs` to 7 days |
| `max_deviation_bps` | 50 | 25 to 100 |
| `accrual_rate_per_day` | 800 | 0 to 2000 (0.02% a day) |
| `accrual_cap_secs` | 604800 (7 days) | up to 14 days |
| `oracle_max_age_secs` | 43200 (12 h) | 1 h to 48 h |
| `oracle_range_bps` | 500 | from `max_deviation_bps` to 500 |
| `min_oracles` | 2 | 2 to 10, or 1 [with tighter bounds](#one-source) |
| `max_nav_jump_bps` | 100 | 10 to 200 |
| `min_report_gap_secs` | 3600 (1 h) | 3600 to 86400 |

### One source

> On testnet since 2026-12-31 ([release.md](release.md#the-second-deployment)). The app's own bond has three sources, and its rules ask for two.

A set with `min_oracles` of 1 is accepted only with exactly one source in the list and inside these bounds, on top of the table above. A set past any of them is `InvalidParams`, for the constructor too. The reasons, and what it does not defend against: [parameters.md](parameters.md#a-bond-with-one-price-feed).

| Parameter | To deploy with | Accepted with one source |
|---|---:|---|
| `ltv_fresh_bps` | 7000 | up to 7000 |
| `ltv_aged_bps` | 6000 | up to `ltv_fresh_bps` |
| `pause_secs` | 345600 (96 h) | up to 96 h |
| `max_deviation_bps` | 50 | 25 to 50 |
| `oracle_max_age_secs` | 43200 (12 h) | 1 h to 24 h |
| `max_nav_jump_bps` | 50 | 10 to 50 |

The formulas are the same: with one reading, the median and the newest are that one. `price/src/test/one_feed.rs`.

### The list

The oracle list holds from `min_oracles` to 10 deployed Wasm contracts, without repeats, and `min_oracles` is more than half of them: a minority that agrees with a false official value never becomes the market. A repeated oracle would count twice towards `min_oracles`. An address that is not a contract is refused because calling one fails the whole transaction, even through a `try_` call.

## Error codes

| Code | Name | When |
|---:|---|---|
| 1 | `NotAuthorized` | Reserved. A missing signature is refused by the network itself with an authorization error. |
| 5 | `StalePrice` | Reserved for callers that see a limit of 0. |
| 6 | `PriceDeviation` | The accrual price is too far from the median, or from the newest reading |
| 7 | `NotEnoughOracles` | Fewer valid readings than `min_oracles` |
| 18 | `InvalidReport` | Value not positive or above 10^18, time in the future or not after the last one, or more than `max_nav_jump_bps` away from a value of the last 24 hours |
| 19 | `ReportTooSoon` | Less than `min_report_gap_secs` after the last report, by its time or by its arrival |
| 20 | `NothingPending` | Cancelling or accepting a change that is not waiting |
| 21 | `TooEarly` | Accepting to be the admin before the five days have passed |
| 22 | `ReporterSuspended` | A report while the admin has stopped the reporter |
| 100 | `InvalidParams` | Parameters inconsistent or out of bounds |
| 101 | `InvalidOracles` | Oracle list too long, shorter than `min_oracles`, twice as long or more, repeated, or naming something that is not a Wasm contract |

The 10^18 ceiling (100 billion dollars per bond) keeps the arithmetic from overflowing. It is the one report check that `lib/potosi` does not have.

## What is not covered

- **A real yield below the accrual rate.** The accrual price would then run ahead of the real value until the next report. With the rate used until 2026-12-24, 0.0001000 a day, this is what happened with USTRY for most of 2026. With 0.0000800 it still does in months when the official value falls ([accrual.md](accrual.md)). The admin must propose a lower `accrual_rate_per_day` five days ahead.
- **A dishonest or compromised reporter.** It can move the value by 1% every 24 hours. It takes no bonds with that: a value the oracles contradict sets no price, and inside the band sales use the lower number, and redemptions the highest of thirty days ([S-14](security.md#s-14)). It can stop everything that needs a price, `redeem` included, until it is suspended and a new reporter brings the value back.
- **A dishonest majority of oracles.** They can lower the mint price or raise the redeem price by up to 0.50%, or block both.
- **An oracle that burns the transaction's resources.** Running out of budget cannot be caught, so such an oracle blocks `oracle_median()`, `mint_price()` and `redeem_price()` until the admin has replaced it, five days later.
- **A real official move above 1% in 24 hours.** It is followed at 1% a day, and above 2% a day never.
- **Upgrading the code.** There is no function for it.
- **A lost admin key.** Nobody else can propose anything: the rules stay as they are for good.
- **Several asset names.** All oracles are asked about the same asset identifier.

## On testnet

The contract runs on Stellar testnet against three stand-in oracles
(`contracts/test-oracle`); it reads no real one. The official value is copied
from a real bond, USTRY, by our own script. IDs are in
`deployments/testnet.json`, transactions in [evidence.md](evidence.md).

```
scripts/deploy-price.sh                     # fresh oracles and price contract. Fails while the admin needs two signatures (docs/running.md)
node scripts/report-nav.ts                  # one round: copy the real value if newer, refresh the oracles
node scripts/report-nav.ts --every 30       # repeat every 30 minutes
node scripts/report-nav.ts --weekend        # publish nothing, keep the oracles fresh
node scripts/report-nav.ts --simulated      # publish an invented value, for demos without mainnet
node scripts/report-nav.ts --check          # send nothing: is testnet's value a real one?
```

### The reporter

Each round reads USTRY's newest official value from RedStone's feed on Stellar
mainnet, with one simulated call: no key, no transaction. It cuts the feed's 8
decimals to 7, then does one of these on testnet and logs it on one line:

| The real value | What the round does |
|---|---|
| Newer than testnet's, by its own time | `report_nav` with that value and that time |
| Not newer | Reports nothing |
| Dated after testnet's latest ledger | Reports nothing; the contract would refuse it |
| Within an hour of the last report | Reports nothing. The next round, or the next value, will do. |
| More than `max_nav_jump_bps` away from testnet's value, or from one of the last 24 hours | Reports nothing and fails. The contract refuses the step, and going there in smaller ones would publish values that never existed. The admin decides |
| Could not be read | Reports nothing. Fails only if testnet's value is over 72 hours old: one missed read costs nothing, because the feed writes about every 12 hours and the next round tries again. At 72 hours the mint limit is at its lowest and there is a day left before minting pauses |

Then it sets the three stand-in oracles around the **real** value, because
sources that repeat a false report confirm it ([S-16](security.md#s-16)), and
leaves them as they are when the real value could not be read. For contracts
without the mark `"release"` in `deployments/testnet.json` it still sets them
around the value testnet holds. Their readings expire after 12 hours, so
`--every` only accepts less than 720 minutes. A failed round stops the script
with a non-zero exit code.

- **Accrual** counts from the feed's time, not from when the report arrived, so
  a late report loses nothing.
- **The mint limit** dips below 90% for a while. The feed's values are a little
  over 12 hours apart, 21 at most so far, and the limit starts to fall at 12:
  after 13 hours it is 89.83%, after 21 hours 88.50%.
- **The switch from invented values** lowers the price by about 0.04% once: the
  last invented value was 1.0850814 and the real one is about 1.0847. A holder's
  bonds are worth that much less, well inside the 2% between the largest loan and
  the close line. The contract takes it as one ordinary report.
- **`--simulated`** adds an invented 0.0001150 per day to the last value and
  dates it now. The real value then waits until the feed has a newer one.

The web app runs the same round when a visitor arrives and the readings are over an
hour old: [running.md](running.md#prices-that-refresh-themselves). There a failed
report does not stop the refresh of the sources.

Node prints a `MODULE_TYPELESS_PACKAGE_JSON` warning when it runs the script.
It is harmless.

### The deployed Wasm

The contract on testnet runs the Wasm `0f6948f3…041e`, which the current source
builds with Rust 1.99.1 and `stellar` CLI 26.1.0 (`pnpm wasm:hashes`). `pnpm
proof` checks that the deployed hash is the recorded one (`price-wasm`).

The first price contract, `CC7XWBQG…`, ran commit
`3d6ac20`, without the report limits. It is listed under `superseded` in
`deployments/testnet.json`. The second, `CAMZWJNX…`, ran commit `b718d8e`, without
the delay and the memory: [release.md](release.md#the-contracts-before). A vault cannot be pointed at another price
contract, so replacing one takes a new price contract, PTSI, vault and pools.

### Real feeds checked (December 2026)

No documented testnet feed for a tokenized US Treasury bond such as USTRY was
found, so the contract reads none. The reporter reads USTRY's mainnet feed
instead.

- [Stellar's oracle provider list](https://developers.stellar.org/docs/data/oracles/oracle-providers)
  mentions USTRY among RedStone's feeds on mainnet. Its testnet adapter entry
  lists BTC, ETH, XLM, USDC, PYUSD and SolvBTC.
- Reflector: `assets()` on the three testnet contracts in that list returned
  crypto symbols, fiat and gold symbols, and nine token addresses. None of the
  symbols is a treasury bond. The nine addresses no longer resolve to a
  contract, so their assets could not be identified.
- Chainlink's [testnet feed list](https://docs.chain.link/files/json/feeds-stellar-testnet.json)
  has crypto pairs, a gold reference rate and one fund value (`USPC NAV`), no
  treasury bond. Its Stellar proxy is also
  [not SEP-40 compatible](https://developers.stellar.org/docs/data/oracles/oracle-providers),
  so reading it would need an adapter.

## Build and test

```
cd contracts/price
cargo test                # one test compiles the contract to Wasm and repeats the malformed-oracle check on it
stellar contract build
```

`soroban-sdk` is pinned to 29.0.1. Version 30, the one listed for the current network protocol, only builds with `stellar` CLI 30 or newer.
