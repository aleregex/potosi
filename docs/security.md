# Security

What can go wrong in Potosí, what stops it, what does not, and how to check each statement. It runs on Stellar testnet with a test bond that holds no value. **Nobody outside the project has audited the contracts.**

- [Who can do what](#who-can-do-what)
- [Not defended, and accepted](#not-defended-and-accepted)
- [Open findings](#open-findings)
- [Invariants and the tests that check them](#invariants-and-the-tests-that-check-them)
- [Fuzzing](#fuzzing)
- [Found and fixed](#found-and-fixed)
- [Reproducible builds](#reproducible-builds)

Test names are `path::test_name`, with paths from `contracts/`. A unit test fails if one of them does not exist (`tests/unit/security-doc.test.ts`).

## Who can do what

| Who | What they could gain | What stops it | What is left |
|---|---|---|---|
| **Holder** | PTSI above the limit; somebody else's collateral; a profit from rounding | The borrowing limit on every `mint`, `pay` and `withdraw`; the signature of the user on each; every division rounds against whoever is paid | Selling bonds bought below the accrual price ([S-6](#s-6)) |
| **Helper (agent)** | The user's bonds or PTSI | It can only call `agent_topup` and `agent_repay`, for the user who named it, within limits per operation, per day and in time. Neither pays anybody | A stolen key can lock the user's free bonds as collateral and spend their PTSI on their own debt, within the limits. A UTC day's limit can be used just before midnight and again just after |
| **Anyone** | Bonds of a position, by `close` or `redeem_from`; a loss moved to somebody else, by `sync_freeze` | `close` needs the position over 92% now and a report at least 24 hours old. `redeem_from` needs an empty reserve and a target above 80%, and cancels debt of the same value. `sync_freeze` books a loss only on a holder the issuer has frozen | [S-2](#s-2), and any frozen holder can be made to pay for a clawback |
| **Price reporter** | Cheap bonds, by reporting a low value | One report moves the value by at most 1%, with a later time that is not in the future. Oracles more than 0.5% away stop minting, sales and closing | Redemptions have no such check: [S-1](#s-1) |
| **Price admin** | The same, and new debt without backing | Its signature | Everything: it can replace the reporter, the oracles and every parameter |
| **Vault admin** | Bonds or PTSI | No function gives it either. It can pause issuance, allow exits only, write off a loss and release a position | It can choose a bad moment: a write-off before the frozen holder is synced charges everybody else. It cannot be replaced |
| **Bond issuer** | Any bond, the vault's included | Nothing: that is what a regulated issuer can do. The vault stops exits until the loss is booked, so nobody runs ahead of it | The loss itself |
| **Oracle providers** | A wrong mint price | A reading more than 5% away or over 2 hours old is dropped, the median is used, and it can only lower the price | They can stop minting. With one feed down, a single one can: [S-4](#s-4) |
| **Fee sponsor** | A user's funds | It signs as the payer of the fee. It cannot make the user's passkey signature | It can refuse to send. Others can use up its daily quota. The limits are in memory, so a restart clears them |
| **Front end** | A signature for something else | The wallet or passkey signs one exact call | A changed front end can ask for a different call. Only what the wallet shows warns the user |

The tests behind the signatures:

- `vault/src/test/auth.rs::every_operation_needs_exactly_the_users_signature`
- `vault/src/test/auth.rs::a_payment_cannot_be_redirected`
- `vault/src/test/auth.rs::redeem_from_needs_exactly_the_callers_signature`
- `vault/src/test/auth.rs::close_needs_exactly_the_callers_signature`
- `vault/src/test/auth.rs::only_the_admin_pauses_and_resumes`
- `vault/src/test/auth.rs::only_the_admin_switches_exit_only`
- `vault/src/test/auth.rs::only_the_admin_writes_off_and_releases`
- `vault/src/test/auth.rs::nobody_reaches_the_tokens_directly`
- `vault/src/test/agent.rs::the_agents_key_can_do_nothing_else`
- `vault/src/test/agent.rs::an_agent_cannot_act_on_another_user`
- `price/src/test/report.rs::rejects_a_report_signed_by_anyone_else`
- `price/src/test/admin.rs::only_the_admin_changes_params`
- `price/src/test/admin.rs::only_the_admin_changes_the_reporter`
- `price/src/test/admin.rs::only_the_admin_changes_the_oracles`
- `ptsi/src/test.rs::nobody_else_mints_or_burns`
- `ptsi/src/test.rs::the_vault_is_set_only_once`
- `bond/src/test.rs::issuer_functions_reject_everyone_else`

## Not defended, and accepted

**Keys**

- Each admin is one key, not a multisignature. On testnet one key, `GCHRG75F…`, is the bond issuer, the price admin and the vault admin. The reporter is another, `GA6ZN5UF…`. One key also sets all three stand-in oracles.
- No admin can be replaced, and no contract can be upgraded. If the vault admin's key is lost while a loss is unbooked that no frozen holder can cover, exits can stay closed for good.

**Prices**

- **A wrong value that every source agrees on.** The vault has no opinion of its own about the price. On testnet the oracles are stand-ins that our script sets around the official value, so their agreement proves nothing about the real bond.
- **A real fall of more than 8%** between the close line and the closing leaves less collateral than debt. The bonus shrinks from 6.2%. While there is no price nobody can close, which is likely in a fast fall.
- **The accrual price can be above the bond's next official value.** Over USTRY's history it was in 82 of 643 updates (12.8%), by at most 1.816 basis points with no update missed and 2.254 after any silence ([accrual.md](accrual.md)).
- **Sales have no margin** beyond a 0.2% fee. A later fall in the official value is a loss of the reserve.

**The issuer**

- It can freeze any account and take back any bond. A clawback larger than the frozen holder's collateral and the reserve becomes a shortfall, and it falls on whoever leaves last ([freeze.md](freeze.md#what-risk-remains)).
- Any holder frozen at that moment can be made to pay for a clawback caused by another.

**Redemption**

- With an empty reserve and every position at 80% or below, PTSI cannot be redeemed, although the bonds exist.
- PTSI sent to a wrong address is lost.

**The deployment**

- **The price contract on testnet is older than the source.** Its Wasm comes from commit `3d6ac20`. The only later change to the code is how it extends storage ([price.md](price.md#the-deployed-wasm-is-not-the-current-source)).
- The vault's recorded hash is reproduced on macOS and not on Linux ([below](#reproducible-builds)).

**Accounts**

- A passkey account has one signer and no recovery. Whoever loses the passkey loses the account.
- The sponsor has not been audited. Any script can use up its 500 calls a day, at up to 2 XLM each.

## Open findings

From a review of the vault and price contracts on 2026-12-24, at commit `ffdde7d`. No contract code was changed. "Reproduced" means that a throwaway test, not in the repository, showed it.

The review found no error in the arithmetic, the direction of rounding or the order of external calls, and no function without the signature it should ask for.

| | Severity | Finding | Status |
|---|---|---|---|
| [S-1](#s-1) | High; needs the reporter's or price admin's key | Quick reports lower the value without limit, and redemptions follow it | open, reproduced |
| [S-2](#s-2) | Medium | An old clock closes a position without a new 24 hours | open, tested and documented |
| [S-3](#s-3) | Medium | With issuance stopped, the last borrower cannot get the PTSI to repay | open, reproduced |
| [S-4](#s-4) | Low | With one feed down, one dishonest oracle stops minting and closing | open, reproduced |
| [S-5](#s-5) | Low | If the reporter goes silent, redemptions pay too many bonds | open, reproduced |
| [S-6](#s-6) | Low | Bonds bought below the accrual price can be sold to the vault | open, documented |
| [S-7](#s-7) | Low | Exit-only refuses a top-up while the close clock runs | open, reproduced |
| [S-8](#s-8) | Low | A frozen position cannot be closed | open, documented |
| [S-9](#s-9) | Low | One party can fill the total cap | open |
| [S-10](#s-10) | Informational | Configuration that is accepted and should not be | open |

### S-1

**Quick reports lower the value without limit, and redemptions follow it.** `report_nav` limits each step to 1%, but neither the number of steps nor the time between them: each only needs a later time that is not in the future. `redeem` and `redeem_from` use `nav_accrued()` alone, with no oracle check, and no pause stops them.

1. A position holds 1,000 bonds and owes the most it can. The reserve holds 500 bonds. The thief has 20 PTSI and the reporter's key. The oracles are honest.
2. An hour after the last report, the thief sends 459 reports, each 1% lower and dated one second later. The value goes from 1.0850000 to 0.0107691. All the times are already in the past, so there is nothing to wait for.
3. Minting stops with an error, because the oracles disagree. Redemptions do not.
4. `redeem` takes the whole reserve. Every position with debt is now far above 80%, so `redeem_from` takes the collateral too.

In the test the thief ended with 1,499 of the 1,500 bonds for 16.16 PTSI. The price admin can do it in fewer calls, by raising `max_nav_jump_bps` first. A test of a fix would assert that step 2 or step 4 fails.

Possible fixes: a least time between reports, or a limit on the total fall in a day. An oracle check on redemptions would also work, but would stop exits when there is no price. The deployed contracts cannot be changed; a fix needs a new price contract, and so a new vault.

### S-2

**An old clock closes a position without a new 24 hours.** A position is reported over the line and recovers, because the price rises or its owner repays a part. Nobody calls `close` while it is healthy, so the clock stays. Weeks later it goes over the line again, and the first call closes it. The owner had no day to react. Anyone can clear the clock while the position is healthy, but nothing tells the owner to. It is [documented](vault.md#closing-a-position), and `vault/src/test/close.rs::an_unnoticed_recovery_keeps_the_clock` fixes the behavior.

### S-3

**With issuance stopped, the last borrower cannot get the PTSI to repay.** Redemptions can burn PTSI that was issued against somebody's debt (`surplus`), so there can be less PTSI than debt. The rest can only come from `sell` or `mint`, and a pause, the exit-only mode or old data stops both.

1. A borrower deposits 2,000 bonds and mints 500 PTSI. Somebody sells 1,000 bonds for 1,082.83 PTSI, gets 3 PTSI from the borrower and redeems 1,085. `surplus` is 2.17.
2. The borrower gathers all the PTSI that exists, 497.83, and repays. They still owe 2.17.
3. The admin turns on exit-only. `sell` answers `ExitOnly`, and withdrawing all the bonds answers `AboveLimit`.

With a valid price the borrower can withdraw all but the few bonds that cover 2.17. If the official value is also more than 96 hours old, `withdraw` with debt answers `StalePrice` and all 2,000 stay. So "exit-only lets everybody leave" is not true for them until issuance resumes.

### S-4

**With one feed down, one dishonest oracle stops minting and closing.** With three readings, one that lies is not the median. With two, the lower one is used. If one feed is silent and another reports 4% low, inside the 5% range, `mint_price()` fails with `PriceDeviation`: no `mint`, `pay`, `sell`, `withdraw` with debt or `close`. By reporting up to 0.5% low it lowers the price by as much instead. It cannot raise it.

### S-5

**If the reporter goes silent, redemptions pay too many bonds.** Accrual stops after 7 days, and redemptions go on at that price. After 90 days, with a bond that kept growing at its average of 0.0000827 a day, 100 PTSI bought bonds worth 100.59. The difference comes out of the reserve, or of the position named in `redeem_from`.

### S-6

**Bonds bought below the accrual price can be sold to the vault.** `sell` pays 99.8% of the accrual price while the oracle median may be up to 0.5% lower. Somebody who buys at that median gains up to about 0.3% per round, until the total cap. The reserve takes the loss if the median was right.

### S-7

**Exit-only refuses a top-up while the close clock runs.** A position is over the line and reported. The admin turns on exit-only. `deposit` answers `ExitOnly`, `close` works, and after 24 hours the position is closed. An owner who has bonds but no PTSI can do nothing about it. A freeze of the user stops `deposit` too, and the clock goes on, although nobody can close until it ends.

### S-8

**A frozen position cannot be closed.** While the issuer has a user or the vault frozen, `close` and `redeem_from` are refused. If the bond falls meanwhile, the debt can end up worth more than the collateral, and nobody can act.

### S-9

**One party can fill the total cap.** The cap counts `debt + sold`, and the cap per account is per address, so several addresses or one large `sell` can use it all. Then nobody else can mint. It costs the fee and the bonds locked. `surplus` makes it worse: that part of the debt uses the cap although its PTSI is gone.

### S-10

**Configuration that is accepted and should not be.** None of these is set on testnet.

- The vault accepts any `close_delay_secs`, zero included, and fees of up to 100%.
- `set_oracles` accepts fewer oracles than `min_oracles`, which leaves no price.
- A new accrual rate applies to the time since the last report, not from the change on.
- A wrong official value can only be corrected by later reports, 1% at a time.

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
- **Report limits:** `price/src/test/report.rs::accepts_jumps_exactly_at_the_limit`, `price/src/test/report.rs::rejects_jumps_one_unit_past_the_limit`.
- **Storage:** `vault/src/test/ttl.rs::an_operation_extends_for_30_days_and_not_for_the_maximum`, `vault/src/test/ttl.rs::every_other_entry_lives_as_long_as_the_position`, `price/src/test/ttl.rs::a_report_keeps_the_contract_alive_for_30_days`. An entry that runs out is archived, not deleted.

## Fuzzing

Each test draws new random cases on every run and, when one fails, prints the shortest it can find.

| Test | Every run | Added by `--long` |
|---|---:|---:|
| Vault invariants: sequences of 20 fragments, each one or more calls, by three users | 500 | 10,000 |
| Nobody becomes closable without a price change: sequences | 200 | 3,000 |
| `vault/src/test/agent.rs::no_sequence_of_agent_calls_harms_the_user`: sequences of 25 steps | 200 | |
| `bond/src/test.rs::balances_match_supply`: sequences of 1 to 59 operations | 64 | |
| `price/src/test/property.rs`: four properties, 512 cases each | 2,048 | |

The last full run, `scripts/check-contracts.sh --long`:

| | |
|---|---|
| Date and commit | 2026-12-24, `ffdde7d` |
| Random vault sequences | 13,900: 900 of every run and 13,000 long |
| Other random cases | 2,048 in `price`, 64 in `bond` |
| Failures | 0 |
| Duration | 32 min in all, with other work on the same computer; the two long tests took 18 min 41 s |

GitHub is set to run the same every night. By 2026-12-24 it had not yet done so ([verification.md](verification.md#what-ci-runs)).

What the random vault sequences do not reach:

- They use a close line of 90% and no caps. Testnet has 92% and caps. The exact tests cover those.
- They have no agent, pause or exit-only mode.
- The official value never falls in them. Only the oracles move. S-1 is outside what they try.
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
| Storage was extended to the network's maximum: the first deposit cost about 45.8 XLM | `0f19748` (vault), `90f4a02` (PTSI, price) | Fixed. Deployed for the vault and PTSI, **not for the price contract** |
| The accrual rate, 0.0001000 a day, was faster than the real bond | `4e0e20d` | Fixed; set on testnet in `45e4f99` |
| The sponsor could pay too high a fee for one transaction | `6fc3626` | Fixed: at most 2 XLM |
| A build could have carried a secret key to the browser | `c2140c0` | Prevented: such a build fails |
| Contract tests failed in a fresh clone | `7216f70`, `e7c18bd` | Fixed |

## Reproducible builds

```bash
pnpm wasm:hashes   # builds the five contracts and compares them with the recorded hashes
```

It needs:

- [rustup](https://rustup.rs). `contracts/rust-toolchain.toml` pins Rust 1.99.1 and the `wasm32v1-none` target. The `Cargo.lock` of each contract pins its dependencies.
- The `stellar` CLI, version **26.1.0**. The CLI writes its version into the Wasm and optimizes it, so another version gives another hash.
- The git history, because the price contract is also built from commit `3d6ac20`.
- For the vault, macOS on arm64. See below.

Built with `stellar contract build` on macOS arm64 on 2026-12-24:

| Contract | Built | Recorded for testnet | |
|---|---|---|---|
| `bond` | `31b965a4…7822de` | `31b965a4…7822de` | match |
| `price`, current source | `726f97b0…36bc9e` | `e1ce1fbe…35fcdc` | differs, as [documented](price.md#the-deployed-wasm-is-not-the-current-source) |
| `price`, commit `3d6ac20` | `e1ce1fbe…35fcdc` | `e1ce1fbe…35fcdc` | match |
| `ptsi` | `0233fab8…9b77c72` | `0233fab8…9b77c72` | match |
| `test-oracle` | `67b28f01…9e5aae` | `67b28f01…9e5aae` | match |
| `vault` | `1d0abe17…9a475af` | `1d0abe17…9a475af` | match |

**On Linux the vault gives another hash.** CI, on Ubuntu 24.04 with the same compiler and CLI versions, builds `bond`, `ptsi`, `test-oracle` and the current `price` with the hashes above, and the vault as `e90f4cda…2c62f79c`, of the same size (42,068 bytes). It was the same in each of the CI runs checked since the vault's code last changed. The folder does not matter: a clone elsewhere on the same Mac gives `1d0abe17…`. The cause is not known, and the two files have not been compared. So a third party on Linux cannot confirm the vault by its hash today. The fix is to deploy the file that a CI run built ([registry.md](registry.md#verified-source)).

`pnpm wasm:hashes` exits 1 there and names the vault. `pnpm proof` is the other half: its `*-wasm` claims compare the recorded hashes with what testnet runs. `tests/unit/wasm-hashes.test.ts` checks that both use the same recorded hashes.
