# Security

What can go wrong in Potosí, what stops it, what does not, and how to check each statement. It runs on Stellar testnet with a test bond that holds no value. **Nobody outside the project has audited the contracts.**

> Testnet runs what this page describes, the release `delays-and-bounds`, since 2026-12-30, with the two changes [deployed on 2026-12-31](release.md#the-second-deployment). The contracts before still exist, and keep the findings marked with the date of a later deployment: [release.md](release.md#for-holders-of-the-old-vault) says how to leave them.

- [Who can do what](#who-can-do-what)
- [Not defended, and accepted](#not-defended-and-accepted)
- [Keys on the hosted site](#keys-on-the-hosted-site)
- [Open findings](#open-findings)
- [Reviewed from outside](#reviewed-from-outside)
- [Whose freeze counts](#whose-freeze-counts)
- [Invariants and the tests that check them](#invariants-and-the-tests-that-check-them)
- [Fuzzing](#fuzzing)
- [Found and fixed](#found-and-fixed)
- [Reproducible builds](#reproducible-builds)

Test names are `path::test_name`, with paths from `contracts/`. A unit test fails if one of them does not exist (`tests/unit/security-doc.test.ts`).

## Who can do what

| Who | What they could gain | What stops it | What is left |
|---|---|---|---|
| **Holder** | PTSI above the limit; somebody else's collateral; a profit from rounding | The borrowing limit on every `mint`, `pay` and `withdraw`; the signature of the user on each; every division rounds against whoever is paid | A loss of the reserve when the bond really falls after a sale |
| **Helper (agent)** | The user's bonds or PTSI | It can only call `agent_topup` and `agent_repay`, for the user who named it, within limits per operation, per day and in time. Neither pays anybody | A stolen key can lock the user's free bonds as collateral and spend their PTSI on their own debt, within the limits. A UTC day's limit can be used just before midnight and again just after |
| **Anyone** | Bonds of a position, by `close`, `redeem_from` or `exit`; a loss moved to somebody else, by `sync_freeze` | `close` needs the position over 92% now and a report at least 24 hours old. `redeem_from` needs an empty reserve and a target above 80%, and cancels debt of the same value. `exit` measures that 80% at the lowest official value of thirty days, so it reaches a loan a little under it. `sync_freeze` books a loss only on a holder the issuer has frozen | [S-2](#s-2), and any frozen holder can be made to pay for a clawback |
| **Price reporter** | Cheap bonds, by reporting a low value | The value moves by at most 1% in 24 hours, with an hour between reports. Oracles more than 0.5% away stop everything that needs a price. Bonds are never given for less than the highest value of thirty days | No bonds for thirty days; then `exit` gets cheaper by 1% a day until somebody acts ([S-14](#s-14)). It can stop everything but `repay`, `exit` and withdrawing what owes nothing, until it is suspended and replaced; make `exit` dearer by up to 1% a day; and bring near closing a loan close to the line ([S-21](#s-21)) |
| **Price admin** | Bonds, by naming its own reporter and sources | Every change waits five days in sight of everybody, and stays inside [bounds](parameters.md#bounds-no-key-can-pass) | Nothing in five days. [What it can do after them](#the-price-admins-key), if nobody cancels |
| **Vault admin** | Bonds or PTSI | No function gives it either. It can pause issuance, allow exits only, write off a loss and release a position | It can choose a bad moment: a write-off before the frozen holder is synced charges everybody else |
| **Bond issuer** | Any bond, the vault's included | Nothing: that is what a regulated issuer can do. The vault stops exits until the loss is booked, so nobody runs ahead of it | The loss itself |
| **Oracle providers** | A wrong mint price | A reading more than 5% away or over 12 hours old does not count for the median, and the newest one has to agree with the official value | One source is enough to stop minting, closing and `redeem`: if it writes last and is more than 0.50% away, or uses up the CPU budget when it is asked: [S-4](#s-4). With three or more, one that is slow can hide a fall for minutes: [S-23](#s-23) |
| **Fee sponsor** | A user's funds | It signs as the payer of the fee. It cannot make the user's passkey signature | It can refuse to send. Others can use up its daily quota, and its minute, with calls that are valid: new accounts need no secret. Requests that the network's simulation refuses use up only their sender's minute. The limits are in memory, so a restart clears them, and inside the app each server instance counts for itself |
| **Front end** | A signature for something else | The wallet or passkey signs one exact call | A changed front end can ask for a different call. Only what the wallet shows warns the user |

### The price admin's key

It can propose another reporter, other sources and other parameters, or another admin. Nothing it proposes has an effect for **five days**, a constant of the code. **This protection rests on the admin being an account of several signatures:** whoever copied a single key can cancel or replace what its owner does, for as long as they like ([S-18](#s-18)). On testnet the admin needs 2 of 3 signatures since 2026-12-31, and three different people hold one key each, by the owner's word. Each proposal is an event, and `pending_rules()` and `pending_admin()` show it with the moment it takes effect. The one thing it does at once is `suspend_reporter()`, which only takes a power away.

**In those five days it takes nothing**, with the reporter's key as well (`vault/src/test/report_limits.rs::a_stolen_price_admin_key_takes_nothing_and_borrowers_can_leave`). Everybody can leave to the last second and after it: borrowers with `repay` and `withdraw`, holders of PTSI with `exit` (`vault/src/test/report_limits.rs::whoever_holds_ptsi_can_leave_while_both_keys_are_stolen`).

**After them, if nobody cancelled,** the thief's reporter and sources agree on any value, and it can move 2% a day:

- **Down:** bonds are still never given for less than the highest value of thirty days, so the first gain comes thirty days later: at most 2% of what is turned over, less the fees, for a turn of thirty days (`vault/src/test/report_limits.rs::rules_nobody_stopped_give_the_thief_one_turn_in_thirty_days`, where 5,000 bonds become 5,074). Whoever holds the value falling for longer gets bonds ever cheaper.
- **Up:** the thief sells bonds or borrows at too high a value. From the sixth day of 2% a day a loan of 90% is worth more than its bonds. The vault admin's `pause()` or `set_exit_only(true)` stops it.

**What a holder has to watch:** the events `rules_proposed` and `admin_proposed` of the price contract and `admin_proposed` of the vault, or the two getters. Look at the reporter and the addresses of the sources, not only at the numbers. A `nav_reported` more than 0.50% from the market means that `redeem` has stopped and `exit` is the way out. **Nothing is emitted when rules come into force or a suspension ends:** it happens by the clock, without a call that could emit it. Take the date from `rules_proposed` or `pending_rules()`, and ask `params()`, `oracles()`, `reporter()` and `reporter_suspended()` for what holds now.

### Tests of the signatures

- `vault/src/test/auth.rs::every_operation_needs_exactly_the_users_signature`
- `vault/src/test/auth.rs::a_payment_cannot_be_redirected`
- `vault/src/test/auth.rs::redeem_from_needs_exactly_the_callers_signature`
- `vault/src/test/auth.rs::close_needs_exactly_the_callers_signature`
- `vault/src/test/auth.rs::settle_needs_exactly_the_users_signature`
- `vault/src/test/auth.rs::only_the_admin_pauses_and_resumes`
- `vault/src/test/auth.rs::only_the_admin_switches_exit_only`
- `vault/src/test/auth.rs::only_the_admin_writes_off_and_releases`
- `vault/src/test/auth.rs::nobody_reaches_the_tokens_directly`
- `vault/src/test/agent.rs::the_agents_key_can_do_nothing_else`
- `vault/src/test/agent.rs::an_agent_cannot_act_on_another_user`
- `price/src/test/report.rs::rejects_a_report_signed_by_anyone_else`
- `price/src/test/admin.rs::only_the_admin_proposes_and_cancels`
- `ptsi/src/test.rs::nobody_else_mints_or_burns`
- `ptsi/src/test.rs::the_vault_is_set_only_once`
- `bond/src/test.rs::issuer_functions_reject_everyone_else`

## Not defended, and accepted

**Keys**

- **One account is every admin.** On testnet one account, `GCHRG75F…`, is the bond issuer, the price admin and the vault admin. It needs 2 of 3 signatures since 2026-12-31 ([S-18](#s-18)), and three different people hold one key each, on their own devices, by the owner's word. That protects against one lost or copied key, and not against two of the three agreeing. The reporter is another account, `GA6ZN5UF…`, with one key. A third, `GAW5VB2H…`, with one key too, sets all three stand-in oracles and [can do nothing else](#keys-on-the-hosted-site).
- An admin is replaced in two steps, five days apart. Whoever can sign for the admin can undo that, and on testnet it takes two of its keys ([S-18](#s-18)). No contract can be upgraded. If two of the three keys are lost while a loss is unbooked that no frozen holder can cover, exits can stay closed for good.

**Prices**

- **A wrong value that every source agrees on.** The vault has no opinion of its own about the price. On testnet the oracles are stand-ins that our script sets around the official value, so their agreement proves nothing about the real bond.
- **A real fall of more than 8%** between the close line and the closing leaves less collateral than debt. The bonus shrinks from 6.2%. While there is no price nobody can close, which is likely in a fast fall.
- **The accrual price can be above the bond's next official value.** Over USTRY's history it was in 82 of 643 updates (12.8%), by at most 1.816 basis points with no update missed and 2.254 after any silence ([accrual.md](accrual.md)).
- **A wrong value nobody corrects.** The highest and lowest values count for thirty days. A false one held longer than that becomes the price.
- **Sales have no margin** beyond a 0.2% fee. A later fall in the official value is a loss of the reserve.

**The issuer**

- It can freeze any account and take back any bond. A clawback larger than the frozen holder's collateral and the reserve becomes a shortfall, and it falls on whoever leaves last ([freeze.md](freeze.md#what-risk-remains)).
- Any holder frozen at that moment can be made to pay for a clawback caused by another: whoever is synced first pays, and anybody can choose (`vault/src/test/freeze.rs::two_clawbacks_booked_at_once_fall_on_the_first_one_synced`).

**Redemption**

- With an empty reserve and every position at 80% or below (for `exit`, as it measures it), PTSI cannot be redeemed, although the bonds exist.
- PTSI sent to a wrong address is lost.

**The deployment**

- **A new deployment left positions behind.** The vault cannot be pointed at another price contract, so deploying the fixes meant a new price contract, PTSI, vault and pools. What was locked or supplied in the earlier ones stays there.
- The vault's recorded hash is reproduced on macOS and not on Linux ([below](#reproducible-builds)).

**Accounts**

- A passkey account has one signer and no recovery. Whoever loses the passkey loses the account.
- The sponsor has not been audited. A script can use up its 500 calls a day, at up to 2 XLM each, or with 60 valid calls a minute, such as new accounts, shut the other visitors out for that minute. One network address cannot: it may have 10 of those 60 and 60 of those 500, so it takes six addresses for the minute and nine for the day. That stays possible on purpose: the day's total is what bounds the sponsor's loss. Requests that are refused have no limit in common, so from many addresses they can use up what the RPC server gives the sponsor ([entry.md](entry.md#what-the-sponsor-pays-for-and-its-limits)). Run inside the web app on serverless hosting, that cap is per instance, so the total can be higher ([entry.md](entry.md#on-the-hosted-site)).

**The web app in a browser**

- No other site can show the app in a frame, and it sends `X-Content-Type-Options` and `Referrer-Policy` (`next.config.ts`, `tests/e2e/headers.spec.ts`).
- **Open: there is no policy for scripts.** The `Content-Security-Policy` says only who may frame the app. The key of a guest account is in the browser's `localStorage`, so a script that got into the page could read it. Such a policy has to be tried with the wallets and with Pollar, which load code and open connections of their own, before it is switched on.

## Keys on the hosted site

A site that [refreshes the prices itself](running.md#prices-that-refresh-themselves) holds two testnet keys on its server. The route refuses to start if either is the key that administers the contracts. No answer or log line contains a key (`services/prices/in-app.test.ts`), and `pnpm build` fails if the built files do.

| Stolen key | What the thief can do | What the thief cannot do |
|---|---|---|
| `POTOSI_SOURCES_SECRET`, admin of the three stand-in sources | Write any price, with any time, in all three. The accrual price caps the mint price, so a higher one creates no dollars. A lower one lowers it by up to 0.50%; anything else stops `mint`, `pay`, `sell`, `withdraw` with debt and `close`. Within that 0.50% they can also bring near closing a loan that is already close to the 92% line. Spend the account's test XLM | Move the official value. Get a bond for less than its highest official value of thirty days. Change the parameters, the list of sources or the reporter. Touch the vault, PTSI or the bond |
| `POTOSI_REPORTER_SECRET`, reporter of the price contract | Move the official value by up to 1% in 24 hours, with an hour between reports. Date a value now, so that an old price passes for a new one. Spend the account's test XLM | Anything else on any contract |

With both, the sources can follow the false value, so the comparison between them stops nothing. The round trips of [S-14](#s-14) take nothing for thirty days. What is left is the way up ([S-22](#s-22)): at 1% a day, whoever sells bonds or borrows gets up to that much too many dollars. The vault admin's `pause()` stops it at once.

**What to do.** Remove both variables from the host. Then `suspend_reporter()` and the vault's `pause()` at once, and `propose_rules` with the new reporter and new sources, in force after five days. Suspend first, then propose, and cancel whatever else was waiting. Then `node scripts/report-nav.ts --recover` walks a false value back. Meanwhile holders have `repay`, `withdraw` and `exit`.

The route itself takes no input. Somebody who calls it all day makes it refresh prices that are old, which is its purpose, at most once an hour as the chain counts it, and pays for nothing else.

## Open findings

From a review of the vault and price contracts on 2026-12-24, at commit `ffdde7d`, and more on 2026-12-27 that added S-12 to S-15. S-1 and S-3 were deployed to testnet on 2026-12-24. S-11 was found on 2026-12-26, reading how a Stellar asset stores a freeze. S-16 to S-23 were found while the release was reviewed. **The contracts on testnet have every finding marked open**, S-11 excepted: their bond is not a Stellar asset. "Tested" means that a test in this repository shows it, named under the finding.

The review found no error in the arithmetic, the direction of rounding or the order of external calls, and no function without the signature it should ask for.

| | Severity | Finding | Status |
|---|---|---|---|
| [S-1](#s-1) | High; needs the reporter's or price admin's key | Quick reports lower the value without limit, and redemptions follow it | fixed and deployed |
| [S-2](#s-2) | Low; Medium before its fix | An old clock closes a position without a new 24 hours | open in one case, a relapse within three days; the rest fixed in `04e9420`, deployed on 2026-12-31 |
| [S-3](#s-3) | Medium | With issuance stopped, the last borrower cannot get the PTSI to repay | fixed and deployed |
| [S-4](#s-4) | Medium; needs control of one source | One bad oracle can stop minting and closing | open, tested. `exit` works meanwhile |
| [S-5](#s-5) | Low | If the reporter goes silent, redemptions pay too many bonds | fixed, deployed on 2026-12-30 |
| [S-6](#s-6) | Low | Bonds bought below the accrual price can be sold to the vault | fixed, deployed on 2026-12-30 |
| [S-7](#s-7) | Low | Exit-only refuses a top-up while the close clock runs | open, tested |
| [S-8](#s-8) | Low | A frozen position cannot be closed | open, documented |
| [S-9](#s-9) | Low | One party can fill the total cap | open |
| [S-10](#s-10) | Informational | Configuration that is accepted and should not be | open in one point; the rest fixed, deployed on 2026-12-30 |
| [S-11](#s-11) | Medium; only with a Stellar asset as the bond | A frozen account can lift its own freeze | open, tested and documented |
| [S-12](#s-12) | Low | A dust redemption just before a full repayment makes it fail | fixed, deployed on 2026-12-30 |
| [S-13](#s-13) | Low | A dust sale keeps the last unit of debt from being settled | open, tested |
| [S-14](#s-14) | Medium to high; needs the reporter's key | Moving the value down and back up, inside the limit, drains the reserve | fixed in `0254e87`, `ce93ffd` and `26ab150`, deployed on 2026-12-30 |
| [S-15](#s-15) | High; needs the price admin's key | Changing the price rules takes nearly every bond, a safe loan's collateral included, with no delay | fixed in `6cf2fcf` and `d9418cd`, deployed on 2026-12-30 |
| [S-16](#s-16) | High; needs the reporter's key | The app's own refresh makes the sources repeat a false official value | fixed in `d2c9c48`, in use since 2026-12-30 |
| [S-17](#s-17) | High; never deployed | The first version of this release left holders of PTSI no way out during the delay | closed before it was deployed, `ce93ffd` and `5d6ac67` |
| [S-18](#s-18) | Medium; needs an admin's key | Whoever copied an admin's key can undo its replacement | fixed on testnet on 2026-12-31 by its admin account, which needs 2 of 3 signatures. The code is the same: an admin of one key still has it |
| [S-19](#s-19) | Low; needs the reporter's key | `settle` follows a value that nothing checks | fixed in `ce93ffd`, deployed on 2026-12-30 |
| [S-20](#s-20) | Medium; not with three sources | A minority of the sources can become the market | fixed in `0254e87`, deployed on 2026-12-30 |
| [S-21](#s-21) | Low; needs the reporter's key | Two short dips close a loan near the line | open |
| [S-22](#s-22) | Medium; needs the reporter's key and most of the sources | Selling at a value raised for a moment gains, slowly | open |
| [S-23](#s-23) | Low; only with three or more sources | A slow source that writes last hides a fall until the live one writes | open, tested |

### S-1

**Quick reports lower the value without limit, and redemptions follow it. Fixed, and deployed to testnet on 2026-12-24: the price contract in [`090881d5…a8f8`](https://stellar.expert/explorer/testnet/tx/090881d56ea3d8d2aef1e4cd20f7a25c66e5961db66085dc671b90f56e16a8f8), the vault that reads it in [`02513e02…9d69`](https://stellar.expert/explorer/testnet/tx/02513e02b01bf27b7d67b3d843d06814f1def1710a2679fb2aef8ccc12859d69).**

In the first price contract, `report_nav` limits each step to 1%, but neither the number of steps nor the time between them. `redeem` and `redeem_from` use `nav_accrued()` alone, with no oracle check, and no pause stops them.

1. A position holds 1,000 bonds and owes the most it can. The reserve holds 500 bonds. The thief has 20 PTSI and the reporter's key. The oracles are honest.
2. An hour after the last report, the thief sends 459 reports, each 1% lower and dated one second later. The value goes from 1.0850000 to 0.0107691. All the times are already in the past, so there is nothing to wait for.
3. Minting stops with an error, because the oracles disagree. Redemptions do not.
4. `redeem` takes the whole reserve. Every position with debt is now far above 80%, so `redeem_from` takes the collateral too.

In the test the thief ended with 1,499 of the 1,500 bonds for 16.16 PTSI.

**The fix** ([price.md](price.md#report-limits)): an hour between reports, by their times and by their arrivals, and no value more than 1% away from any that was in force in the last 24 hours. The same attack now fails: its first report comes too soon, and after a first one that is accepted, the second is refused for 24 hours.

- `vault/src/test/report_limits.rs::a_stolen_reporter_key_cannot_drain_the_vault` and `vault/src/test/report_limits.rs::the_reports_of_the_attack_are_refused`: the attack, against the compiled price contract.
- `price/src/test/report_limits.rs::no_sequence_of_reports_moves_more_than_the_limit_in_24_hours`: random reports.
- `price/src/test/report_limits.rs::the_real_history_passes_except_repeats_within_the_hour`: the real bond's history.

**Upwards.** Many steps up gave the thief nothing directly: `mint`, `pay`, `sell`, `withdraw` with debt and `close` compare with the oracles and stop at 0.5%. But nothing protected whoever redeems. At a value twice the real one, `redeem` paid half the bonds, and the rest stayed in the reserve. Now it is refused (`vault/src/test/report_limits.rs::a_value_doubled_does_not_halve_what_a_redemption_pays`). So the limit applies both ways.

**What is left.** The limit says how far the value may be from the others of the day, not how often it may turn around. One fall of 1% is worth at most 1% of what is redeemed, but the thief can bring the value back up an hour later, sell, and start again: about 0.7% of their capital every two hours, out of the reserve. That was a finding of its own, [S-14](#s-14). A key that only goes down can take the value 9.6% lower in 10 days, unless the price admin suspends it.

### S-2

**An old clock closed a position without a new 24 hours. Fixed in `04e9420`, except for a relapse within three days, and deployed to testnet on 2026-12-31** ([release.md](release.md#the-second-deployment)). In the vaults before, a position was reported over the line and recovered, because the price rose or its owner repaid a part. Nobody called `close` while it was healthy, so the clock stayed. Weeks later it went over the line again, and the first call closed it. The owner had no day to react. Anyone could clear the clock while the position was healthy, but nothing told the owner to. How it works now: [vault.md](vault.md#closing-a-position).

- **Touching the position is enough.** Any operation that adds bonds or lowers the debt clears the clock when what is left is surely at or under the line: `vault/src/test/close.rs::a_part_of_the_debt_clears_the_clock_once_it_is_enough`, `vault/src/test/close.rs::enough_new_bonds_clear_the_clock`, `vault/src/test/close.rs::a_repayment_by_the_agent_clears_the_clock_too`, `vault/src/test/close.rs::being_redeemed_from_clears_the_clock_once_it_is_enough`. "Surely" is with 1% off the official value, the widest band the price contract accepts, so nobody can clear a clock that `close` still needs: `vault/src/test/close.rs::a_cleared_clock_is_never_one_that_close_would_start`.
- **It does not make `repay` depend on a price.** No source is asked, and a price contract that did not answer would leave the clock as it was: `vault/src/test/close.rs::the_clock_stops_without_asking_any_source`, `vault/src/test/price.rs::a_price_contract_that_does_not_answer_cannot_stop_a_repayment`.
- **A report runs out** two days after the first one: `vault/src/test/close.rs::a_report_nobody_used_stops_counting`. Weeks later, the first call only starts a new day.
- **What is left.** Nothing in the vault runs when only the price moves. So if it recovers and falls again within three days of a report, and nobody touches the position or calls `close` in between, the old report still counts: `vault/src/test/close.rs::an_unnoticed_recovery_keeps_the_clock`. Low, and [S-21](#s-21) uses it. Whoever calls `close` while the loan is healthy still resets it.
- **What it costs.** A report that nobody acts on in three days, because no source answers for example, has to be made again, which gives the owner one more day.

### S-3

**With issuance stopped, the last borrower cannot get the PTSI to repay. Fixed with a new vault function, `settle`, deployed to testnet on 2026-12-24 in [`02513e02…9d69`](https://stellar.expert/explorer/testnet/tx/02513e02b01bf27b7d67b3d843d06814f1def1710a2679fb2aef8ccc12859d69).** Redemptions can burn PTSI that was issued against somebody's debt (`surplus`), so there can be less PTSI than debt. The rest can only come from `sell` or `mint`, and a pause, the exit-only mode or old data stops both.

1. A borrower deposits 2,000 bonds and mints 500 PTSI. Somebody sells 1,000 bonds for 1,082.83 PTSI, gets 3 PTSI from the borrower and redeems 1,085. `surplus` is 2.17.
2. The borrower gathers all the PTSI that exists, 497.83, and repays. They still owe 2.17.
3. The admin turns on exit-only. `sell` answers `ExitOnly`, and withdrawing all the bonds answers `AboveLimit`.

With a valid price the borrower can withdraw all but the few bonds that cover 2.17. If the official value is also more than 96 hours old, `withdraw` with debt answers `StalePrice` and all 2,000 stay.

**The fix** is `settle` ([vault.md](vault.md#settling)): debt that no PTSI in existence can repay, `surplus - sold`, can be paid with the borrower's own locked bonds, at the price and fee of a sale. Here the 2.17 cost 2.0040081 bonds, and the rest can be withdrawn.

Two other rules were considered and rejected:

- **Cancelling the debt against `surplus` for nothing.** It breaks no invariant, but it forgives a debt: the bonds that paid for that `surplus` came out of the reserve.
- **Allowing it only when nobody else holds PTSI.** One unit sent to a lost address would block it for good. The amount that exists cannot be manipulated that way.

What it costs: `settle` has no oracle check. It uses the lowest official value of thirty days ([S-19](#s-19)). If the bond is worth less than that, the reserve takes the difference, on `surplus - sold` at most.

- `vault/src/test/settle.rs::the_last_borrower_can_leave_while_issuance_is_stopped`: the steps above, in full.
- `vault/src/test/settle.rs::only_what_no_ptsi_can_repay` and `vault/src/test/settle.rs::the_exact_price_and_the_books`: the limit and the price.
- The property test includes `settle`, in the model and in the invariants.

### S-4

**One bad oracle can stop minting and closing.** There are three ways, and only the last needs another source to be down.

**A source that is the last to write and is wrong does it too.** The newest reading has to be within 0.50% of the official value ([price.md](price.md#formulas)). Otherwise two old readings could hide a real fall behind them, and the vault would buy at the price from before it. So one source of any number that keeps writing a price too far away stops `mint`, `pay`, `sell`, `redeem`, `withdraw` with debt and `close`, and takes nothing: `price/src/test/newest.rs::two_old_readings_do_not_outvote_a_newer_one`.

**A source that uses up the CPU budget does it with both others honest.** Running out of budget cannot be caught, so a call that reads such a source fails as a whole ([price.md](price.md#what-is-not-covered)): no `mint`, `pay`, `sell`, `withdraw` with debt or `close`. Whoever does it needs to change the code or the answers of one of the three sources.

**With one feed down, a low price is enough.** With three readings, one that lies is not the median. With two, the lower one is used. If one feed is silent and another reports 4% low, inside the 5% range, `mint_price()` fails with `PriceDeviation`: no `mint`, `pay`, `sell`, `withdraw` with debt or `close`. By reporting up to 0.5% low it lowers the price by as much instead. It cannot raise it. A redemption takes the higher reading, so one that reports 4% high stops `redeem` in the same way.

- **Why medium.** It takes no bonds and gives nobody a profit, and paying back and leaving stay possible. But one source is enough, it costs nothing to keep up, and it stops closing too: while it lasts, a loan that a falling bond leaves short cannot be closed, and that loss can fall on the holders of PTSI. It ends only when the price admin acts.
- **Tests:** `vault/src/test/price.rs::one_source_that_uses_up_the_budget_stops_what_needs_a_price`, in which `repay` and `exit` work and so does withdrawing afterwards; `vault/src/test/price.rs::one_source_that_uses_up_the_budget_stops_closing`; and `vault/src/test/price.rs::with_one_source_silent_a_low_one_stops_what_needs_a_price`, for the low price.
- **Way out:** `repay` needs no price, and neither does withdrawing once nothing is owed. `redeem` reads the sources too, so it stops with the rest, and `exit` takes its place. The price admin replaces the source with `propose_rules`, in force after five days.
- **Proposed fix, for a next release:** the price contract cannot limit what a call it makes may use. Have each source's reading recorded by a transaction of its own, and compute the price from the stored readings, so that a source that fails only loses its own.

### S-5

**Fixed, and deployed to testnet on 2026-12-30.** `redeem` now charges the market when that is higher, up to 0.50%. Past that, about 65 days of silence at the bond's average growth, it is refused, and `exit` asks for 0.50% over the last official value. There the accrual has no cap in time, and the report that ends the silence does not forget it (`price/src/test/memory.rs::the_first_report_after_a_long_silence_does_not_make_leaving_cheap`), so it stays above a bond that grows at the 2.99% a year of USTRY for years.

**If the reporter went silent, redemptions paid too many bonds.** Accrual stops after 7 days, and redemptions went on at that price. After 90 days, with a bond that kept growing at its average of 0.0000827 a day, 100 PTSI bought bonds worth 100.59. The difference came out of the reserve, or of the position named in `redeem_from`. After the first 7 days there was none yet: they were worth 99.90, with the fee.

- **Test:** `vault/src/test/redeem.rs::after_a_long_silence_a_redemption_does_not_pay_too_many_bonds`.

### S-6

**Fixed in `d9418cd`, and deployed to testnet on 2026-12-30:** `sell` pays 99.8% of the mint price, the lower of the two. `vault/src/test/sell.rs` has the cases.

**Bonds bought below the accrual price could be sold to the vault.** `sell` paid 99.8% of the accrual price while the oracle median could be up to 0.5% lower. Somebody who bought at that median gained up to about 0.3% per round, until the total cap. The reserve took the loss if the median was right.

### S-7

**Exit-only refuses a top-up while the close clock runs.** A position is over the line and reported. The admin turns on exit-only. `deposit` answers `ExitOnly`, `close` works, and after 24 hours the position is closed. An owner who has bonds but no PTSI can do nothing about it. A freeze of the user stops `deposit` too, and the clock goes on, although nobody can close until it ends.

- **Test:** `vault/src/test/close.rs::exit_only_refuses_the_top_up_and_not_the_close`: the owner has as many bonds in their wallet as in the vault, and cannot add them.

### S-8

**A frozen position cannot be closed.** While the issuer has a user or the vault frozen, `close` and `redeem_from` are refused. If the bond falls meanwhile, the debt can end up worth more than the collateral, and nobody can act.

### S-9

**One party can fill the total cap.** The cap counts `debt + sold`, and the cap per account is per address, so several addresses or one large `sell` can use it all. Then nobody else can mint. It costs the fee and the bonds locked. `surplus` makes it worse: that part of the debt uses the cap although its PTSI is gone.

### S-10

**Fixed, and deployed to testnet on 2026-12-30**, but for the third point: the constructors and every proposal are checked against [bounds](parameters.md#bounds-no-key-can-pass) (`price/src/test/bounds.rs`, `vault/src/test/views.rs`).

**Configuration that is accepted and should not be.** None of these was ever set on testnet.

- The vault accepted any `close_delay_secs`, zero included, and fees of up to 100%.
- `set_oracles` accepted fewer oracles than `min_oracles`, which left no price.
- **Still so:** a new accrual rate applies to the time since the last report, not from the change on. The bounds keep the step under 0.28%, less than the fees of going in and out.
- A wrong official value can only be corrected by later reports, 1% in 24 hours, or 2% if the admin proposed that five days before.

### S-11

**A frozen account can lift its own freeze.** This concerns the real bond, not the test bond. A Stellar asset keeps the freeze of an account (`G...`) as a flag of its trustline. An account whose bonds are all in the vault has an empty trustline. The network lets it remove that trustline and open it again, and the new one is authorized, because USTRY's issuer does not require approval (`auth_required` is false). To the vault, and to anybody else, the account is then not frozen: after a `sync_freeze` it can withdraw its collateral, or avoid paying for a clawback that nobody has booked yet.

- `vault/src/test/asset.rs::a_new_trustline_lifts_the_freeze_of_an_account` shows it.
- **It also avoids a clawback already made.** The issuer freezes the account and takes its bonds back from the vault. Before anybody calls `sync_freeze`, the account removes its empty trustline. The sync then finds nobody frozen and charges nothing. Exits stop for everybody, the admin has to call `write_off_loss`, and the account opens the trustline again and withdraws all its collateral. The loss falls on whoever leaves last: in `vault/src/test/asset.rs::a_removed_trustline_avoids_a_clawback_already_made`, the only other depositor, who cannot withdraw one bond. A `sync_freeze` in time prevents it, and anybody can make that call.
- A position that already lost collateral stays frozen until the admin releases it, whatever the trustline says.
- Accounts that are contracts (`C...`), the vault and passkey accounts included, have no trustline and cannot do this.
- The issuer can still freeze the vault itself, or take the bonds back from it.

The vault could keep a stored freeze until the admin lifts it, but then every mistaken or short freeze would need the admin. That was a decision to take before anybody but the owner used a vault on mainnet. A vault is [on mainnet](mainnet-run.md) with this behaviour, with USTRY, a Stellar asset, as its bond; the decision has not changed the contracts, and others may use it at their own risk ([mainnet.md](mainnet.md#the-bond)).

### S-12

**Fixed, and deployed to testnet on 2026-12-30.** `repay` and `agent_repay` take the debt at most: asking for more pays what is owed, burns only that, and the agent's limit counts only that. `RepayExceedsDebt` is left for whoever owes nothing.

**A dust redemption just before a full repayment made it fail.** `repay(user, amount)` refused more than the debt. `redeem_from` lowers the debt of the position it names. So a redemption of a few millionths of a cent against that position, applied between the signature of a repayment of the whole debt and the repayment itself, made the signed amount too large.

- **Who, in the contracts before:** anybody who holds a little PTSI, while the position is above 80% and the reserve holds less than the redemption takes. They pay the network fee each time, ahead of every attempt.
- **Way out of those:** repay a part, enough to bring the position to 80% or below. `redeem_from` then refuses it, and the rest can be repaid.
- **Test:** `vault/src/test/redeem_from.rs::a_dust_redemption_does_not_stop_a_repayment_of_the_whole_debt`, for both functions.

### S-13

**A dust sale keeps the last unit of debt from being settled.** `settle` pays only debt that no PTSI in existence can repay. When there is no PTSI at all, somebody sells one minimum unit of bonds just before a `settle` of the whole debt. `settle` then settles the rest, and the last unit stays owed. In the contracts before, it failed with `PtsiExists`, and only `settle(debt - 1)` worked. The last unit matters: while it is owed, `withdraw` with all the bonds needs a price: if the data is too old (`StalePrice`), the whole collateral stays.

- **Who:** anybody with a bond, only when the PTSI supply is 0 or all of it is the borrower's, and while `sell` is open (no pause, no exit-only, a valid price).
- **Cost:** one minimum unit of bonds, for which they get PTSI worth about the same, and the network fees. They have to keep that PTSI.
- **Way out:** `settle`, then, once the data is fresh, withdraw all but the few millionths that cover the last unit, or sell that much, repay with the PTSI and withdraw the rest. While the data stays old, only getting the unit from whoever holds it works.
- **Proposed fix, for a next release:** let `settle` pay a remainder under a small minimum even while PTSI exists, and book it as a sale: the bonds it takes then back the PTSI that stays in circulation.
- `vault/src/test/settle.rs::a_dust_sale_leaves_one_unit_of_debt_that_holds_the_collateral` shows it.

### S-14

**A stolen reporter key drained the reserve by moving the value down and back up. Fixed in `6cf2fcf`, `d9418cd`, `0254e87`, `ce93ffd` and `26ab150`, and deployed to testnet on 2026-12-30.** In the contracts before, `sell` needs the oracles to agree with the official value and `redeem` asks nobody: it pays at the official value alone. No value is ever more than 1% away from another of the last 24 hours, so every report is accepted.

1. The value is the true one and the oracles agree. The thief sells bonds to the vault.
2. An hour after the last report, the thief reports the value divided by 1.01, and redeems all the PTSI. Each dollar now buys 1% more bonds.
3. An hour later the thief reports the true value again, and goes back to step 1.

One round took two hours and left about 0.70% of the capital. With 10,000 bonds of capital and 500 bonds of other people in the reserve, six rounds took 425.7 bonds in 12 hours.

**The fix has two parts:**

- **The market has a say.** `redeem` needs sources that agree with the official value within 0.50%, and charges the higher of the two.
- **The vault remembers.** A bond never costs less PTSI than the highest official value of the last thirty days, accrual included. `sell` and `mint` never use more than the official value of the moment, so nobody gets out what they put in, whatever the reporter **and the sources** say in between. That leaves twelve days to notice a stolen key, five to replace it and twelve to walk the value back (`vault/src/test/report_limits.rs::walking_the_value_down_for_twelve_days_does_not_make_leaving_cheap`).

The same six rounds, now:

- `vault/src/test/report_limits.rs::a_stolen_reporter_key_takes_nothing_by_going_down_and_up`: with honest sources every redemption at the bottom is refused, and the thief ends 0.30% poorer.
- `vault/src/test/report_limits.rs::a_stolen_reporter_key_takes_nothing_when_the_sources_copy_it`: with sources that repeat the false value, every round costs the thief both fees.
- `vault/src/test/report_limits.rs::a_dip_inside_the_band_takes_nothing`
- `vault/src/test/report_limits.rs::no_sequence_of_reports_and_trades_takes_anything` and `vault/src/test/report_limits.rs::no_sequence_takes_anything_in_thirty_days_even_with_every_source`: random reports, prices and trades.
- `price/src/test/memory.rs::a_bond_never_costs_less_than_it_was_worth_in_thirty_days`

**What is left for that key:**

- It can stop everything that compares prices: `mint`, `sell`, `redeem`, `close` and `withdraw` with debt. `suspend_reporter()` ends its reports at once, and a new reporter starts five days later and brings the value back, at 1% a day.
- **If nobody acts, it does get bonds in the end.** `exit` asks no source. Once the true value is forgotten, `exit` gets cheaper by 1% a day: after sixty days of walking down, a third too many bonds. The events `nav_reported` show it from the first day. Without `exit` there would be no way out while the key is stolen ([S-17](#s-17)); that is the price of it.
- It can make `exit` dearer by up to 1% a day until it is suspended, and the higher value counts for thirty days. So does an honest mistake, corrected an hour later.
- **A real fall makes redemptions dearer too.** Whoever redeems within thirty days of a fall pays the value from before it. USTRY's official value never fell more than a few basis points ([accrual.md](accrual.md)).
- `vault/src/test/report_limits.rs::a_pause_stops_the_sale_of_the_cycle_and_the_oracles_its_redemption`
- `price/src/test/report.rs::a_replaced_reporter_cannot_report_any_more`

### S-15

**A stolen price admin's key took nearly everything. Fixed in `6cf2fcf` and `d9418cd`, and deployed to testnet on 2026-12-30.** In the contracts before, `set_params` lifts the limit on reports, `set_reporter` names the thief, one `report_nav` makes a bond worth 0.0001 dollars, and redemptions pay out at that value. In the test the thief took 1,498.9995 of 1,500 bonds for 0.15005 PTSI, 1,000 of them the collateral of somebody who owed 9% of their value.

**The fix:** a delay of five days, bounds in the code, and an admin that can be replaced. What the key can still do is [above](#the-price-admins-key).

- `vault/src/test/report_limits.rs::a_stolen_price_admin_key_takes_nothing_and_borrowers_can_leave`: the same steps.
- `price/src/test/delay.rs::no_sequence_of_calls_changes_a_rule_before_the_delay` and `price/src/test/bounds.rs::no_value_outside_a_bound_is_ever_in_force`: random calls and random sets.
- **On testnet** the same account is the price admin, the vault's admin and the bond's issuer. The delay gives time to see what a thief proposes, not a way to be rid of the thief. That takes an account of several signatures, which testnet's admin is since 2026-12-31 ([S-18](#s-18)) and the [mainnet plan](mainnet.md#keys) asks for.

### S-16

**The app's own refresh made the sources repeat a false official value. Fixed in `d2c9c48`, and in use on testnet since 2026-12-30.** The stand-in sources are refreshed by a visit to the site or by a job. Both used to set them around the value the price contract held. So a thief with only the reporter's key reported a false value, waited for a visitor, and the "independent" sources agreed with it. With a redemption that only compares with the sources, S-14 took the same 425.7 bonds.

- The sources now follow the real feed on mainnet. When it cannot be read they are left to get old, which stops new dollars instead of confirming a value nobody checked (`tests/unit/price-round.test.ts`).
- The mark `"release"` in the deployment record decides it (`followOf` in `scripts/lib/report-nav.ts`), and the deploy script writes the mark. The published site follows the real feed from the moment it is published with that record.
- **They are still not independent.** One key of ours writes the three of them, from the same feed the official value is copied from.
- The memory of thirty days holds even when the sources lie ([S-14](#s-14)).
- The options `--weekend` and `--simulated` of `scripts/report-nav.ts`, for demos by hand, still use the value testnet holds.

### S-17

**The first version of this release left holders of PTSI no way out during the delay. Closed in `ce93ffd`, before any deployment.** `redeem` had been made to need the market, so one report 1% away, or one source that uses up the budget, refused it for as long as the five days last. Whoever had no debt and only PTSI could not leave.

`exit(caller, amount, target)` asks neither the sources nor anybody else. It charges the highest official value of thirty days plus the most the market may differ, 0.50%, so it is never cheaper than `redeem`. It needs a reserve, or a loan above 80%, measured at the lowest value of thirty days, to redeem from: with neither, PTSI cannot be exchanged, as [before](#not-defended-and-accepted).

- `vault/src/test/report_limits.rs::whoever_holds_ptsi_can_leave_while_both_keys_are_stolen`
- `vault/src/test/report_limits.rs::a_higher_value_does_not_leave_the_exit_without_loans`: a false rise does not close it.
- `vault/src/test/price.rs::one_source_that_uses_up_the_budget_stops_what_needs_a_price`: `exit` goes on.
- In the app it is **Emergency exit**, in **Loan** and only while the prices fail (`app/first/exit-sheet.tsx`, [app.md](app.md)). It names no `target`, so there it needs a reserve; with a `target` it is called with the `stellar` CLI. Every kind of account can use it. Guest accounts, wallets and accounts of Pollar need nothing of our fee sponsor to send it. The app's own passkey accounts send everything through the sponsor, which pays for `exit` since finding R1-3 of the [outside review](https://github.com/aleregex/potosi/issues/1).

### S-18

**Whoever copied an admin's key can undo its replacement. Fixed on testnet on 2026-12-31, by the account and not by the code.** With an admin of one key, the owner and the thief sign with the same key, so each can cancel or replace what the other proposes, for good. While somebody cancels, the thief gets nothing in force, and the owner cannot replace the reporter, the sources or the admin either. The thief needs to be missed once for five days. With one key there is no way out of this in the contract.

- **What was done:** the admin of the contracts on testnet needs 2 of 3 signatures, for contract calls and for changing its own signers, since [`7811d7a9…`](https://stellar.expert/explorer/testnet/tx/7811d7a913680d64db193bb3d451ef93a2254edaafc8207501caa5c5242a7a7a). One copied key signs nothing alone, and the other two can replace it. `pnpm admin:signers --check` reads it from the network, and `pnpm judge` checks [the record](evidence/admin-signers.json).
- **Each added key signs:** [`9744093e…`](https://stellar.expert/explorer/testnet/tx/9744093e99494b5c408511e7a8df8e88c53c26bd137dce659797505c73d940aa) carries the signatures of the admin's own key and of the second, [`f0c88088…`](https://stellar.expert/explorer/testnet/tx/f0c880885cfc89e529cb01766da2bbe4ddc2c3603d83e21510161d6f88335fe2) those of its own and of the third. Both change nothing.
- **Nothing was left waiting** from the time with one key: `pending_rules()` and `pending_admin()` of the price contract and `pending_admin()` of the vault answered nothing on 2026-12-31, after the change.
- **What it does not protect against: two of the three.** Three different people hold one key each, on their own devices: the author and two co-signers, who are not named. That is the owner's word, and nothing on the network can show who holds a key. It covers one key lost or copied. Two of the three who agree, or two keys copied, are the admin.
- **The code did not change.** Whoever deploys these contracts with an admin of one key has this finding. Use an account that needs 2 of 3 signatures from the first day: here it had one key from the deployment until the change, the same morning.
- A proposal of an admin does not expire, and rules that were waiting survive a change of admin. The new admin has to look at `pending_rules()` (`price/src/test/delay.rs::the_new_admin_can_cancel_what_the_old_one_proposed`).

### S-19

**`settle` followed a value that nothing checked. Fixed in `ce93ffd`, and deployed to testnet on 2026-12-30.** It paid a debt with bonds at the official value, without oracles. With the value 1% up, it took 1% fewer bonds, again and again while there was such a debt (`surplus - sold`). It now uses the lowest value of thirty days, which costs an honest borrower about 0.1%: `vault/src/test/report_limits.rs::a_higher_value_does_not_make_settling_cheaper`.

### S-20

**A minority of the sources could become the market. Fixed in `0254e87`, and deployed to testnet on 2026-12-30. It never applied to three sources with two needed.** Readings are dropped by their distance from the reporter's value. With five sources and two needed, a false value walked away until the honest three were out of range, and the two dishonest ones were the market, in four days. More than half of the sources must now answer: `price/src/test/admin.rs::a_price_needs_more_than_half_of_the_oracles`.

### S-21

**Two short dips close a loan near the line.** [S-2](#s-2) with the reporter's key. A loan is under the close line by less than half a percent. The thief reports a value 0.49% lower and calls `close`, which starts the clock, and reports the true value again. A day later they repeat both in one go, and the loan is closed. In a test with a line of 92%, a loan at 91.60% lost 2.5% of its debt. It reaches loans above about 91.5%, which a borrower only gets to after a real fall. A vault with a line of 90%, which its constructor accepts, would expose every loan at the limit: do not deploy one. `suspend_reporter()` stops it.

### S-22

**Selling at a value raised for a moment gains, slowly.** With the reporter's key and most of the sources, the thief reports 1% more, the sources repeat it, and they sell bonds in that second. The memory protects whoever is paid with bonds, not the vault when it buys. The value is put right at once. When the high value is forgotten, a month later, the thief redeems at the true price: about 0.7% more bonds than they sold. PTSI can also be sold in a pool the same day.

- **Bound:** 1% a day while nobody calls `pause()`, of what fits under `total_cap` and, for the bonds, of what the reserve holds.
- **What to do:** never keep both keys in one place. The hosted site has both, of stand-in sources on testnet. With real sources there is no such key.
- **Not fixed:** a daily limit on sales and new debt would bound it.

### S-23

**A slow source that writes last hides a fall until the live one writes.** The price has to agree with the newest reading, and only with that one. Take three sources: two still hold the price from before a fall, and the live one shows the fall, so nothing is sold. If one of the slow two then writes its old price again, or does it in the same second, it is the newest. It agrees, the median is old, and `sell` and `mint` work at the old price.

- **Who:** anybody with bonds who is watching. No key is needed, but they cannot choose when the slow source writes.
- **Cost:** the reserve bears it, up to the total cap. A sale is paid 0.80%, 2.88% or 10.88% too much after a fall of 1%, 3% or 10%, until the live source writes again. The one measured writes every 5 minutes.
- **Not with two sources and a minimum of two,** which is the [mainnet plan](mainnet.md): there the lower reading sets the price, or one is too far away and there are too few.
- **On testnet** the list has three sources, so this applies. They are stand-ins of ours, written one after the other by the same job.
- **Not fixed:** asking every reading of the last minutes to agree would close it, and would let one wrong source stop issuance a little more often ([S-4](#s-4)).
- **Test:** `vault/src/test/price.rs::a_slow_source_that_writes_last_hides_a_fall_until_the_live_one_writes`.

### Noted

Informational, not findings of their own:

- `sell`, `redeem`, `redeem_from` and `exit` take no minimum output: if the price or the reserve changes between signing and execution, the user gets what the new state gives.
- The constructors emit no events, so the first configuration has to be read from the contracts.
- Calls to the vault do not extend the storage of the price contract. Only a report or a change by its admin does ([vault.md](vault.md#how-long-storage-lives)).

## Reviewed from outside

Somebody outside the project read part of it and filed what they found as an issue. None of these is an audit. The titles and the places are the reviewer's words; the states are ours, except "confirmed by the reviewer", which only a comment of theirs gives. Tests are `path::name`, from the root of the repository. The severities, what each reviewer covered and how to check each answer: [review-status.md](review-status.md). `pnpm readme:figures` writes the tables from [the record](evidence/reviews.json).

<!-- figure:reviews-tables -->

### R1: dexalien

| Finding | Where | State | Commit | Test | Issue |
|---|---|---|---|---|---|
| R1-1. Twenty well-formed requests a minute shut every visitor out of the fee sponsor | `services/sponsor/handler.ts:101-104`; `docs/entry.md:157`. | confirmed by the reviewer, [in a comment](https://github.com/aleregex/potosi/issues/1#issuecomment-8265663185); before that, fixed | [`d8056a1`](https://github.com/aleregex/potosi/commit/d8056a1148251acfd9c168b874246be5279c0dc0) | `tests/unit/outside-sponsor.test.ts::ours: one address with accounts enough cannot use up the day: a visitor is served after it took all it could, minute after minute` | [#1](https://github.com/aleregex/potosi/issues/1) |
| R1-2. The app promises a day that S-2 does not give (S-2 is known; this is what it says to the borrower) | `contracts/vault/src/lib.rs:339-350` and `:615-617`; the texts in `lib/i18n/en.ts:150`, `:374-376`, `:528` and `:534`, and the same in the other languages. | confirmed by the reviewer, [in a comment](https://github.com/aleregex/potosi/issues/1#issuecomment-8262452905); before that, fixed | [`04e9420`](https://github.com/aleregex/potosi/commit/04e94209524396d09189874c52634614404bcd4f) | `contracts/vault/src/test/close.rs::outside_an_owner_who_gave_a_part_back_gets_a_new_day` | [#1](https://github.com/aleregex/potosi/issues/1) |
| R1-3. A passkey account cannot use the emergency exit | `services/sponsor/rules.ts:21-36`; the screen is `app/first/exit-sheet.tsx`. | confirmed by the reviewer, [in a comment](https://github.com/aleregex/potosi/issues/1#issuecomment-8246557380); before that, fixed | [`132e835`](https://github.com/aleregex/potosi/commit/132e835936200e1ed1aa362ee6f3b3b06472286b) | `tests/unit/outside-sponsor.test.ts::which leaves the vault` | [#1](https://github.com/aleregex/potosi/issues/1) |
| R1-4. After an unknown answer, "Try again" can send a second operation while the first can still go through | `app/first/use-send.ts:61-69`; `lib/potosi/soroban/passkey/sponsor.ts` (`submit`). | confirmed by the reviewer, [in a comment](https://github.com/aleregex/potosi/issues/1#issuecomment-8246557380); before that, fixed | [`386ee80`](https://github.com/aleregex/potosi/commit/386ee80c67b88f859e7fa8d6bc81b40cf163f81a) | `tests/unit/outside-resend.test.tsx::outside review: a second press does not send again while the first can still be applied` | [#1](https://github.com/aleregex/potosi/issues/1) |
| R1-5. Two tabs of one account can send with the same sequence number | `lib/potosi/soroban/network.ts:139` and `:341-349`. | confirmed by the reviewer, [in a comment](https://github.com/aleregex/potosi/issues/1#issuecomment-8246557380); before that, fixed | [`b082124`](https://github.com/aleregex/potosi/commit/b0821240378bed7878211bd3bf57ec8ba08f28ab) | `tests/unit/outside-two-tabs.test.ts::send one operation of an account at a time, and the second is told at once` | [#1](https://github.com/aleregex/potosi/issues/1) |
| R1-6. After a swap or an emergency exit, the account's chart stops being the account's | `lib/potosi/growth.ts:51`. | confirmed by the reviewer, [in a comment](https://github.com/aleregex/potosi/issues/1#issuecomment-8246557380); before that, fixed | [`02e049b`](https://github.com/aleregex/potosi/commit/02e049baaa038c97206f6dfba8ccef9dce861de7) | `tests/unit/outside-growth.test.ts::are followed for the owner of a loan that is closed and for whoever closes it` | [#1](https://github.com/aleregex/potosi/issues/1) |
| R1-7. A minimal loan leaves a debt the app shows as $0.00 | `app/first/get-screen.tsx:108`. | confirmed by the reviewer, [in a comment](https://github.com/aleregex/potosi/issues/1#issuecomment-8246557380); before that, fixed | [`9c2d882`](https://github.com/aleregex/potosi/commit/9c2d882a63fdef39c94203d7b1d70ec845bc8af7) | `tests/unit/outside-cents.test.tsx::outside review: money under the last decimal shown says so, and nothing else changes` | [#1](https://github.com/aleregex/potosi/issues/1) |
| R1-8. The site sends no headers against framing | `next.config.ts` has no `headers()`. | confirmed by the reviewer, [in a comment](https://github.com/aleregex/potosi/issues/1#issuecomment-8246557380); before that, fixed | [`a4bcea2`](https://github.com/aleregex/potosi/commit/a4bcea29a4cf4fe6e3054ba516aab8270e138e5f) | `tests/e2e/headers.spec.ts::a page that frames the app shows nothing of it` | [#1](https://github.com/aleregex/potosi/issues/1) |
| R1-9. A clean clone on Windows fails its own checks | there is no `.gitattributes`; paths are compared with `/` in the records of `scripts/lib` and in `tests/unit`. | confirmed by the reviewer, [in a comment](https://github.com/aleregex/potosi/issues/1#issuecomment-8262452905); before that, fixed | [`bf11921`](https://github.com/aleregex/potosi/commit/bf11921a9294565207645b883ae503040a105839) | `tests/unit/windows-names.test.ts::a folder is linked in the way that needs no special right on Windows` | [#1](https://github.com/aleregex/potosi/issues/1) |
| R1-10. `docs/security.md` says the app has no button for `exit` | `docs/security.md:345`. | confirmed by the reviewer, [in a comment](https://github.com/aleregex/potosi/issues/1#issuecomment-8246557380); before that, fixed | [`5b228a7`](https://github.com/aleregex/potosi/commit/5b228a7c3c06f36082091fd42eb839a4a9e8f5f0) | `tests/unit/security-doc.test.ts::says of the emergency exit what the app has` | [#1](https://github.com/aleregex/potosi/issues/1) |

<!-- /figure -->

## Whose freeze counts

The vault asks the bond contract `authorized(address)`, the function of the [Stellar Asset Contract](https://developers.stellar.org/docs/tokens/stellar-asset-contract) that says whether an address may use its balance. `false` means frozen. It asks about up to three addresses:

| Address | Asked in | If it is frozen |
|---|---|---|
| The vault | every function that moves bonds or issues PTSI | `VaultFrozen`. Checked first |
| The owner of the position | the same, and `redeem_from` and `close` for the position they name | `PositionFrozen`, or `TargetNotEligible` in `redeem_from` |
| Whoever calls | `redeem`, `redeem_from`, `close` | `PositionFrozen` |

**Why the vault.** It holds the bonds. If it cannot move them, a deposit could not come back and a withdrawal would fail at the transfer. `mint` and `pay` move no bonds, but they would issue PTSI against bonds nobody can reach. So everything stops except repaying.

**Why the user too.** The bonds are in the vault's name, so the asset would let a frozen user take PTSI out against them. The issuer's decision about a person has to reach that person's collateral, and a clawback is charged only to a user who is frozen.

**When there is no clear answer:**

- **An account without a trustline is not frozen.** The asset contract answers with an error, 13, instead of `true` or `false`. The vault reads that as "not frozen". Otherwise a borrower could remove the trustline and never be closed.
- **Any other error ends the call.** The vault never takes "no answer" as "not frozen". A bond without `authorized` is refused at every operation.
- **An issuer that starts requiring approval** freezes nobody who already holds the bond: each holder keeps its own flag. A new holder has none, and is `PositionFrozen` until approved. The test bond is stricter: there the requirement applies to everybody at once, and the transfer fails with `NotAuthorized`.

The tests run against a real Stellar Asset Contract with the flags of USTRY's issuer:

- `vault/src/test/asset.rs::an_account_deposits_and_mints_until_the_issuer_deauthorizes_it`, `vault/src/test/asset.rs::a_contract_deposits_and_mints_until_the_issuer_deauthorizes_it` and `vault/src/test/asset.rs::the_compiled_vault_does_the_same`
- `vault/src/test/asset.rs::a_deauthorized_vault_stops_everything_but_repaying`
- `vault/src/test/asset.rs::a_clawback_is_charged_to_the_deauthorized_user_only`
- `vault/src/test/asset.rs::requiring_approval_does_not_freeze_present_holders`
- `vault/src/test/asset.rs::an_account_without_a_trustline_is_not_frozen` and `vault/src/test/asset.rs::removing_the_trustline_does_not_stop_a_close`
- `vault/src/test/asset.rs::a_bond_without_the_function_is_refused`

## Shown on testnet

On 2026-12-27 a script deployed its own oracles, price contract, bond, PTSI and
vault, with a throwaway admin, and ran the fixes and the close line there. The
shared contracts were not touched. The code was the one before
[the release](release.md), whose own rehearsal is
[another](evidence/release-rehearsal.txt). The script used functions that the
present contracts do not have, and was removed. The run, with every transaction:
[evidence/security-demo.txt](evidence/security-demo.txt).

| What | Result |
|---|---|
| A second report a second after the last, same value or 2% lower | Refused: `ReportTooSoon` (19), twice, in simulation |
| An hour later, 2% down or 2% up | Refused: `InvalidReport` (18), in simulation |
| Then 1% down | Accepted: [`2cd76054…d00d`](https://stellar.expert/explorer/testnet/tx/2cd7605471f5409a5611f1c87676a3673d9e4d002d6a0893fbe31a0f6729d00d) |
| Another 1% down a second later | Refused: `ReportTooSoon` (19) |
| S-3: exit-only, all the PTSI repaid, 2.17 still owed | `sell` refused (`ExitOnly`), taking every bond refused (`AboveLimit`), `settle(2.17)` took 2.0040081 bonds ([`822d506c…1fd2`](https://stellar.expert/explorer/testnet/tx/822d506c022d510641b364355642c17c571173f85749e086fa0f1f7ac04c1fd2)), then the other bonds left |
| `close` on a position at the borrowing limit | Accepted, no clock started |
| The oracles fall 4%: debt at 93.75% of the bonds | `close` starts the clock ([`8eb9b095…5342`](https://stellar.expert/explorer/testnet/tx/8eb9b0951c2bd7496436d65c54ba0fc29ea647869470d819969996ffba3b5342)); at once again, refused: `NotClosable` (306) |
| 60 s later | `close` pays 976.50 PTSI and takes 956.25 bonds, a bonus of 19.53 ([`40e573b6…3f30`](https://stellar.expert/explorer/testnet/tx/40e573b6f80083efefe23b477084912be7fdc2f46436296470cd91dd60d53f30)) |

What was shortened or set up, and so not shown:

- **The delay was 60 seconds, not 24 hours.** It is a constructor argument of the
  vault. Everything else in its configuration is the shared vault's.
- **The official value did not fall below the line.** The price contract accepts
  no report within an hour, and only 1% then. The demo's admin widened
  `max_deviation_bps` from 50 to 500 and its oracles fell 4%, which lowers the
  mint price that the line is measured with.
- **The attack of S-1 was not replayed.** Its first two steps are refused; the
  limit over 24 hours is covered by the contract tests only.
- Refused calls were simulated, so they have no transaction.

## Invariants and the tests that check them

There are six, listed in [vault.md](vault.md#invariants). The property test `vault/src/test/property.rs::invariants_hold_in_random_sequences`, and the same with 10,000 sequences in `vault/src/test/property.rs::invariants_hold_in_ten_thousand_random_sequences`, check all six and compare each result with a second implementation of the rules. The table gives the tests that also check each one on its own.

| # | Invariant | Tests of exact cases |
|---:|---|---|
| 1 | PTSI supply + `surplus` = total debt + `sold`, exactly | `vault/src/test/redeem.rs::redeeming_more_than_was_sold_becomes_surplus`, `vault/src/test/redeem_from.rs::what_cancels_debt_does_not_cancel_sales`, `vault/src/test/sequences.rs::every_operation_in_one_life` |
| 2 | Bonds held + `shortfall` = collateral + reserve, except bonds the issuer took that nobody has paid for. While any are missing, no bonds leave and no PTSI is issued | `vault/src/test/views.rs::health_compares_the_books_with_the_bonds_held`, `vault/src/test/freeze.rs::a_loss_is_counted_once`, `vault/src/test/freeze.rs::exits_wait_until_the_frozen_holder_has_paid`, `vault/src/test/halted.rs::an_unbooked_loss_is_checked_between_the_freezes_and_the_price` |
| 3 | No successful `mint`, `pay` or `withdraw` leaves debt above the borrowing limit | `vault/src/test/operations.rs::mint_reaches_the_limit_exactly`, `vault/src/test/operations.rs::pay_reaches_the_limit_exactly`, `vault/src/test/operations.rs::withdraw_leaves_exactly_what_covers_the_debt`, `vault/src/test/rounding.rs::the_limit_rounds_down` |
| 4 | A user's collateral moves only by that user's calls, their agent's top-up, a `redeem_from` or `close` that names them, or a `sync_freeze` on them while they are frozen and bonds are missing | `vault/src/test/operations.rs::withdraw_never_reaches_another_users_collateral`, `vault/src/test/redeem.rs::never_reaches_the_collateral`, `vault/src/test/redeem_from.rs::a_target_at_exactly_80_percent_is_not_eligible`, `vault/src/test/freeze.rs::syncing_a_stranger_first_does_not_save_the_frozen_holder`, `vault/src/test/agent.rs::no_sequence_of_agent_calls_harms_the_user` |
| 5 | The bonds held, plus those the issuer took, are worth at least the PTSI supply, while the official value does not fall | `vault/src/test/rounding.rs::two_thousand_small_operations_leak_nothing`, `vault/src/test/sequences.rs::redemptions_first_and_then_a_new_loan` |
| 6 | No payout is worth more than what was paid in, except the bonus of `close` | `vault/src/test/sell.rs::selling_and_redeeming_at_once_never_profits`, `vault/src/test/redeem.rs::the_smallest_amounts_round_against_the_caller`, `vault/src/test/redeem_from.rs::never_takes_more_than_the_debt_is_worth`, `vault/src/test/close.rs::never_seizes_more_than_the_collateral` |

Not numbered in the code, but checked the same way: **time alone closes nobody.** `vault/src/test/property.rs::nobody_becomes_closable_while_the_price_does_not_change`, its long version `vault/src/test/property.rs::nobody_becomes_closable_in_three_thousand_sequences_without_a_price_change`, and `vault/src/test/close.rs::a_weekend_closes_nobody`.

Other rules this page relies on:

- **24 hours, and the 92% line:** `vault/src/test/close.rs::executes_at_exactly_24_hours`, `vault/src/test/close.rs::exactly_at_the_line_is_not_over_it`, `vault/src/test/close.rs::a_fall_of_8_2_percent_is_the_last_one_fully_covered`.
- **No reentrancy:** `vault/src/test/price.rs::nothing_can_call_the_vault_back_during_an_operation`.
- **No overflow that goes unnoticed:** `vault/src/test/rounding.rs::huge_amounts_are_rejected_with_a_code`, `price/src/test/accrual.rs::accrual_does_not_overflow_at_the_largest_allowed_inputs`. Release builds have `overflow-checks` on.
- **Bad oracles:** `price/src/test/hostile.rs::wasm_build_ignores_malformed_replies_and_panics`, `price/src/test/hostile.rs::two_liars_stop_minting_but_not_accrual`, `vault/src/test/price.rs::one_oracle_reporting_double_does_not_move_the_limit`.
- **Changes of rules:** `price/src/test/delay.rs::rules_wait_five_days_and_then_apply_without_another_call`, `price/src/test/delay.rs::a_new_admin_takes_over_in_two_steps_and_after_the_delay`, `price/src/test/suspend.rs::no_report_is_taken_until_new_rules_come_into_force`, `vault/src/test/price.rs::a_price_contract_without_an_exit_price_is_refused`.
- **Report limits:** `price/src/test/report.rs::accepts_jumps_exactly_at_the_limit`, `price/src/test/report.rs::rejects_jumps_one_unit_past_the_limit`, `price/src/test/report_limits.rs::small_steps_do_not_add_up_within_24_hours`, `price/src/test/report_limits.rs::a_past_silence_cannot_be_filled_with_reports`.
- **Storage:** `vault/src/test/ttl.rs::an_operation_extends_for_30_days_and_not_for_the_maximum`, `vault/src/test/ttl.rs::every_other_entry_lives_as_long_as_the_position`, `price/src/test/ttl.rs::a_report_keeps_the_contract_alive_for_30_days`. An entry that runs out is archived, not deleted.

## Fuzzing

Each test draws new random cases on every run and, when one fails, prints the shortest it can find.

| Test | Every run | Added by `--long` |
|---|---:|---:|
| Vault invariants: sequences of 20 fragments, each one or more calls, by three users | 500 | 10,000 |
| Nobody becomes closable without a price change: sequences | 200 | 3,000 |
| `vault/src/test/agent.rs::no_sequence_of_agent_calls_harms_the_user`: sequences of 25 steps | 200 | |
| `bond/src/test.rs::balances_match_supply`: sequences of 1 to 59 operations | 64 | |
| `price/src/test/property.rs`: five properties, 512 cases each | 2,560 | |
| `price/src/test/newest.rs`: two to five readings of any age and value | 512 | |
| `price/src/test/bounds.rs`: sets of parameters, up to 5 in a row | 512 | |
| `price/src/test/delay.rs`: up to 29 calls by the admin, the next admin and the reporter | 256 | |
| `price/src/test/memory.rs`: up to 39 reports, with any market | 256 | |
| `vault/src/test/report_limits.rs`: up to 24 reports and trades by a thief, with honest sources and with their own | 512 | |
| `price/src/test/report_limits.rs::no_sequence_of_reports_moves_more_than_the_limit_in_24_hours`: up to 39 reports each | 256 | |

The last full run, `scripts/check-contracts.sh --long`:

| | |
|---|---|
| Date and commit | 2026-12-28, `fb4d99c` |
| Random vault sequences | 13,900: 900 of every run and 13,000 long |
| Other random cases | 4,352 in `price`, 512 in the vault's report tests, 64 in `bond` |
| Failures | 0 |
| Duration | 20 minutes, with everything compiled |

GitHub is set to run the same every night and by hand; which of its runs have passed is in [verification.md](verification.md#what-ci-runs). The run above was made on a developer's computer.

What the random vault sequences do not reach:

- They use a close line of 90% and no caps. Testnet has 92% and caps. The exact tests cover those.
- They have no agent, pause or exit-only mode.
- The official value never falls in them. Only the oracles move. S-1 and S-14 have their own tests.
- They run inside the vault's test environment, not on a network.

## Found and fixed

Problems found in this repository before this page, from its history.

| Problem | Fixed in | Status |
|---|---|---|
| Positions could be closed only because the price data was old, for example over a weekend | `e8cbd35` | Fixed and deployed: fixed line at 92% |
| Syncing a stranger first moved a frozen holder's loss to everybody else; exits stayed open while a loss was unbooked; a position that lost collateral stayed frozen for good | `a14e674` | Fixed and deployed |
| No operation noticed a clawback | `3acad70` | Fixed and deployed: `sync_freeze` |
| After some redemptions the supply was lower than the books said, with no record of the difference | `3890b0d` | Fixed and deployed: `surplus` |
| The close clock went on after an operation that proved the position healthy | `3890b0d` | Fixed and deployed. What remains is S-2 |
| A frozen caller could start or clear a close clock | `3890b0d` | Fixed and deployed |
| One function for every redemption could reach collateral, and sales did not use the same price as redemptions | `0852510` | Fixed and deployed: `redeem`, `redeem_from` |
| Storage was extended to the network's maximum: the first deposit cost about 45.8 XLM | `0f19748` (vault), `90f4a02` (PTSI, price) | Fixed and deployed |
| The accrual rate, 0.0001000 a day, was faster than the real bond | `4e0e20d` | Fixed; set on testnet in `45e4f99` |
| The sponsor could pay too high a fee for one transaction | `6fc3626` | Fixed: at most 2 XLM |
| A build could have carried a secret key to the browser | `c2140c0` | Prevented: such a build fails |
| Payments verified together against one balance were all sent, and the x402 facilitator paid the fee of each one that failed | `8afafa7` | Fixed: simulated again before sending, with daily limits ([x402.md](x402.md#proven-and-not-proven)) |
| Inside the app, the sponsor's limit per origin counted the header's text, so `https://host/1` and `/2` each had their own | `1ea08e2` | Fixed |
| 20 unreadable requests a minute with the site's origin shut every visitor out of a sponsor instance | `d67f874` | Fixed: counted per address, apart |
| The sponsor checked only an account's code, so an account with its owner's own verifier or policy could have it pay for other code | `0f82123` | Fixed: nothing outside Potosí's contracts and the account may be touched. Found by reading the account's code; no such account was built |
| The vault asked its bond `is_frozen`, which no Stellar asset has, so a vault for the real bond would have refused every deposit | `dfc708c` | Fixed and deployed to testnet: [whose freeze counts](#whose-freeze-counts) |
| Contract tests failed in a fresh clone | `7216f70`, `e7c18bd` | Fixed |

<!-- figure:reviews-fixed -->

Found from outside, and fixed:

| Problem | Fixed in | Status |
|---|---|---|
| R1-1. Twenty well-formed requests a minute shut every visitor out of the fee sponsor | [`d8056a1`](https://github.com/aleregex/potosi/commit/d8056a1148251acfd9c168b874246be5279c0dc0) | Fixed. Found by [dexalien](https://github.com/aleregex/potosi/issues/1), who confirmed it |
| R1-2. The app promises a day that S-2 does not give (S-2 is known; this is what it says to the borrower) | [`04e9420`](https://github.com/aleregex/potosi/commit/04e94209524396d09189874c52634614404bcd4f) | Fixed. Found by [dexalien](https://github.com/aleregex/potosi/issues/1), who confirmed it |
| R1-3. A passkey account cannot use the emergency exit | [`132e835`](https://github.com/aleregex/potosi/commit/132e835936200e1ed1aa362ee6f3b3b06472286b) | Fixed. Found by [dexalien](https://github.com/aleregex/potosi/issues/1), who confirmed it |
| R1-4. After an unknown answer, "Try again" can send a second operation while the first can still go through | [`386ee80`](https://github.com/aleregex/potosi/commit/386ee80c67b88f859e7fa8d6bc81b40cf163f81a) | Fixed. Found by [dexalien](https://github.com/aleregex/potosi/issues/1), who confirmed it |
| R1-5. Two tabs of one account can send with the same sequence number | [`b082124`](https://github.com/aleregex/potosi/commit/b0821240378bed7878211bd3bf57ec8ba08f28ab) | Fixed. Found by [dexalien](https://github.com/aleregex/potosi/issues/1), who confirmed it |
| R1-6. After a swap or an emergency exit, the account's chart stops being the account's | [`02e049b`](https://github.com/aleregex/potosi/commit/02e049baaa038c97206f6dfba8ccef9dce861de7) | Fixed. Found by [dexalien](https://github.com/aleregex/potosi/issues/1), who confirmed it |
| R1-7. A minimal loan leaves a debt the app shows as $0.00 | [`9c2d882`](https://github.com/aleregex/potosi/commit/9c2d882a63fdef39c94203d7b1d70ec845bc8af7) | Fixed. Found by [dexalien](https://github.com/aleregex/potosi/issues/1), who confirmed it |
| R1-8. The site sends no headers against framing | [`a4bcea2`](https://github.com/aleregex/potosi/commit/a4bcea29a4cf4fe6e3054ba516aab8270e138e5f) | Fixed. Found by [dexalien](https://github.com/aleregex/potosi/issues/1), who confirmed it |
| R1-9. A clean clone on Windows fails its own checks | [`bf11921`](https://github.com/aleregex/potosi/commit/bf11921a9294565207645b883ae503040a105839) | Fixed. Found by [dexalien](https://github.com/aleregex/potosi/issues/1), who confirmed it |
| R1-10. `docs/security.md` says the app has no button for `exit` | [`5b228a7`](https://github.com/aleregex/potosi/commit/5b228a7c3c06f36082091fd42eb839a4a9e8f5f0) | Fixed. Found by [dexalien](https://github.com/aleregex/potosi/issues/1), who confirmed it |

<!-- /figure -->

## Reproducible builds

```bash
pnpm wasm:hashes   # builds the five contracts and compares them with the recorded hashes
```

It needs:

- [rustup](https://rustup.rs). `contracts/rust-toolchain.toml` pins Rust 1.99.1 and the `wasm32v1-none` target. The `Cargo.lock` of each contract pins its dependencies.
- The `stellar` CLI, version **26.1.0**. The CLI writes its version into the Wasm and optimizes it, so another version gives another hash.
- For the vault, macOS on arm64. See below.

**What is compared.** Testnet runs what this tree builds. When the source of a contract moves on before it is deployed, that one is built from the commit it was deployed from, named in `DEPLOYED_FROM` (`scripts/lib/wasm-hashes.ts`), in a temporary clone. None is today.

Built with `stellar contract build` on macOS arm64 on 2026-12-31, every contract gives the hash recorded for testnet:

| Contract | Built | Recorded for testnet | |
|---|---|---|---|
| `bond` | `d5f15168…65e038` | `d5f15168…65e038` | match |
| `price` | `9a05454f…b7a0ec` | `9a05454f…b7a0ec` | match |
| `ptsi` | `0233fab8…9b77c72` | `0233fab8…9b77c72` | match |
| `test-oracle` | `67b28f01…9e5aae` | `67b28f01…9e5aae` | match |
| `vault` | `57aacd47…af3137` | `57aacd47…af3137` | match |

The desk is not in that comparison. Built the same way on 2026-12-30, it gave its recorded hash too: `a21349ce…832ddae`.

**On Linux the vault gave another hash.** With an earlier vault, CI, on Ubuntu 24.04 with the same compiler and CLI versions, built `bond`, `ptsi` and `test-oracle` with the recorded hashes above, and the vault as `e90f4cda…2c62f79c` where macOS gave `1d0abe17…`, of the same size. The folder does not matter: a clone elsewhere on the same Mac gave the macOS hash. The cause is not known, and the two files have not been compared. The vault deployed now was built on macOS too, and has not been rebuilt on Linux here. Until it has, assume a third party on Linux cannot confirm it by its hash. The fix is to deploy the file that a CI run built ([registry.md](registry.md#verified-source)).

When it differs, `pnpm wasm:hashes` exits 1 and names the vault. `pnpm proof` is the other half: its `*-wasm` claims compare the recorded hashes with what testnet runs. `tests/unit/wasm-hashes.test.ts` checks that both use the same recorded hashes.
