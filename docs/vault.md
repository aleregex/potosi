# Vault and PTSI

`contracts/vault` holds tokenized Treasury bonds as collateral and issues PTSI against them. `contracts/ptsi` is the PTSI token.

A user deposits bonds, receives PTSI up to a limit, and gets the bonds back after repaying. Anyone can also sell bonds to the vault for PTSI, or redeem PTSI for bonds.

There is no instant liquidation. When the limit falls below a position's debt, the position can no longer mint or withdraw, and it can always repay. If it stays above the limit for 24 hours after somebody reports it, anyone can pay its debt and take bonds of that value plus 2%; the rest of the collateral stays with the user.

All amounts and prices have 7 decimals. The rules, the integers and the rejections are those of `lib/potosi/mock/world.ts`, except where [Differences from the mock](#differences-from-the-mock) says otherwise.

## PTSI

A SEP-41 token named "Potosi Dollar", symbol "PTSI", 7 decimals, built on OpenZeppelin `stellar-tokens` with its total supply extension.

| Function | Who | Notes |
|---|---|---|
| `balance`, `allowance`, `decimals`, `name`, `symbol`, `total_supply`, `vault` | anyone | Reads |
| `transfer`, `approve`, `transfer_from` | holder or approved spender | SEP-41 |
| `set_vault(vault)` | admin | Once. The address must be a deployed contract. It can never change |
| `mint(to, amount)` | vault | |
| `burn_from_vault(from, amount)` | vault | Does not ask `from` for a signature: the vault already did, in `repay`, `redeem`, `redeem_from` and `close` |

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
| `withdraw(user, amount)` | user | Collateral returns to the wallet |
| `sell(user, bond_amount)` | user, including the bond transfer inside | Wallet bonds go to the reserve, and the user receives new PTSI. No debt |
| `redeem(caller, ptsi_amount)` | caller | Burns PTSI and pays bonds from the reserve |
| `redeem_from(caller, ptsi_amount, target)` | caller | The same when the reserve is not enough. The rest comes from `target` |
| `close(caller, user)` | caller | Reports a position above its limit, and closes it 24 hours later |
| `pause()`, `unpause()` | admin | Stops and resumes `mint`, `pay` and `sell` only |
| `position(user)` | nobody | `collateral`, `debt`, `state` |
| `over_limit_since(user)` | nobody | When the position was reported above its limit, if it was |
| `totals()` | nobody | Total collateral, total debt, reserve, `sold` (PTSI issued by sales and not redeemed yet) and `surplus` (see [Invariants](#invariants)) |
| `health()` | nobody | `bonds_expected` (collateral plus reserve), `bonds_held`, `shortfall` (always 0 for now), `frozen` (the vault, by the bond issuer) |
| `admin()`, `contracts()`, `config()`, `paused()` | nobody | Configuration |

The constructor takes `admin, bond, ptsi, price, config`. It refuses negative caps, basis points above 10,000, the same contract as bond and PTSI, and tokens without 7 decimals.

| `config` field | Planned value | Meaning |
|---|---:|---|
| `account_cap` | | Largest debt of one user. 0 means no cap |
| `total_cap` | | Largest total debt plus `sold`. 0 means no cap |
| `sell_fee_bps` | 20 | Fee of `sell`, in PTSI that is never issued |
| `redeem_fee_bps` | 10 | Fee of a redemption, in bonds that stay in the reserve |
| `redeem_from_min_ltv_bps` | 8000 | `redeem_from` only reaches positions with debt above this share of their value |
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
sell:         paid  = floor(bonds * nav_accrued * (10^4 - sell_fee_bps) / (10^7 * 10^4))
redeem:       gross = floor(ptsi * 10^7 / nav_accrued)
              out   = floor(gross * (10^4 - redeem_fee_bps) / 10^4)
              fee   = gross - out
redeem_from:  taken = gross - reserve                      (bonds, from the target's collateral)
              debt lowered = floor(taken * nav_accrued / 10^7)
close:        seized = min(collateral, floor(debt * (10^4 + close_bonus_bps) * 10^7 / (mint_price * 10^4)))
```

- Sales and redemptions use the same price, `nav_accrued`: the official value plus accrual. A sale also needs valid issuance terms, so it stops on old data or when the oracles disagree, but the oracles do not change its price.
- Selling and redeeming at once loses both fees. It can never profit while the price is the same.
- `redeem` takes `gross` from the reserve and returns `fee`. `redeem_from` uses up the reserve and leaves `fee` in it.
- Every division rounds down, against whoever is being paid. In `redeem_from` the target can lose up to one minimum unit of value.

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
- **The target is close to its limit**: its debt is above 80% of what its collateral is worth at `nav_accrued` (exactly 80% is not enough). It must also have collateral and not be halted. Otherwise the answer is `TargetNotEligible`.

The second rule protects whoever borrows with a margin: nobody can take the bonds of a position at 80% or below. A target that is reached loses bonds and debt of the same value, so it ends up safer. The amount taken cannot exceed its collateral or what its debt is worth (`NotEnoughBacking`). A caller may name their own position.

The caller chooses the target, because a contract cannot search all positions. Larger redemptions take several calls.

## Closing a position

`close` needs a trustworthy price and data of at most 96 hours. A position is never closed without them.

| Position | Clock | Result |
|---|---|---|
| Within its limit | any | The clock is cleared. Nothing else changes |
| Above its limit | none | The clock starts. Nothing else changes |
| Above its limit | under 24 hours | `NotClosable` |
| Above its limit | 24 hours or more | The caller pays the whole debt and receives `seized` bonds |

After closing, the debt is zero, the position stays active, and the user can withdraw the remaining collateral.

Other operations clear the clock too, and emit `over_limit_cleared` when there was one:

- `mint`, `pay` and `withdraw`, always: they only succeed if the position is within its limit.
- `deposit`, `repay` and `redeem_from` (for the target), when the position is left without debt.

**Limit of the clock.** Nothing runs on its own. A position that recovers, because of a new official value or a partial `repay` or `deposit`, keeps its old clock until one of the calls above. If nobody makes one and it goes above the limit again later, it can be closed without another 24 hours. That is why `close` on a healthy position is allowed: anyone, the user included, can call it to reset the clock.

## Order of checks

The first check that fails decides the error. The signature always comes first.

| Step | `deposit` | `mint` | `pay` | `repay` | `withdraw` |
|---|---|---|---|---|---|
| 1 | `InvalidAmount` | `InvalidAmount` | `InvalidRecipient` | `InvalidAmount` | `InvalidAmount` |
| 2 | `VaultFrozen` | `Paused` | then as `mint` | `RepayExceedsDebt` | `InsufficientCollateral` |
| 3 | `PositionFrozen` | `VaultFrozen` | | `InsufficientBalance` | `VaultFrozen` |
| 4 | `InsufficientBalance` | `PositionFrozen` | | | `PositionFrozen` |
| 5 | | `StalePrice` | | | `StalePrice` (only with debt) |
| 6 | | `PriceDeviation`, `NotEnoughOracles` | | | price errors (only with debt) |
| 7 | | `AboveLimit` | | | `AboveLimit` (only with debt) |
| 8 | | `AccountCapExceeded` | | | |
| 9 | | `TotalCapExceeded` | | | |

| Step | `sell` | `redeem` | `redeem_from` | `close` |
|---|---|---|---|---|
| 1 | `InvalidAmount` | `InvalidAmount` | as `redeem`, 1 to 5 | `VaultFrozen` |
| 2 | `Paused` | `VaultFrozen` | | `PositionFrozen` |
| 3 | `VaultFrozen` | `PositionFrozen` | | `StalePrice` |
| 4 | `PositionFrozen` | `AmountTooSmall` | | `PriceDeviation`, `NotEnoughOracles` |
| 5 | `StalePrice` | `InsufficientBalance` | | `NotClosable` |
| 6 | `PriceDeviation`, `NotEnoughOracles` | `NotEnoughBacking` | `ReserveSufficient` | `InsufficientBalance` |
| 7 | `AmountTooSmall` | | `TargetNotEligible` | |
| 8 | `InsufficientBalance` | | `NotEnoughBacking` | |
| 9 | `TotalCapExceeded` | | | |

- In a redemption, `PositionFrozen` means that the bond issuer froze the caller.
- `sell`, `redeem` and `redeem_from` answer `MathOverflow` before `InsufficientBalance` for amounts whose value does not fit in 128 bits.
- In `close` it means that the position is halted or that the bond issuer froze the caller. A frozen caller cannot start or clear a clock either.
- `StalePrice` means `max_ltv_bps()` is 0. The vault checks it itself because `mint_price()` does not fail on old data.
- Any failure of `mint_price()` other than `PriceDeviation` is reported as `NotEnoughOracles`.
- A position is halted when its stored state is `Frozen` or when the bond reports the user as frozen. `position` shows both as `Frozen`.

What still works in each situation:

| Situation | `deposit` | `mint`, `pay` | `repay` | `withdraw` without debt | `withdraw` with debt |
|---|---|---|---|---|---|
| Paused | yes | no | yes | yes | yes |
| Stale data, or no valid price | yes | no | yes | yes | no |
| User frozen by the issuer | no | no | yes | no | no |
| Vault frozen by the issuer | no | no | yes | no | no |

| Situation | `sell` | `redeem`, `redeem_from` | `close` |
|---|---|---|---|
| Paused | no | yes | yes |
| Stale data, or no valid price | no | yes | no |
| User, or whoever calls `redeem`, `redeem_from` or `close`, frozen by the issuer | no | no | no |
| Vault frozen by the issuer | no | no | no |

## Error codes

| Code | Name | When |
|---:|---|---|
| 1 | `NotAuthorized` | See below |
| 2 | `InvalidAmount` | Zero or negative |
| 3 | `InsufficientBalance` | The wallet holds less than the amount |
| 4 | `AboveLimit` | The collateral does not allow that much debt |
| 5 | `StalePrice` | Official value too old |
| 6 | `PriceDeviation` | Accrual price and oracles disagree |
| 7 | `NotEnoughOracles` | No usable price |
| 8 | `PositionFrozen` | The user is frozen |
| 9 | `VaultFrozen` | The vault is frozen |
| 10 | `InsufficientCollateral` | More than was deposited |
| 11 | `RepayExceedsDebt` | More than is owed |
| 12 | `NotEnoughBacking` | Not enough bonds in the reserve, or in the target, to redeem |
| 13 | `AmountTooSmall` | Worth nothing after rounding |
| 14 | `InvalidRecipient` | Paying the vault itself |
| 300 | `Paused` | The admin paused issuance |
| 301 | `AccountCapExceeded` | The user's debt would be above the cap |
| 302 | `TotalCapExceeded` | Total debt plus `sold` would be above the cap |
| 303 | `InvalidConfig` | Bad constructor arguments |
| 304 | `MathOverflow` | A result does not fit in 128 bits |
| 305 | `TargetNotEligible` | `redeem_from` cannot take bonds from this position |
| 306 | `NotClosable` | Reported above its limit less than 24 hours ago |
| 307 | `ReserveSufficient` | The reserve covers the redemption: use `redeem` |

A missing signature is refused by the network with an authorization error (`Error(Context, InvalidAction)`), not with code 1.

When a contract called by the vault refuses, its own code reaches the caller. The case to expect is code 1 from the bond, when the bond requires authorization and the user or the vault is not on its allowlist.

## Events

`deposited`, `minted`, `paid`, `repaid`, `withdrawn`, `issuance_paused`, `issuance_resumed`. The first five have the user as a topic (`paid` also has the recipient) and carry the amount and the resulting debt or collateral. `minted` and `paid` also carry the price used. The constructor emits none.

`sold`, `redeemed` and `redeemed_from` carry the amount, what was paid out, the fee and the price; `redeemed_from` also has the target as a topic, with the collateral and debt it lost. `close` emits `over_limit_started`, or `over_limit_cleared` followed by `position_closed`, or nothing when there was no clock to clear. Every other operation that stops a clock emits `over_limit_cleared` before its own event.

## Invariants

The property test checks these after every step of random sequences with three users, and compares each result with a second implementation of the rules.

1. `ptsi.total_supply() + totals.surplus == totals.debt + totals.sold`, exactly. Anyone can check it with two reads.
2. Bonds held by the vault equal the sum of collateral plus the reserve (`health`).
3. No successful `mint`, `pay` or `withdraw` leaves a position with debt above its limit.
4. A user's collateral moves only through that user's calls, a `redeem_from` that names them or a `close` on them, by the exact amounts above.
5. The bonds held, valued at `nav_accrued`, are worth at least the PTSI supply, as long as the official value does not fall.
6. No payout is worth more than what was paid in, except the bonus of `close`.

**What `surplus` is.** PTSI burned by redemptions that cancelled neither debt nor `sold`. It is debt that can only be repaid with PTSI obtained by selling bonds to the vault. It is never PTSI without backing: the supply is lower than the books, not higher.

It exists because the reserve is worth more than the PTSI its sales issued: it keeps the sale fee, the redemption fees and the accrual. Example: selling 1,000 bonds issues 1,082.83 PTSI, and redeeming those 1,000 bonds burns 1,085.00. The other 2.17 were issued against somebody's debt, so `sold` stops at zero and `surplus` grows by 2.17. Rounding in `redeem_from` adds a unit or two. `surplus` never goes down.

Invariant 2 stops holding if the issuer claws bonds back from the vault, or if someone sends bonds to it directly. The first is not booked yet; the second only leaves extra bonds that nobody can claim.

## External calls and reentrancy

Soroban refuses any call to a contract that is already on the call stack, at any depth, even a read and even through `try_`. While the vault runs, nothing it calls can call the vault. A test does this with a hostile price contract.

That leaves two questions:

- **Can another contract see or use a half-finished state?** Every operation reads and checks first, writes the position and the totals together, and calls the token last. The oracles are the only outside code in the path, and the price is read before any write.
- **Can a failed token call leave the write behind?** No. The token calls are not `try_` calls, so a failure reverts the whole operation. `mint_price()` is the only `try_` call, and its failure is always returned as an error.

The bond, PTSI and price addresses are fixed in the constructor and trusted.

Token calls the vault makes as itself (`mint`, `burn_from_vault`, returning bonds) are authorized because the vault is the direct caller. No key can sign them.

## Storage

One persistent entry per position; administrator, addresses, caps, pause flag and totals in the instance. Every operation extends the position it touches and the instance to the network's maximum lifetime. An entry that still expires is archived, not lost, and can be restored.

`save` is the only function that writes a position, and it always writes the totals with it.

## Not implemented yet

- `sync_freeze` and the accounting of missing bonds: `health().shortfall` is always 0, and a clawback shows only as `bonds_held` below `bonds_expected`.
- The agent permission.
- The `Closed` and `Frozen` states exist in the types. Nothing stores them.

## Differences from the mock

- `redeem` uses the reserve only. The mock goes on to the positions with the lowest coverage by itself; here the caller names one with `redeem_from`, under the 80% rule.
- `sell` uses the accrual price.
- `sell` and `mint` count `sold` towards the total cap, and `sell` stops while paused. The mock has no caps and no pause.
- `close` does not exist in the mock.
- The mock has no `MathOverflow`.

## Known limits

- **Clawback.** Until `sync_freeze` exists, no operation notices missing bonds. Users who withdraw first get theirs in full and the last ones cannot.
- **Redemptions can run out of targets.** With an empty reserve and every position at 80% or below, PTSI cannot be redeemed, although the bonds exist. It can still be used to repay debt, or be redeemed once somebody sells bonds to the vault or a position goes above 80%.
- **Sales have no margin.** A sale issues PTSI for 99.8% of the accrual price, even when the oracle median is up to 0.50% lower. Somebody who buys bonds at that lower price can sell them to the vault at a profit. If the official value then falls, the reserve can be worth less than the PTSI it issued, and somebody who expected the fall can gain by selling before it and redeeming after it.
- **A fall in the official value** can leave a position with less collateral than debt. `close` then pays the caller less than the debt, so nobody has a reason to call it.
- **Fixed configuration.** The caps, the fees, the admin and the three addresses cannot be changed, and the code cannot be upgraded.
- **Price contract.** The vault trusts its price and limit without bounds of its own.
- **Very large positions.** Above about 1.7 x 10^20 bonds the value does not fit in 128 bits, and `mint` answers `MathOverflow`. The collateral can still be withdrawn if there is no debt.
- **Bond interface.** The bond must have `is_frozen(addr)`, as the test bond does. A bond without it needs an adapter.
- **Exact transfers.** The vault assumes the bond moves exactly the amount asked for. A bond that charges a fee on transfers would break invariant 2.
- **PTSI sent to a wrong address** is lost, like any token. `pay` only refuses the vault. The debt stays.

## Build and test

The vault's tests run against the compiled bond, PTSI and price contracts, so build those first. From the repository root:

```bash
(cd contracts/bond && stellar contract build)
(cd contracts/price && stellar contract build)
(cd contracts/ptsi && cargo test && stellar contract build)
cd contracts/vault
cargo test                   # includes 500 random sequences
stellar contract build
cargo test -- --ignored      # 10,000 sequences, and the main flows on the compiled vault
```

| Crate | `soroban-sdk` | Other |
|---|---|---|
| `contracts/ptsi` | `=28.0.0` | `stellar-tokens` `=0.8.0`, which is built against 28 |
| `contracts/vault` | `=29.0.1` | `proptest` (tests only) |
