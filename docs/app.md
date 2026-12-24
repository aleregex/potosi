# The app and `PotosiClient`

The web app never talks to a contract directly. Every screen goes through one interface, `PotosiClient` (`lib/potosi/client.ts`). Swapping the implementation swaps the backend without touching a screen.

| Mode | `NEXT_PUBLIC_POTOSI_MODE` | Implementation | Status |
|---|---|---|---|
| Simulated | `mock` (default) | `MockClient` over `MockWorld`, in memory | Working |
| Testnet | `testnet` | `SorobanClient` over the deployed contracts | Not written yet |

## Conventions

- Amounts and prices are `bigint` with 7 decimals (`SCALE = 10_000_000n`). Prices are dollars per bond.
- Times are unix seconds.
- Rounding always favors the vault: what a user receives is rounded down, what a user may owe is capped by a rounded-down limit.
- A rejected call throws a `PotosiError` carrying `errorName`, numeric `code` and a one-sentence `message`. Nothing changes on a rejection.

## The interface

```ts
interface PotosiClient {
  readonly mode: "mock" | "testnet" | "mainnet";
  readonly signer: Address;              // the key that signs
  as(signer: Address): PotosiClient;     // same network, another key

  simulate(operation: Operation): Promise<Effects>;  // dry run, changes nothing
  submit(operation: Operation): Promise<Receipt>;    // applies atomically

  // Named wrappers over submit, one per contract function:
  deposit(user, amount)          mint(user, amount)
  repay(user, amount)            withdraw(user, amount)
  pay(user, to, amount)          sell(user, bondAmount)
  redeem(caller, ptsiAmount)     syncFreeze(user)
  redeemFrom(caller, ptsiAmount, target)
  setAgent(user, agent, limits)  agentTopup(agent, user, amount)
  agentRepay(agent, user, amount)

  // Reads:
  position(user): Promise<Position>    // collateral, debt, state
  balances(address): Promise<Balances> // bond and PTSI in the wallet
  price(): Promise<PriceInfo>          // official value, accrual, oracles, median, mint price, age, limit
  limit(user): Promise<Limit>          // max debt, room left, collateral value, over-limit flag
  health(): Promise<Health>            // bonds expected, bonds held, shortfall, vault frozen
  history(): Promise<Receipt[]>        // operations applied, oldest first
}
```

`Operation` is a tagged union, one variant per contract function (`{ kind: "mint", user, amount }` and so on). `Effects` lists the signed changes for the account the operation is about: wallet bonds, wallet PTSI, collateral, debt, fee and its asset, the price used and, for `pay`, the recipient and amount. `Receipt` adds the hash, the ledger time, `simulated` and an explorer link.

Extend `BaseClient` and implement `simulate`, `submit`, the six reads, `mode`, `signer` and `as`. The named wrappers come for free.

## What each call must do

| Call | Authorized by | Rule | Rejections |
|---|---|---|---|
| `deposit` | user | Wallet bonds become collateral | `InvalidAmount`, `InsufficientBalance`, `PositionFrozen`, `VaultFrozen` |
| `mint` | user | Debt after minting must be at most `floor(collateral x mint_price x max_ltv)` | `InvalidAmount`, `AboveLimit`, `StalePrice`, `PriceDeviation`, `NotEnoughOracles`, `PositionFrozen`, `VaultFrozen` |
| `pay` | user | `mint`, delivered to `to`, in one atomic step | Same as `mint`, plus `InvalidRecipient` |
| `repay` | user | Burns wallet PTSI and lowers the debt. Always available | `InvalidAmount`, `RepayExceedsDebt`, `InsufficientBalance` |
| `withdraw` | user | What remains must still cover the debt. With no debt it needs no price | `InvalidAmount`, `InsufficientCollateral`, `AboveLimit`, `StalePrice`, price errors, `PositionFrozen`, `VaultFrozen` |
| `sell` | user | Wallet bonds go to the reserve; pays `floor(bonds x accrual_price x 99.80%)` PTSI, the same price redemption uses. Needs the same healthy data as a mint | `InvalidAmount`, `InsufficientBalance`, `AmountTooSmall`, `StalePrice`, price errors, `PositionFrozen`, `VaultFrozen` |
| `redeem` | caller | Burns PTSI; pays bonds worth the same at the accrual price, less 0.10% kept in the reserve. Paid from the reserve only | `InvalidAmount`, `InsufficientBalance`, `AmountTooSmall`, `NotEnoughBacking` (reserve too small), `PositionFrozen`, `VaultFrozen` |
| `redeem_from` | caller | Same quote. Only when the reserve cannot cover the amount: the reserve is used first and the rest comes out of `target`, whose debt falls by the same value. `target` must owe more than 80% of its collateral's value at the accrual price | as `redeem`, plus `ReserveSufficient` (307), `TargetNotEligible` (305) |
| `syncFreeze` | anyone | Books missing bonds against the affected position, then the reserve, then the shortfall counter; marks the position frozen or active | none |
| `setAgent` | user | Registers one agent key with total caps and an expiry | `InvalidAmount`, `InvalidRecipient` |
| `agentTopup` | agent | Owner's wallet bonds into the owner's vault, within the cap | `NotAuthorized`, `AgentExpired`, `AgentLimitExceeded`, plus `deposit`'s |
| `agentRepay` | agent | Burns the owner's wallet PTSI against the owner's debt, within the cap | `NotAuthorized`, `AgentExpired`, `AgentLimitExceeded`, plus `repay`'s |

Any call signed by a key other than the one in the "Authorized by" column is rejected with `NotAuthorized`.

## Error codes

Defined in `lib/potosi/errors.ts`. The contracts use the same numbers.

| Code | Name | Code | Name |
|---|---|---|---|
| 1 | `NotAuthorized` | 10 | `InsufficientCollateral` |
| 2 | `InvalidAmount` | 11 | `RepayExceedsDebt` |
| 3 | `InsufficientBalance` | 12 | `NotEnoughBacking` |
| 4 | `AboveLimit` | 13 | `AmountTooSmall` |
| 5 | `StalePrice` | 14 | `InvalidRecipient` |
| 6 | `PriceDeviation` | 15 | `AgentLimitExceeded` |
| 7 | `NotEnoughOracles` | 16 | `AgentExpired` |
| 8 | `PositionFrozen` | 17 | `FaucetCapReached` |
| 9 | `VaultFrozen` | 18 | `InvalidReport` |

## How screens use it

`app/potosi-provider.tsx` builds the client and keeps a `Snapshot` (price, health, history and the account's balances, position and limit) that it re-reads after every change. Screens read the snapshot with `usePotosi()` and send operations through `ActionPanel` (`app/ui/action-panel.tsx`), which always runs `simulate` to show what is about to happen, then `submit`, then the result with its hash.

Things that only exist in the mock (the demo clock, the faucet, the simulated issuer and oracles) are reached through `usePotosi().demo`, which is `null` outside mock mode.

## Writing `SorobanClient`

1. Extend `BaseClient` in `lib/potosi/soroban/client.ts`.
2. `simulate` maps to a transaction simulation and decodes the result into `Effects`; `submit` signs, sends, waits and returns a `Receipt` with the real hash and explorer link.
3. Map contract error codes back to `PotosiError` by number.
4. Select it in `app/potosi-provider.tsx` when `resolveMode()` is `testnet`.
5. Run the same end-to-end suite against it. Any difference from mock mode is a bug in one of the two.

## Not in the app yet

`close`, `pause` and `unpause` exist in the vault interface but have no screen and are not in `PotosiClient`.
