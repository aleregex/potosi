# Vault and PTSI

> This page describes the release `delays-and-bounds`, which testnet runs since 2026-12-30. [release.md](release.md) lists every difference with the contracts before it.

`contracts/vault` holds tokenized Treasury bonds as collateral and issues PTSI against them. `contracts/ptsi` is the PTSI token.

A user deposits bonds, receives PTSI up to a limit, and gets the bonds back after repaying. Anyone can also sell bonds to the vault for PTSI, or redeem PTSI for bonds.

There is no instant liquidation, and two different thresholds:

- **The borrowing limit** falls as the official value ages: 90%, down to 80% at 72 hours, and 0 after 96. A position above it can no longer mint or withdraw, and it can always repay. Nothing else happens to it.
- **The close line** is fixed at a share of what the bonds are worth (`close_ltv_bps`, 92% on testnet), whatever the age of the official value. If a position is still over it 24 hours after somebody reports it, anyone can pay its debt and take bonds of that value plus 2%; the rest of the collateral stays with the user.

So a position is only closed because its bonds are worth less, never because time passed.

All amounts and prices have 7 decimals. The rules, the integers and the rejections are those of `lib/potosi/mock/world.ts`, except where [Differences from the mock](#differences-from-the-mock) says otherwise.

## How it works

```mermaid
flowchart LR
  holder["Holder"] -->|"bonds"| vault["Vault: keeps the bonds, which go on earning"]
  vault -->|"PTSI, the dollars"| holder
  official["Official value of the bond, copied by our reporter"] --> price["Price contract: price and limit"]
  price -->|"how much can be taken out"| vault
  sources["Market price sources"] --> check{"Close to the official value?"}
  check -->|"yes, at least two"| price
  check -->|"no: a pushed price"| dropped["Reading dropped. Fewer than two left: no new dollars"]
```

```mermaid
sequenceDiagram
  actor Holder
  participant Vault
  participant Price as Price contract
  Holder->>Vault: Deposit bonds
  Holder->>Vault: Take out dollars
  Vault->>Price: What is the price, and the limit?
  Price-->>Vault: Both, or a refusal
  Vault-->>Holder: PTSI, up to the limit
  Note over Holder,Vault: The bonds keep earning. PTSI can be sent at any hour.
  Holder->>Vault: Give the dollars back (needs no price)
  Holder->>Vault: Withdraw the bonds
```

The numbers behind each arrow are below.

### The rules for a holder

- **Deposit.** Your bonds go into the vault, and what they earn stays yours.
- **Take out dollars.** PTSI for up to 90% of what the bonds are worth, down to 80% as their official value [gets old](#when-the-price-gets-old), on any day when at least two price sources read in the last 12 hours agree with the bond's official value and that value is at most 96 hours old. The contracts charge no interest or fee for this.
- **Spend, and give back.** Send PTSI at any hour. Pay it back to unlock the bonds.

**Keep your debt a little under 80% of your bonds and no other user can take your bonds** while their official price holds. The margin is there because `exit`, the swap that needs no price source, measures the 80% at the lowest official value of thirty days ([how much](#redeeming-from-a-position)). The rule does not cover the issuer, who can freeze or take bonds and so leave others with [a loss](security.md#not-defended-and-accepted). Nor does it cover whoever has the price reporter's key: they can lower the official price a little each day until somebody stops them ([S-21](security.md#s-21)). If the bonds lose value, the same debt can pass 80%. Above it, somebody redeeming PTSI may take some of them when the vault's own reserve runs out, and your debt falls by the same value.

### When the price gets old

A bond's official price can go silent, over a weekend for example. As it ages, the limit for new dollars falls from 90% to 80%, and once it is 96 hours old no new dollars are issued. That is the age of the issuer's official price. Separately, new dollars need readings under 12 hours old from at least two market price sources (oracles), close to the official price. An old price alone never makes a loan closable. A loan can be closed only when it is above 92% of what its bonds are worth, and still is a day after somebody reports it; a report from an earlier time over the line can count ([S-2](security.md#s-2)). [The numbers and why](parameters.md).

### Three ways out

| Way out | What you give and get | Limit |
|---|---|---|
| Pay back | Your PTSI for your own locked bonds | It needs no price, and no pause stops it. Bonds do not leave while their issuer has frozen you or the vault |
| Swap at the vault | PTSI for bonds, without having a loan, less 0.10%. A bond counts at the highest of its official values of thirty days and the market. When the price sources fail or disagree this stops, and `exit` takes its place for a little more: **Emergency exit**, under **More** in the account | The vault's reserve (bonds people sold to it), or [a loan above 80%](#redeeming-from-a-position), must have the bonds |
| The market | PTSI for test USDC in a pool on Soroswap, an exchange | A small pool of test tokens, [filled by us](markets.md#what-this-shows-and-what-it-does-not) |

## PTSI

A SEP-41 token named "Potosi Dollar", symbol "PTSI", 7 decimals, built on OpenZeppelin `stellar-tokens` with its total supply extension.

| Function | Who | Notes |
|---|---|---|
| `balance`, `allowance`, `decimals`, `name`, `symbol`, `total_supply`, `vault` | anyone | Reads |
| `transfer`, `approve`, `transfer_from` | holder or approved spender | SEP-41 |
| `set_vault(vault)` | admin | Once. The address must be a deployed contract. It can never change |
| `mint(to, amount)` | vault | |
| `burn_from_vault(from, amount)` | vault | Does not ask `from` for a signature: the vault already did, in `repay`, `redeem`, `redeem_from` and `close`, or in `set_agent` for `agent_repay` |

- The admin has no power after `set_vault`.
- The standard `burn` and `burn_from` do not exist. If holders could burn, the supply would stop matching the vault's books.

Errors: `VaultNotSet` 400, `VaultAlreadySet` 401, `VaultNotContract` 402, plus the library's token errors (100 and up).

## Vault functions

| Function | Who signs | Result |
|---|---|---|
| `deposit(user, amount)` | user, including the bond transfer inside | Wallet bonds become collateral |
| `mint(user, amount)` | user | Adds debt, creates PTSI for the user |
| `pay(user, to, amount)` | user | Same as `mint`, delivered to `to` |
| `repay(user, amount)` | user | Burns the user's PTSI, lowers the debt |
| `settle(user, amount)` | user | Pays debt that no PTSI exists to repay with the user's collateral: [Settling](#settling). |
| `withdraw(user, amount)` | user | Collateral returns to the wallet |
| `sell(user, bond_amount)` | user, including the bond transfer inside | Wallet bonds go to the reserve, and the user receives new PTSI. No debt |
| `redeem(caller, ptsi_amount)` | caller | Burns PTSI and pays bonds from the reserve |
| `redeem_from(caller, ptsi_amount, target)` | caller | The same when the reserve is not enough. The rest comes from `target` |
| `exit(caller, ptsi_amount, target)` | caller | Either of the two at `exit_price`, a dearer one that needs no price source. Without `target` it is `redeem`, with one `redeem_from` |
| `close(caller, user)` | caller | Reports a position over the [close line](#closing-a-position), and closes it 24 hours later |
| `set_agent(user, agent, limits)`, `revoke_agent(user)` | user | Lets an agent add collateral and repay, within limits: [agent.md](agent.md) |
| `agent_topup(agent, user, amount)` | agent | `deposit` for the user, with the allowance the user gave the vault |
| `agent_repay(agent, user, amount)` | agent | `repay` for the user |
| `sync_freeze(user)` | nobody | Books freezes and clawbacks by the bond issuer: [freeze.md](freeze.md) |
| `write_off_loss()` | admin | Books a loss nobody has paid for: the reserve, then the shortfall |
| `release_position(user)` | admin | Reopens a position that lost collateral, once the issuer has unfrozen the user |
| `pause()`, `unpause()` | admin | Stops and resumes `mint`, `pay` and `sell` only |
| `propose_admin(admin)`, `cancel_admin()` | admin | Announces another admin, or takes that back |
| `accept_admin()` | the proposed admin | Takes over, five days after the proposal at the soonest |
| `pending_admin()` | nobody | The proposed admin and when they can accept, if there is one |
| `set_exit_only(on)` | admin | While on, `deposit`, `mint`, `pay` and `sell` are refused, and everything that lets people leave works |
| `position(user)` | nobody | `collateral`, `debt`, `state` |
| `agent_of(user)` | nobody | The agent, its limits and what it has used, if there is one |
| `over_limit_since(user)` | nobody | When the position was reported over the close line, if it was |
| `totals()` | nobody | Total collateral, total debt, reserve, `sold` (PTSI issued by sales and not redeemed yet) and `surplus` (see [Invariants](#invariants)) |
| `health()` | nobody | `bonds_expected` (collateral plus reserve), `bonds_held`, `shortfall` (losses written off that nothing has paid for), `frozen` (the vault, by the bond issuer) |
| `admin()`, `contracts()`, `config()`, `paused()`, `exit_only()` | nobody | Configuration |

The constructor takes `admin, bond, ptsi, price, config`. It refuses negative caps, any value outside the [bounds](parameters.md#bounds-no-key-can-pass), a close line without room for the bonus (`close_ltv_bps * (10000 + close_bonus_bps)` above 10^8), the same contract as bond and PTSI, tokens without 7 decimals, and a price contract that does not answer `floor_price` and `exit_price`.

| `config` field | Planned value | Meaning |
|---|---:|---|
| `account_cap` | | Largest debt of one user. 0 means no cap |
| `total_cap` | | Largest total debt plus `sold`. 0 means no cap |
| `sell_fee_bps` | 20 | Fee of `sell`, in PTSI that is never issued |
| `redeem_fee_bps` | 10 | Fee of a redemption, in bonds that stay in the reserve |
| `redeem_from_min_ltv_bps` | 8000 | `redeem_from` only reaches positions with debt above this share of their value |
| `close_ltv_bps` | 9200 | The close line: `close` only acts on positions with debt above this share of their value |
| `close_bonus_bps` | 200 | What whoever closes a position earns |
| `close_delay_secs` | 86400 | Time between reporting a position and closing it |

Deployment order: bond, price and PTSI, then the vault, then `ptsi.set_vault(vault)`.

## Formulas

```
max_debt(collateral) = floor(collateral * mint_price * max_ltv_bps / (10^7 * 10^4))
```

- `mint_price` and `max_ltv_bps` come from the price contract ([price.md](price.md)).
- With an official value of 1.0850000 and fresh data, 1,000 bonds allow 976.5000000 PTSI.

```
sell:         paid  = floor(bonds * mint_price * (10^4 - sell_fee_bps) / (10^7 * 10^4))
redeem:       gross = floor(ptsi * 10^7 / redeem_price)
              out   = floor(gross * (10^4 - redeem_fee_bps) / 10^4)
              fee   = gross - out
redeem_from:  taken = gross - reserve                      (bonds, from the target's collateral)
              debt lowered = floor(taken * redeem_price / 10^7)
settle:       bonds = ceil(debt * 10^7 * 10^4 / (floor_price * (10^4 - sell_fee_bps)))
close line:   line  = floor(collateral * mint_price * close_ltv_bps / (10^7 * 10^4))
close:        seized = min(collateral, floor(debt * (10^4 + close_bonus_bps) * 10^7 / (mint_price * 10^4)))
```

- The vault buys at the lower of the official value and the market (`mint_price`) and gives bonds at the higher (`redeem_price`), which counts the highest official value of [thirty days](price.md#thirty-days-of-memory). Both fail when the two are more than 0.50% apart or too few oracles answer.
- A sale also needs an official value under 96 hours old. A redemption does not.
- Selling and redeeming at once loses both fees and the distance between the two prices. When only the official value moves, going in and out at two moments gains nothing in thirty days either, whatever the oracles say.
- **`exit`** is for when `redeem` answers `PriceDeviation` or `NotEnoughOracles`. It charges `exit_price`: the highest official value of thirty days plus 0.50%. Every other rule is that of `redeem` or `redeem_from`, and so are its events, but for one: a target's 80% is measured at the lowest official value of thirty days, so that a false rise cannot leave nobody to redeem from. A loan at a little under 80% can be reached that way. Its bonds go at the price of the exit, which is never against it. The app does not offer it yet.
- `redeem` takes `gross` from the reserve and returns `fee`. `redeem_from` uses up the reserve and leaves `fee` in it.
- Every division rounds down, against whoever is being paid. `settle` rounds up, because there the user pays. In `redeem_from` the target can lose up to one minimum unit of value.

| At 1.0850000 | Result |
|---|---|
| Sell 1,000 bonds | 1,082.8300000 PTSI, fee 2.1700000 |
| Sell 1 unit | 1 unit |
| Redeem 100 PTSI | 92.0737327 bonds, fee 0.0921659 |
| Redeem 3 units | 1 unit, fee 1 unit |
| Redeem 1 unit | `AmountTooSmall` |
| Close a debt of 976.50 | 918 bonds |

## Redeeming from a position

`redeem_from` exists so that PTSI can be exchanged for bonds even when the reserve is empty. It needs both:

- **The reserve is not enough**: `reserve < gross`. Otherwise the answer is `ReserveSufficient`, and the caller must use `redeem`.
- **The target is close to its limit**: its debt is above 80% of what its collateral is worth at `redeem_price` (exactly 80% is not enough). It must also have collateral and not be halted. Otherwise the answer is `TargetNotEligible`.

The second rule protects whoever borrows with a margin: `redeem_from` cannot take the bonds of a position at 80% or below. `exit` measures the 80% at the lowest official value of thirty days, so it reaches a loan that is under the line by as much as the value rose in those days: about 0.25% of the value in an ordinary month, so a loan at 79.85% but not one at 79.75% (`vault/src/test/report_limits.rs::the_exit_reaches_a_loan_just_under_the_line_and_it_can_still_be_repaid`). After a reporter walked the value down it is as much as they walked it. A target that is reached loses bonds and debt of the same value, so it ends up safer. The amount taken cannot exceed its collateral or what its debt is worth (`NotEnoughBacking`). A caller may name their own position.

The caller chooses the target, because a contract cannot search all positions. Larger redemptions take several calls.

## Settling

Redemptions can burn PTSI that was issued against somebody's debt (`surplus`, see [Invariants](#invariants)). Then less PTSI exists than is owed, and the last borrower cannot repay everything. The rest can only come from `sell` or `mint`, and a pause, the exit-only mode or old data stops both.

`settle(user, amount)` lets that borrower pay with locked bonds:

- **How much.** At most `surplus - sold`, which is the total debt less the PTSI supply: the debt that all the PTSI in existence could not repay. More than that settles up to it, and when there is none the answer is `PtsiExists` and the way is `repay`. It does not matter who holds the PTSI, so nobody can block it by keeping one unit.
- **At what price.** The user gives the bonds that a sale at the lowest official value of the last thirty days would need for that amount, sale fee included, rounded up. 2.17 PTSI at 1.0850000 cost 2.0040081 bonds.
- **What changes.** The debt and `surplus` fall by `amount`, and the bonds pass from the user's collateral to the reserve. No token moves.
- **When.** Unlike a redemption it needs no oracle, and no recent official value, and works while paused and in exit-only mode. A freeze of the user or of the vault stops it, and so does an unbooked loss.

No debt is forgiven: the vault receives bonds worth more than the debt it cancels. It is a sale and a repayment in one step, and the PTSI between the two is never created. The price has no oracle check, so if the bond is really worth less than the accrual price the reserve takes that difference, on `surplus - sold` at most.

## Closing a position

A position is over the close line when `debt > line`. Exactly at the line is not over it.

`close` needs a price: enough oracle readings, no more than 0.50% away from the accrual price. Without one it fails, and a clock that was running keeps running. It does not need a recent official value. The price contract then answers with the last one plus at most 7 days of accrual, or with the oracle median if that is lower, and the line uses that answer even after 96 hours.

| Position | Clock | Result |
|---|---|---|
| At or under the line | any | The clock is cleared. Nothing else changes |
| Over the line | none | The clock starts. Nothing else changes |
| Over the line | under 24 hours | `NotClosable` |
| Over the line | 24 hours or more | The caller pays the whole debt and receives `seized` bonds |

After closing, the debt is zero, the position stays active, and the user can withdraw the remaining collateral.

Other operations clear the clock too, and emit `over_limit_cleared` when there was one:

- `mint`, `pay` and `withdraw`: they only succeed if the position is within the borrowing limit, which is never above the line with the planned values. If the price contract were set to lend above the line, they would only clear the clock of a position that is not over it.
- `deposit`, `repay`, `settle` and `redeem_from` (for the target), when the position is left without debt.

> **In the source, not on testnet** ([release.md](release.md#the-next-release)): two changes that close most of [S-2](security.md#s-2). The paragraph after them is how testnet works.
>
> - **A part is enough.** `deposit`, `repay`, `agent_topup`, `agent_repay`, `settle` and `redeem_from` or `exit` (for the target) also clear the clock while debt is left, if the position is surely at or under the line: with its bonds at 1% below `nav_accrued()`. No rules of the price contract let `close` count them for less, so a clock is never cleared that `close` would start again. It asks no source. When there is no clock nothing is asked, and if the price contract did not answer, the clock would stay and the operation would go on.
> - **A report runs out.** `close` can use a report for two days after `close_delay_secs`: from 24 to 72 hours after it, on testnet's setting. Later, the call counts as a new report and the owner has a new day. The two days are a constant, `REPORT_LIFE_SECS`: enough for whoever missed the first day, and short enough that an old report does not surprise anybody weeks later.
>
> What is left: a price that recovers and falls again within those three days, without anybody touching the position or calling `close` in between.

**Limit of the clock.** Nothing runs on its own. A position that recovers, because of a new official value or a partial `repay` or `deposit`, keeps its old clock until one of the calls above. If nobody makes one and it goes over the line again later, it can be closed without another 24 hours. That is why `close` on a healthy position is allowed: anyone, the user included, can call it to reset the clock.

### Example

1,000 bonds at 1.0850000 are worth 1,085.00, and their owner borrows the most possible, 976.50.

With the deployed line of 92%, and two points between it and the largest loan:

| When | Price | Borrowing limit | Close line | What `close` does |
|---|---:|---:|---:|---|
| Friday | 1.0850000 | 976.50 | 998.20 | Nothing |
| Sunday, 42 h without a report | 1.0850000 | 922.25 | 998.20 | Nothing. Borrowing one more unit fails with `AboveLimit` |
| 100 h without a report | 1.0850000 | 0 | 998.20 | Nothing. Borrowing fails with `StalePrice` |
| A report 0.46% lower | 1.0800000 | 972.00 | 993.60 | Nothing: still under the line |
| Later reports, 2.30% lower in all | 1.0600000 | 954.00 | 975.20 | Starts the clock |
| 23 h 59 min 59 s later | 1.0600000 | | 975.20 | `NotClosable` |
| 24 h later | 1.0600000 | | 975.20 | The caller pays 976.50 PTSI and gets 939.6509433 bonds, worth 996.03. The owner keeps 60.3490567 |

Repaying 1.30 PTSI or adding 1.3330599 bonds before that puts it back at the line, and the next `close` stops the clock.

### Why the line protects the vault

The falling limit exists to stop new debt against an old price. It says nothing about whether an existing debt is covered. That depends only on what the bonds are worth:

- A close burns `debt` PTSI and pays out bonds worth `debt * (1 + bonus)`. At the line that is `line * (1 + bonus)` of the value of the collateral. The constructor refuses a line and a bonus that make this more than 100%.
- On testnet the line is 92% and the bonus 2%: a close at the line pays out `0.92 * 1.02 = 93.84%` of the value, so the bonds of the position pay for all of it and at least 6.16% stays with the user.
- The value can fall between the line and the close. The close still pays the debt and the whole bonus while `debt <= value / 1.02`. From the line, that is a fall of up to about 6.2%.
- Between about 6.2% and 8%, `seized` is all the collateral. The vault still recovers the whole debt, and the caller earns less than 2%.

In general, from a line `L` with a bonus `b`, the whole bonus is covered for a fall of up to `1 - L * (1 + b)`, and the debt for a fall of up to `1 - L`.

**What the rule does not protect against.** A real fall of the price of more than about 6% between the line and the close: that is, within the 24 hours of the clock plus the time until somebody reports the position. Past 6.2% the reward shrinks. Past 8% the bonds are worth less than the debt, nobody gains by closing, and the PTSI issued against the difference is backed only by the rest of the vault.

The same happens while there is no price, because no clock can start and nobody can close. In a fast fall that is likely: the official value moves by at most 1% in 24 hours, or 2% if the admin proposed that five days before, and `close` waits until the reports have caught up with the oracles.

**The margin of whoever borrows the maximum is small.** The borrowing limit on fresh data is 90% and the line 92%. A position at the limit goes over the line when the value of its bonds falls by more than about 2.2%. The gap keeps small price noise, such as the oracle median dipping a little below the accrual price, from starting the clock. The owner then has 24 hours to react, and one `close` once the price is back stops the clock.

## Order of checks

The first check that fails decides the error. The signature always comes first.

| Step | `deposit` | `mint` | `pay` | `repay` | `withdraw` |
|---|---|---|---|---|---|
| 1 | `InvalidAmount` | `InvalidAmount` | `InvalidRecipient` | `InvalidAmount` | `InvalidAmount` |
| 2 | `ExitOnly` | `ExitOnly` | then as `mint` | `RepayExceedsDebt` | `InsufficientCollateral` |
| 3 | `VaultFrozen` | `Paused` | | `InsufficientBalance` | `VaultFrozen` |
| 4 | `PositionFrozen` | `VaultFrozen` | | | `PositionFrozen` |
| 5 | `InsufficientBalance` | `PositionFrozen` | | | `UnbookedLoss` |
| 6 | | `UnbookedLoss` | | | `StalePrice` (only with debt) |
| 7 | | `StalePrice` | | | price errors (only with debt) |
| 8 | | `PriceDeviation`, `NotEnoughOracles` | | | `AboveLimit` (only with debt) |
| 9 | | `AboveLimit` | | | |
| 10 | | `AccountCapExceeded` | | | |
| 11 | | `TotalCapExceeded` | | | |

| Step | `sell` | `redeem` | `redeem_from` | `close` |
|---|---|---|---|---|
| 1 | `InvalidAmount` | `InvalidAmount` | as `redeem`, 1 to 7 | `VaultFrozen` |
| 2 | `ExitOnly` | `VaultFrozen` | | `PositionFrozen` |
| 3 | `Paused` | `PositionFrozen` | | `UnbookedLoss` |
| 4 | `VaultFrozen` | `UnbookedLoss` | | `PriceDeviation`, `NotEnoughOracles` |
| 5 | `PositionFrozen` | `PriceDeviation`, `NotEnoughOracles` | | `NotClosable` |
| 6 | `UnbookedLoss` | `AmountTooSmall` | | `InsufficientBalance` |
| 7 | `StalePrice` | `InsufficientBalance` | | |
| 8 | `PriceDeviation`, `NotEnoughOracles` | `NotEnoughBacking` | `ReserveSufficient` | |
| 9 | `AmountTooSmall` | | `TargetNotEligible` | |
| 10 | `InsufficientBalance` | | `NotEnoughBacking` | |
| 11 | `TotalCapExceeded` | | | |

- `repay`, `agent_repay` and `settle` take more than is owed as an order to pay everything, and answer `RepayExceedsDebt` only when nothing is owed.
- `settle`: `InvalidAmount`, `RepayExceedsDebt`, `VaultFrozen`, `PositionFrozen`, `UnbookedLoss`, `PtsiExists`, `InsufficientCollateral`.
- In a redemption, `PositionFrozen` means that the bond issuer froze the caller.
- `sell`, `redeem` and `redeem_from` answer `MathOverflow` before `InsufficientBalance` for amounts whose value does not fit in 128 bits.
- In `close` it means that the position is halted or that the bond issuer froze the caller. A frozen caller cannot start or clear a clock either.
- `StalePrice` means `max_ltv_bps()` is 0. The vault checks it itself because `mint_price()` does not fail on old data. `close` and the redemptions never answer it.
- Any failure of `mint_price()` or `redeem_price()` other than `PriceDeviation` is reported as `NotEnoughOracles`.
- A position is halted when its stored state is `Frozen` or when the bond reports the user as frozen. `position` shows both as `Frozen`.

What still works in each situation:

| Situation | `deposit` | `mint`, `pay` | `repay` | `withdraw` without debt | `withdraw` with debt |
|---|---|---|---|---|---|
| Paused | yes | no | yes | yes | yes |
| Stale data, or no valid price | yes | no | yes | yes | no |
| User frozen by the issuer | no | no | yes | no | no |
| Vault frozen by the issuer | no | no | yes | no | no |
| Exit-only | no | no | yes | yes | yes |
| A loss is unbooked | yes | no | yes | no | no |

| Situation | `sell` | `redeem`, `redeem_from` | `close` |
|---|---|---|---|
| Paused | no | yes | yes |
| Stale data | no | yes | yes |
| No valid price | no | no | no |
| User, or whoever calls `redeem`, `redeem_from` or `close`, frozen by the issuer | no | no | no |
| Vault frozen by the issuer | no | no | no |
| Exit-only | no | yes | yes |
| A loss is unbooked | no | no | no |

`sync_freeze` works in all of them. `exit` and `settle` work where `redeem` does, and without a valid price too. `agent_topup` is like `deposit`, and `agent_repay` like `repay`.

## Error codes

| Code | Name | When |
|---:|---|---|
| 1 | `NotAuthorized` | The caller is not the agent of that user. See also below |
| 2 | `InvalidAmount` | Zero or negative |
| 3 | `InsufficientBalance` | The wallet holds less than the amount |
| 4 | `AboveLimit` | The collateral does not allow that much debt |
| 5 | `StalePrice` | Official value too old |
| 6 | `PriceDeviation` | Accrual price and oracles disagree |
| 7 | `NotEnoughOracles` | No usable price |
| 8 | `PositionFrozen` | The user is frozen |
| 9 | `VaultFrozen` | The vault is frozen |
| 10 | `InsufficientCollateral` | More than was deposited |
| 11 | `RepayExceedsDebt` | Nothing is owed. In the contracts before 2026-12-30, also more than is owed |
| 12 | `NotEnoughBacking` | Not enough bonds in the reserve, or in the target, to redeem |
| 13 | `AmountTooSmall` | Worth nothing after rounding |
| 14 | `InvalidRecipient` | Paying the vault itself, or naming the vault or oneself as agent |
| 15 | `AgentLimitExceeded` | More than the agent may move at once, or today |
| 16 | `AgentExpired` | The permission of the agent ended |
| 20 | `NothingPending` | Cancelling or accepting a new admin when none is proposed |
| 21 | `TooEarly` | Accepting to be the admin before the five days have passed |
| 300 | `Paused` | The admin paused issuance |
| 301 | `AccountCapExceeded` | The user's debt would be above the cap |
| 302 | `TotalCapExceeded` | Total debt plus `sold` would be above the cap |
| 303 | `InvalidConfig` | Bad constructor arguments |
| 304 | `MathOverflow` | A result does not fit in 128 bits |
| 305 | `TargetNotEligible` | `redeem_from` cannot take bonds from this position |
| 306 | `NotClosable` | Reported over the close line less than 24 hours ago |
| 307 | `ReserveSufficient` | The reserve covers the redemption: use `redeem` |
| 308 | `ExitOnly` | The admin only lets value out |
| 309 | `UnbookedLoss` | Bonds are missing, and it is not settled who pays for them |
| 310 | `PtsiExists` | `settle` when all the debt can be repaid with the PTSI that exists. In the contracts before 2026-12-30, also for more than what cannot |

A missing signature is refused by the network with an authorization error (`Error(Context, InvalidAction)`), not with code 1.

When a contract called by the vault refuses, its own code reaches the caller. The case to expect is code 1 from the bond, when the bond requires authorization and the user or the vault is not on its allowlist. The other is code 100 from the bond (`InsufficientBalance` of the token library, not code 3): the vault no longer holds the bonds it has to pay, because there is a shortfall.

## Events

`deposited`, `minted`, `paid`, `repaid`, `withdrawn`, `issuance_paused`, `issuance_resumed`. The first five have the user as a topic (`paid` also has the recipient) and carry the amount and the resulting debt or collateral. `minted` and `paid` also carry the price used. The constructor emits none.

`settled` has the user as a topic and carries the amount, the bonds given, the resulting collateral and debt, and the price.

`sold`, `redeemed` and `redeemed_from` carry the amount, what was paid out, the fee and the price; `redeemed_from` also has the target as a topic, with the collateral and debt it lost. `close` emits `over_limit_started`, or `over_limit_cleared` followed by `position_closed`, or nothing when there was no clock to clear. Every other operation that stops a clock emits `over_limit_cleared` before its own event.

The events of `sync_freeze`, `write_off_loss`, `release_position` and `set_exit_only` are in [freeze.md](freeze.md#events), and those of the agent in [agent.md](agent.md#events).

## Invariants

The property test checks these after every step of random sequences with three users, and compares each result with a second implementation of the rules.

1. `ptsi.total_supply() + totals.surplus == totals.debt + totals.sold`, exactly. Anyone can check it with two reads.
2. Bonds held by the vault plus `shortfall` equal the sum of collateral plus the reserve (`health`), except for the bonds the issuer took and nobody has paid for yet. While any are missing, no bonds leave and no PTSI is issued.
3. No successful `mint`, `pay` or `withdraw` leaves a position with debt above its borrowing limit.
4. A user's collateral moves only through that user's calls, a top-up by their agent, a `redeem_from` that names them or a `close` on them, by the exact amounts above. The only other way is a `sync_freeze` on that user while the issuer has them frozen and bonds are missing.
5. The bonds held, valued at `nav_accrued`, plus those the issuer took and did not return, are worth at least the PTSI supply, as long as the official value does not fall.
6. No payout is worth more than what was paid in, except the bonus of `close`.

**What `surplus` is.** PTSI burned by redemptions that cancelled neither debt nor `sold`. It is debt that can only be repaid with PTSI obtained by selling bonds to the vault, or with [`settle`](#settling). It is never PTSI without backing: the supply is lower than the books, not higher.

It exists because the reserve is worth more than the PTSI its sales issued: it keeps the sale fee, the redemption fees and the accrual. Example: selling 1,000 bonds issues 1,082.83 PTSI, and redeeming those 1,000 bonds burns 1,085.00. The other 2.17 were issued against somebody's debt, so `sold` stops at zero and `surplus` grows by 2.17. Rounding in `redeem_from` adds a unit or two. Only `settle` lowers `surplus`.

The property test tracks what the issuer took, on its own, and checks that the difference in invariant 2 is exactly that at every step. Bonds sent to the vault directly are the same difference with the opposite sign, until the next `sync_freeze`.

## External calls and reentrancy

Soroban refuses any call to a contract that is already on the call stack, at any depth, even a read and even through `try_`. While the vault runs, nothing it calls can call the vault. A test does this with a hostile price contract.

That leaves two questions:

- **Can another contract see or use a half-finished state?** Every operation reads and checks first, writes the position and the totals together, and calls the token last. The oracles are the only outside code in the path, and the price is read before any write.
- **Can a failed token call leave the write behind?** No. The token calls are not `try_` calls, so a failure reverts the whole operation. `mint_price()` and `redeem_price()` are the only `try_` calls, and their failure is always returned as an error.

The bond, PTSI and price addresses are fixed in the constructor and trusted.

Token calls the vault makes as itself (`mint`, `burn_from_vault`, returning bonds) are authorized because the vault is the direct caller. No key can sign them.

## Storage

One persistent entry per position; one more for each position that lost collateral to a clawback, and for each agent; administrator, addresses, configuration, flags, totals and shortfall in the instance.

### How long storage lives

Soroban charges rent for storage, paid in advance. Each entry has a time to live, in ledgers of about 5 seconds, that somebody has to extend.

- An operation extends the instance and the entries it writes to about 30 days (518,400 ledgers), but only if less than about 7 days (120,960 ledgers) remain. If the network's maximum were lower, that maximum is used.
- Reading (`position`, `health` and the other views) extends nothing.
- A new entry starts with the network's minimum for persistent entries, if that is longer. The minimum can change by vote. The official page gives 2,073,600 ledgers (about 120 days) for mainnet on 2 November 2026. With a minimum like that, the 30 days only matter once the first period is nearly over.

**If nobody touches a position for longer than that, it is archived, not deleted.** The bonds stay in the vault, the debt is still owed, and the totals still count both. As the [official documentation](https://developers.stellar.org/docs/learn/fundamentals/contract-development/storage/state-archival) describes it:

- An archived entry cannot be read or written until it is restored. A transaction that uses it without restoring it fails before the contract runs, so the vault never mistakes an archived position for an empty one.
- Since protocol 23, a transaction can restore the entries it needs before it runs. Simulating it normally fills in that list. `RestoreFootprintOp` does it separately. Whoever sends the transaction pays the rent and the fee.
- A restored entry starts with the network's minimum lifetime.
- Any account can extend any entry with `ExtendFootprintTTLOp`, without permission, so an operator can keep the vault and its positions alive.

The same applies to the vault itself: after a long time without any operation, the first one also has to restore the instance and the code.

PTSI and the price contract follow the same rule for their own instance. PTSI renews it when the vault mints or burns, not on transfers. The price contract renews it with every report and every change by its admin.

The trade-off: extending to the maximum made the first operations after a deployment expensive (about 45.8 XLM for the first deposit on testnet). With 30 days each operation pays less, and a position that is left alone for a long time costs a restoration to whoever uses it next. That includes whoever calls `redeem_from` or `close` on it.

`save` is the only function that writes a position, and it always writes the totals with it.

## Not implemented yet

- The `Closed` state exists in the types. Nothing stores it.

## Differences from the mock

- The mock has no caps and no pause. Here `sell` and `mint` count `sold` towards the total cap, and `mint`, `pay` and `sell` stop while paused.
- The mock's `close` is a method of `MockWorld` that only [Break It](break-it.md#closing-a-loan-over-the-line) uses, not an operation of `PotosiClient`. Only `close` itself clears its clock: the other calls that do so here do not touch it there.
- The mock has no `settle`: it does not track `surplus`.
- `write_off_loss`, `release_position` and `set_exit_only` are demo controls of `MockWorld`, which ask for no signature. They are not operations of `PotosiClient`.
- The issuer's clawback and the return of bonds are demo controls too. The mock bond has no allowlist, so it never refuses a transfer for lack of authorization.
- The allowance for agent top-ups expires at a time in the mock. The bond counts it in ledgers, so on testnet the app converts the time, at about 5 seconds per ledger.
- The mock emits no events and has no `MathOverflow`.

## Known limits

- **Clawback.** The vault cannot tell whose bonds were taken. Exits stop until the loss is booked, which can need the admin. A shortfall falls on whoever leaves last. See [freeze.md](freeze.md#what-risk-remains).
- **Redemptions can run out of targets.** With an empty reserve and every position at 80% or below, PTSI cannot be redeemed, although the bonds exist. It can still be used to repay debt, or be redeemed once somebody sells bonds to the vault or a position goes above 80%.
- **Sales have no margin** beyond their fee. A sale issues PTSI for 99.8% of the mint price. If the official value then falls, the reserve can be worth less than the PTSI it issued, and somebody who expected the fall can gain by selling before it and redeeming after it.
- **A fall in the official value** of more than 8% from the close line leaves a position with less collateral than debt. `close` then pays the caller less than the debt, so nobody has a reason to call it. See [why the line protects the vault](#why-the-line-protects-the-vault).
- **Redemptions need the oracles.** When too few answer, or they disagree with the official value by more than 0.50%, `redeem` waits until that ends or the admin has replaced the sources, five days later. `exit` goes on, at 0.50% more. Repaying, withdrawing what owes nothing and `settle` go on.
- **Fixed configuration.** The caps, the fees and the three addresses cannot be changed, and the code cannot be upgraded.
- **Price contract.** The vault trusts its price and borrowing limit without bounds of its own. Only the close line is the vault's.
- **Very large positions.** Above about 1.7 x 10^20 bonds the value does not fit in 128 bits, and `mint` answers `MathOverflow`. The collateral can still be withdrawn if there is no debt.
- **Bond interface.** The bond must have `authorized(id)`, as every Stellar Asset Contract and the test bond do. Without it every operation fails. [Whose freeze counts](security.md#whose-freeze-counts) says who is asked about.
- **Codes of a Stellar asset.** If the bond itself refuses something, its code reaches the caller unchanged. With the test bond those codes are 1, 100, 101 and 200. A Stellar asset uses others, and they mean something else in the table above: 9 is a missing allowance in `agent_topup`, 10 a vault short of bonds, and 13 an account without a trustline. The app would show the wrong message for them.
- **Exact transfers.** The vault assumes the bond moves exactly the amount asked for. A bond that charges a fee on transfers would break invariant 2.
- **PTSI sent to a wrong address** is lost, like any token. `pay` only refuses the vault. The debt stays.

## Build and test

The vault's tests run against the compiled bond, PTSI and price contracts. `contracts/test-wasm` compiles them during `cargo test`, so nothing has to be built first:

```bash
cd contracts/vault
cargo test                   # includes 500 random sequences, and the main flows on the compiled vault
cargo test -- --ignored      # 10,000 sequences
stellar contract build       # the Wasm to deploy; needs the stellar CLI
```

| Crate | `soroban-sdk` | Other |
|---|---|---|
| `contracts/ptsi` | `=28.0.0` | `stellar-tokens` `=0.8.0`, which is built against 28 |
| `contracts/vault` | `=29.0.1` | `proptest` (tests only) |
