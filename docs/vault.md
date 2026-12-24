# Vault and PTSI

`contracts/vault` holds tokenized Treasury bonds as collateral and issues PTSI against them. `contracts/ptsi` is the PTSI token.

A user deposits bonds, receives PTSI up to a limit, and gets the bonds back after repaying. Nobody is liquidated: when the limit falls below a position's debt, the position can no longer mint or withdraw, and it can always repay.

All amounts and prices have 7 decimals. The rules, the integers and the rejections are those of `lib/potosi/mock/world.ts`.

## PTSI

A SEP-41 token named "Potosi Dollar", symbol "PTSI", 7 decimals, built on OpenZeppelin `stellar-tokens` with its total supply extension.

| Function | Who | Notes |
|---|---|---|
| `balance`, `allowance`, `decimals`, `name`, `symbol`, `total_supply`, `vault` | anyone | Reads |
| `transfer`, `approve`, `transfer_from` | holder or approved spender | SEP-41 |
| `set_vault(vault)` | admin | Once. The address must be a deployed contract. It can never change |
| `mint(to, amount)` | vault | |
| `burn_from_vault(from, amount)` | vault | Does not ask `from` for a signature: the vault already did, in `repay` |

- The admin has no power after `set_vault`.
- The standard `burn` and `burn_from` do not exist. If holders could burn, the supply would stop matching the debt.

Errors: `VaultNotSet` 400, `VaultAlreadySet` 401, `VaultNotContract` 402, plus the library's token errors (100 and up).

## Vault functions

| Function | Who signs | Result |
|---|---|---|
| `deposit(user, amount)` | user, including the bond transfer inside | Wallet bonds become collateral |
| `mint(user, amount)` | user | Adds debt, creates PTSI for the user |
| `pay(user, to, amount)` | user | Same as `mint`, delivered to `to` |
| `repay(user, amount)` | user | Burns the user's PTSI, lowers the debt |
| `withdraw(user, amount)` | user | Collateral returns to the wallet |
| `pause()`, `unpause()` | admin | Stops and resumes `mint` and `pay` only |
| `position(user)` | nobody | `collateral`, `debt`, `state` |
| `totals()` | nobody | Total collateral, total debt, reserve |
| `admin()`, `contracts()`, `config()`, `paused()` | nobody | Configuration |

The constructor takes `admin, bond, ptsi, price, config`. `config` has `account_cap` and `total_cap`, both limits on debt where 0 means no cap. It refuses negative caps, the same contract as bond and PTSI, and tokens without 7 decimals.

Deployment order: bond, price and PTSI, then the vault, then `ptsi.set_vault(vault)`.

## Formulas

```
max_debt(collateral) = floor(collateral * mint_price * max_ltv_bps / (10^7 * 10^4))
```

- `mint_price` and `max_ltv_bps` come from the price contract ([price.md](price.md)).
- This is the only division, and it rounds against the user. Every other step is an exact addition or subtraction.
- With an official value of 1.0850000 and fresh data, 1,000 bonds allow 976.5000000 PTSI.

## Order of checks

The first check that fails decides the error. The user's signature always comes first.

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
| 14 | `InvalidRecipient` | Paying the vault itself |
| 300 | `Paused` | The admin paused issuance |
| 301 | `AccountCapExceeded` | The user's debt would be above the cap |
| 302 | `TotalCapExceeded` | Total debt would be above the cap |
| 303 | `InvalidConfig` | Bad constructor arguments |
| 304 | `MathOverflow` | A result does not fit in 128 bits |

A missing signature is refused by the network with an authorization error (`Error(Context, InvalidAction)`), not with code 1.

When a contract called by the vault refuses, its own code reaches the caller. The case to expect is code 1 from the bond, when the bond requires authorization and the user or the vault is not on its allowlist.

## Events

`deposited`, `minted`, `paid`, `repaid`, `withdrawn`, `issuance_paused`, `issuance_resumed`. The first five have the user as a topic (`paid` also has the recipient) and carry the amount and the resulting debt or collateral. `minted` and `paid` also carry the price used. The constructor emits none.

## Invariants

The property test checks these after every step of random sequences with three users, and compares each result with a second implementation of the rules.

1. PTSI total supply equals the sum of all debts.
2. Bonds held by the vault equal the sum of collateral plus the reserve.
3. No successful `mint`, `pay` or `withdraw` leaves a position with debt above its limit.
4. A user's collateral moves only through that user's calls.
5. The collateral, valued at `nav_accrued`, is worth at least the PTSI supply.
6. No rounding favors the user.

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

- `sell`, `redeem`, `close`, `sync_freeze`, the agent permission and `health`.
- The `Closed` state and the reserve exist in the types. Nothing sets them.

## Known limits

- **Clawback.** Until `sync_freeze` exists, the vault does not notice missing bonds. Users who withdraw first get theirs in full and the last ones cannot.
- **Fixed configuration.** The caps, the admin and the three addresses cannot be changed, and the code cannot be upgraded.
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
cargo test -- --ignored      # 10,000 sequences, and the main flow on the compiled vault
```

| Crate | `soroban-sdk` | Other |
|---|---|---|
| `contracts/ptsi` | `=28.0.0` | `stellar-tokens` `=0.8.0`, which is built against 28 |
| `contracts/vault` | `=29.0.1` | `proptest` (tests only) |
