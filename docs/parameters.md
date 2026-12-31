# Parameters

Values the mock (`lib/potosi/params.ts`) and the contracts share. Amounts and prices use 7 decimals.

> This page describes the release `delays-and-bounds`, which testnet runs since 2026-12-30, with the two changes [deployed on 2026-12-31](release.md#the-second-deployment). [release.md](release.md) lists every difference with the contracts before it.

| Parameter | Value | Why |
|---|---|---|
| Mint limit, official price up to 12 h old | 90% | A Treasury bond moves little in a day; 10% covers it many times over. |
| Mint limit, 12 h to 72 h | Straight line from 90% to 80%, rounded down to the basis point | The longer without an official price, the more could have changed. |
| Mint limit, 72 h to 96 h | 80% | Covers a normal weekend plus a holiday. |
| Older than 96 h | New minting paused | Past a long weekend the data is not trusted for new debt. Repay and `exit` stay on, and so does redeem while the oracles agree. |
| Fee for selling to the vault | 0.20% | |
| Redemption fee | 0.10% | |
| Max gap between accrual price and oracle median, and between it and the newest reading | 0.50% of the accrual price | Above it, no minting, no sales, no redemptions and no closing. The real market price was never more than 0.47% away ([freshness.md](freshness.md)). |
| Accrual rate | 0.0000800 per day (about 2.92% a year), simple, rounded down | Below the 0.0000827 per day that a real bond, USTRY, grew on average from May to December 2026. The accrual price still ran ahead of its next official value in 82 of 643 updates, by at most 1.816 basis points, mostly after a repeated value or a fall ([accrual.md](accrual.md)). It was 0.0001000 until 2026-12-24, which was faster than that bond. |
| Memory of the official value | 30 days | A bond is given at the highest of them and taken at the lowest ([price.md](price.md#thirty-days-of-memory)). Enough to notice a stolen reporter key within twelve days, replace it and walk the value back. A constant of the code. |
| Price of `exit` | 0.50% over the highest official value of thirty days | The most the market may be above the official value, so it is never cheaper than `redeem`. |
| Accrual cap | 7 days | Accrual stops growing if the issuer goes silent. |
| Oracle reading max age | 12 h | Older readings are dropped. It is the shortest of the limits compared that would have kept dollars available 99% of the time with the two real sources of USTRY: 99.791%, against 18.139% with 2 h, the value until 2026-12-30 ([freshness.md](freshness.md)). |
| Oracle range | 5% around the accrual price | Readings outside are dropped before the median. |
| Minimum valid oracles | 2 | Fewer and there is no median, so no minting. |
| Median with an even count | The lower of the two middle values for issuing PTSI, the higher for redeeming it | The conservative side of each. |
| Max move of the official price in 24 hours | 1%, up or down | Measured from every value in force during the last 24 hours, so small steps do not add up ([price.md](price.md#report-limits)). The real bond moved at most 0.015%. Larger reports are rejected. |
| Min time between official prices | 1 h | Between their own times and between their arrivals. The real bond's values usually come 12 hours apart. It also bounds how many values the contract keeps. |

## Decisions on points the brief left open

- **Selling to the vault** is priced like minting, at the lower of the accrual price and the oracles, under the same checks, because it issues PTSI.
- **Redemption** is paid from the reserve. When the reserve cannot cover an amount, `redeem_from` lets the caller name a position, which must owe more than 80% of its collateral's value (`redeem_from_min_ltv_bps = 8000`). A contract cannot search every position for the least covered one, so the caller names it and the contract checks it.
- **Redemption** is priced at the higher of the oracles and the official value, the highest of thirty days, and refused when they disagree by more than 0.50% or too few answer. Until 2026-12-30 it used the accrual price alone and was always available, which let whoever held the reporter's key move that price and drain the reserve ([S-14](security.md#s-14)). Giving dollars back (`repay`), taking out bonds that owe nothing, `settle` and `exit` need no oracle.
- **Withdrawing** with debt outstanding needs a valid price and limit; with no debt it always works.
- **Repaying more than is owed** is rejected rather than trimmed.
- **A frozen position** cannot deposit, mint, pay, sell or withdraw. It can repay.
- **Agent permission**: the agent key can move the owner's wallet bonds into the owner's vault and burn the owner's wallet PTSI against the owner's debt, each up to a signed total and until an expiry. It can never move value out.

## Bounds no key can pass

They are constants of the code. The constructor and every proposed change are checked against them, so the worst that a stolen admin key can propose is inside them, five days later.

| Price contract | Accepted | Why |
|---|---|---|
| Borrowing limit, `ltv_fresh_bps` and `ltv_aged_bps` | up to 90% | The vault accepts no close line under 90%, so no loan is born over the line. |
| Pause, `pause_secs` | up to 7 days | Longer than any holiday weekend. After that, new debt would rest on a price nobody confirmed for a week. |
| Band around the official value, `max_deviation_bps` | 0.25% to 1% | The upper bound is the most a source can move a price. Under the lower one honest sources would stop the vault: the real market price was up to 0.47% away. |
| Range of a reading, `oracle_range_bps` | from the band to 5% | Wider would let one wild reading take part in the median. Narrower than the band would drop readings that agree. |
| Age of a reading, `oracle_max_age_secs` | 1 h to 48 h | Four times the time between two values of the real feed. Under an hour, sources that write every hour would never count. |
| Sources, `min_oracles` | 1 to 10, and more than half of the list | A minority never sets a price. With 1 the list holds exactly one source, and the [tighter bounds of one feed](#a-bond-with-one-price-feed) apply. |
| Official value in 24 h, `max_nav_jump_bps` | 0.1% to 2% | The real bond moved at most 0.015%. The upper bound leaves room for a real fall; the lower one keeps a mistake from fixing the value. |
| Accrual, `accrual_rate_per_day` | 0 to 0.02% a day | 7.3% a year, 2.5 times the default. It lets the price follow higher interest rates and nothing else. |
| Accrual without a report, `accrual_cap_secs` | up to 14 days | With the highest rate it adds at most 0.28%, inside the default band. |
| Time between reports, `min_report_gap_secs` | 1 h to 24 h | An hour bounds the storage. More than a day would leave the value to age. |

| Vault, fixed at deployment | Accepted | Why |
|---|---|---|
| Fees, `sell_fee_bps` and `redeem_fee_bps` | up to 1% | A higher one would be a way to keep what people bring. |
| Line of `redeem_from` | 80% to 100% | `redeem_from` never reaches whoever borrows 80% or less. `exit` can reach a loan a little under the line ([vault.md](vault.md#redeeming-from-a-position)). |
| Close line, `close_ltv_bps` | from 90%, with room for the bonus | Not under the highest borrowing limit the price contract accepts. |
| Close bonus | up to 5% | It is paid out of the bonds of whoever is closed. |
| Close delay | 1 to 7 days | At least a day to react. At most a week, because a loan over the line can go on losing cover. |

Tests: `price/src/test/bounds.rs`, which draws random sets, and `vault/src/test/views.rs`.

## A bond with one price feed

> The price contract on testnet accepts such a set since 2026-12-31 ([release.md](release.md#the-second-deployment)). The app's own bond has three sources, and its rules ask for two.

**The decision.** A bond that only one feed on its network quotes may be lent against, with the official value and that feed, for less and under tighter bounds. Before, it could not be at all: the largest bond that the vault could hold has one feed ([market.md](market.md#ring-2-the-same-network)).

It is not a switch. A set of rules with `min_oracles` of 1 is valid only inside these bounds, on top of [those of every set](#bounds-no-key-can-pass), and a set with 2 or more is checked as before. So the vault, the app and the layout of the parameters do not change, and nobody can have one feed with the limits of two.

| Price contract, with one source | Two sources or more | One source | Why this number |
|---|---|---|---|
| Borrowing limit, `ltv_fresh_bps` | up to 90% | **up to 70%** | With one feed, one failure can hide a fall, and then only the margin of each loan is left. At 70% the bonds cover the loan until they lose 30%, instead of 10%. |
| Official value in 24 h, `max_nav_jump_bps` | 0.1% to 2% | **0.1% to 0.5%** | Whoever holds the reporter's key and the feed can walk the price up. From 70%, at 0.5% a day, the 72nd day is the first on which a new loan is worth more than its bonds. With the defaults of two feeds, 90% and 1%, it is the 11th. The real bond moved at most 0.015% in a day. |
| Band around the official value, `max_deviation_bps` | 0.25% to 1% | **0.25% to 0.5%** | It is the most the feed can move a price alone. Under 0.5% an honest market price would sometimes stop the vault: the real one was up to 0.47% away ([freshness.md](freshness.md)). |
| Age of a reading, `oracle_max_age_secs` | 1 h to 48 h | **1 h to 24 h** | No newer reading of another source contradicts an old one. A feed that writes every 12 hours still has room for one that comes late. |
| Pause, `pause_secs` | up to 7 days | **up to 96 h** | A long weekend, and not a week, on two numbers instead of three. |

The set to deploy with, `ONE_FEED_PARAMS` in `lib/potosi/params.ts`: 70% while the official value is fresh, falling to 60%, a band of 0.50%, 0.5% a day, readings up to 12 hours old, and the pause at 96 hours. Everything else is the default.

**What it defends against.**

- **The feed lies or is pushed.** A price over the official value is not used, and one more than 0.50% away stops everything that needs a price. So a feed alone lowers a loan, or raises a redemption, by 0.50% at most.
- **The reporter lies.** One step past the band contradicts the feed, and there is no price.
- **Both stop just before a fall.** New loans go on for as long as the reading counts, 12 hours, and the bonds cover them until they have lost 30%.
- **A stolen admin key.** It cannot take a bond from two feeds to one and keep the limit of two. It can propose one feed, inside these bounds, five days later. That gives it nothing new: it could already propose two sources of its own.

**What it does not.**

- **A reporter and a feed that are the same number.** The contract cannot tell. If the reporter copies the value from the feed, nothing checks anything. The official value has to come from the issuer by another way, and the feed should be a market price. A feed that repeats the issuer's value only catches a false report.
- **Both keys in the same hands, for sales.** The lower limit protects loans. `sell` pays the whole price less 0.20%, so a value walked up for days is paid in full, up to the vault's total cap.
- **The feed going silent.** There is no second one: with the only reading too old, nothing that needs a price works, closing included. `repay`, taking out bonds that owe nothing, `settle` and `exit` do.
- **Redeeming when the reserve is empty.** `redeem_from` and `exit` with a target need a position over 80%, and none is born over 70%. Whoever holds only PTSI then waits for the reserve, or for somebody who has to repay. Each bond has its own vault and its own PTSI, so this stays with that bond.
- **The bond itself.** Whether its issuer pays, and who may hold it, is not in any price.

Tests: `price/src/test/one_feed.rs` and `price/src/test/bounds.rs`; with the vault, `vault/src/test/one_feed.rs`.

## The delay

**Five days** pass between the announcement of a change of rules, reporter, sources or admin and its effect. It is a constant, `CHANGE_DELAY_SECS`.

- **Four days to leave.** Leaving is one transaction, or two with a loan: `repay`, which needs no price, and `withdraw`. Whoever has only PTSI calls `exit`, which needs no price source either, but does need bonds in the reserve or a loan above 80%. The slow part is getting the dollars back when they were spent. Four days hold a long weekend, Friday evening to Tuesday, when a bank or an exchange may not deliver.
- **One day to notice.** The change is an event, `rules_proposed` or `admin_proposed`, and `pending_rules()` and `pending_admin()` give it at any time. The moment it comes into force emits nothing, because nobody calls the contract then, so the date is in the proposal. Whoever looks once a day sees it with four days left.
- **It also slows down whoever repairs something.** A stolen reporter key, or a source that broke, is replaced only after the same five days. A stolen key can at least be stopped at once, with `suspend_reporter()`.

Some values are invented and are listed in [simulated.md](simulated.md): the starting official price, 1.0850000; the bond's yield, 0.0001150 per day; and the issuer's calendar, business days at 21:00 UTC. The mock uses all three. The yield is also used by contract tests, by the week in [price-week.md](price-week.md) and by `report-nav.ts --simulated`. It is faster than the accrual rate and than what USTRY did, so a test that uses it says nothing about a real bond: that is measured in [accrual.md](accrual.md).
