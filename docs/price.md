# Price contract

`contracts/price` computes the price at which PTSI can be minted against a tokenized Treasury bond, and how much can be minted.

A Treasury bond's official value (NAV) rises a little every day in a nearly predictable way. Between two official values the contract adds a deliberately slow accrual, checks the result against several oracles, and uses the lower number. As the official value ages, the mint limit falls until minting pauses.

Prices are dollars per bond with 7 decimals. The formulas give the same integers as `lib/potosi/pricing.ts`.

## Functions

| Function | Who | Result |
|---|---|---|
| `report_nav(nav, timestamp)` | reporter | Records an official value, within the [report limits](#report-limits) |
| `nav_accrued()` | anyone | Official value plus accrual |
| `oracle_median()` | anyone | Median of the valid oracle readings |
| `mint_price()` | anyone | The lower of the two |
| `staleness_secs()` | anyone | Age of the last official value |
| `max_ltv_bps()` | anyone | Mint limit in basis points, 0 when paused |
| `set_params(params)` | admin | Replaces all parameters |
| `set_reporter(reporter)` | admin | Replaces the reporter |
| `set_oracles(oracles, asset)` | admin | Replaces the oracle list and the asset they are asked about |
| `recent_values()` | anyone | The values a new report is compared with, and when each came into force |
| `admin()`, `reporter()`, `params()`, `oracles()`, `asset()`, `last_report()` | anyone | Current configuration and last official value |

The constructor takes `admin, reporter, params, oracles, asset, nav, timestamp`. It requires a first official value, so the contract never exists without one.

Events: `nav_reported`, `params_changed`, `reporter_changed`, `oracles_changed`. The constructor emits none.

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

**Mint limit**

| Age of the official value | Limit |
|---|---|
| up to 12 h | 9000 |
| 12 h to 72 h | `9000 - ceil(1000 * (age - 12 h) / 60 h)` |
| 72 h to 96 h, included | 8000 |
| older than 96 h | 0 |

`docs/price-week.md` shows a simulated week hour by hour.

## Report limits

**The contract on testnet does not have these limits yet**, except the 1% step from the last value ([below](#the-deployed-wasm-is-not-the-current-source)).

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

**After a real move above 1%** the admin raises `max_nav_jump_bps`, and must leave it raised for 24 hours: until then the value from before the move still counts. The same applies when a wrong value has to be corrected by more than 1%.

## Why this is conservative

- While the bond's real yield stays above the accrual rate, about 2.92% a year, and its official value does not fall, the price stays at or below the real value, give or take one unit of rounding. **A real bond does not always meet those conditions:** USTRY grew faster than the rate on average over its on-chain history, but its official value sometimes fell. Replayed over that history, the accrual price was above the next official value in 82 of 643 updates, by at most 1.816 basis points. The measurement is in [accrual.md](accrual.md).
- Accrual rounds down and stops after 7 days without a report.
- Oracles can lower the mint price or block minting. They can never raise it above the accrual price.
- Every rounding and tie goes to the lower value.
- With too few oracles, or a wide disagreement, there is no price rather than a guess.
- `nav_accrued()` and `max_ltv_bps()` do not call any oracle, so an oracle outage cannot affect them.

## Parameters

Reasons for the values are in `docs/parameters.md`. The contract has no built-in defaults: they are passed to the constructor.

| Parameter | Default | Accepted |
|---|---:|---|
| `ltv_fresh_bps` | 9000 | up to 10000 |
| `ltv_aged_bps` | 8000 | up to `ltv_fresh_bps` |
| `fresh_secs` | 43200 (12 h) | below `aged_secs` |
| `aged_secs` | 259200 (72 h) | up to `pause_secs` |
| `pause_secs` | 345600 (96 h) | from `aged_secs` |
| `max_deviation_bps` | 50 | up to 10000 |
| `accrual_rate_per_day` | 800 | 0 to 10000 (0.1% a day) |
| `accrual_cap_secs` | 604800 (7 days) | up to 365 days |
| `oracle_max_age_secs` | 7200 (2 h) | any |
| `oracle_range_bps` | 500 | up to 10000 |
| `min_oracles` | 2 | 1 to 10 |
| `max_nav_jump_bps` | 100 | up to 10000 |
| `min_report_gap_secs` | 3600 (1 h) | 3600 to 86400 |

The oracle list holds at most 10 deployed Wasm contracts without repeats. A repeated oracle would count twice towards `min_oracles`. An address that is not a contract is refused because calling one fails the whole transaction, even through a `try_` call.

## Error codes

| Code | Name | When |
|---:|---|---|
| 1 | `NotAuthorized` | Reserved. A missing signature is refused by the network itself with an authorization error. |
| 5 | `StalePrice` | Reserved for callers that see a limit of 0. |
| 6 | `PriceDeviation` | Accrual price and median are too far apart |
| 7 | `NotEnoughOracles` | Fewer valid readings than `min_oracles` |
| 18 | `InvalidReport` | Value not positive or above 10^18, time in the future or not after the last one, or more than `max_nav_jump_bps` away from a value of the last 24 hours |
| 19 | `ReportTooSoon` | Less than `min_report_gap_secs` after the last report, by its time or by its arrival |
| 100 | `InvalidParams` | Parameters inconsistent or out of bounds |
| 101 | `InvalidOracles` | Oracle list too long, repeated, or naming something that is not a Wasm contract |

The 10^18 ceiling (100 billion dollars per bond) keeps the arithmetic from overflowing. It is the one report check that `lib/potosi` does not have.

## What is not covered

- **A real yield below the accrual rate.** The accrual price would then run ahead of the real value until the next report. With the rate used until 2026-12-24, 0.0001000 a day, this is what happened with USTRY for most of 2026. With 0.0000800 it still does in months when the official value falls ([accrual.md](accrual.md)). The admin must lower `accrual_rate_per_day` first; `scripts/set-price-params.sh` does it on testnet.
- **A dishonest or compromised reporter, slowly.** It can move the value by 1% every 24 hours. Oracles more than 0.50% away then block minting, but redemptions use `nav_accrued()` alone and follow it. The admin has to notice and replace the reporter. The contract on testnet has no limit on how many reports arrive ([S-1](security.md#s-1)).
- **A dishonest majority of oracles.** They can lower the mint price by up to 0.50% or block minting.
- **An oracle that burns the transaction's resources.** Running out of budget cannot be caught, so such an oracle blocks `oracle_median()` and `mint_price()` until the admin removes it.
- **A real official move above 1% in 24 hours.** It is rejected until the admin raises `max_nav_jump_bps`.
- **Changing the admin or upgrading the code.** There is no function for either.
- **Several asset names.** All oracles are asked about the same asset identifier.

## On testnet

The contract runs on Stellar testnet against three stand-in oracles
(`contracts/test-oracle`); it reads no real one. The official value is copied
from a real bond, USTRY, by our own script. IDs are in
`deployments/testnet.json`, transactions in [evidence.md](evidence.md).

```
scripts/deploy-price.sh                     # fresh oracles and price contract
scripts/set-price-params.sh                 # show the change of accrual rate and report gap; --send makes it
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
| Within an hour of the last report | Reports nothing. The next round, or the next value, will do. The contract on testnet has no such rule, so the script skips it there |
| More than `max_nav_jump_bps` away from testnet's value, or from one of the last 24 hours | Reports nothing and fails. The contract refuses the step, and going there in smaller ones would publish values that never existed. The admin decides |
| Could not be read | Reports nothing. Fails only if testnet's value is over 72 hours old: one missed read costs nothing, because the feed writes about every 12 hours and the next round tries again. At 72 hours the mint limit is at its lowest and there is a day left before minting pauses |

Then it sets the three stand-in oracles around the official value testnet
holds, whatever happened above. Their readings expire after 2 hours, so
`--every` only accepts less than 120 minutes. A failed round stops the script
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

Node prints a `MODULE_TYPELESS_PACKAGE_JSON` warning when it runs the script.
It is harmless.

### The deployed Wasm is not the current source

The contract on testnet runs the Wasm `e1ce1fbe…fcdc`. It was built from commit
`3d6ac20`: building that commit again, with Rust 1.99.1 and `stellar` CLI
26.1.0, gives the same hash. The current source gives `2be3820b…5d00`.

- **The report limits.** The deployed contract only compares a report with the
  last value, and takes any number of them. So [S-1](security.md#s-1) is still
  open on testnet. It has no `min_report_gap_secs`, no `recent_values()` and no
  code 19.
- **Storage.** Commit `90f4a02` changed how a write extends the contract's
  storage. The deployed contract extends it to the network's maximum; the
  current source, to about 30 days and only when less than about 7 remain.
- Prices, the mint limit and permissions are the same.
- **Why it was not redeployed.** The vault takes its price contract when it is
  created and has no function to change it. A new price contract would need a
  new vault, and every position and pool would have to move.
- **What a new deployment takes.** `scripts/deploy-price.sh --fresh`, then
  `scripts/deploy-vault.sh --fresh`, then the pools. The parameters need
  `min_report_gap_secs`. The first real value is accepted once it is dated, and
  arrives, an hour after the deployment. `docs/claims.json` and `DEPLOYED_FROM`
  in `scripts/lib/wasm-hashes.ts` have to follow.

`pnpm proof` checks that the deployed hash is the recorded one (`price-wasm`),
not that the current source builds it.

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
