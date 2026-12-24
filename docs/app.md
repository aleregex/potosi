# The app and `PotosiClient`

The web app never talks to a contract directly. Every screen goes through one interface, `PotosiClient` (`lib/potosi/client.ts`). Swapping the implementation swaps the backend without touching a screen.

| Mode | `NEXT_PUBLIC_POTOSI_MODE` | Implementation | Status |
|---|---|---|---|
| Simulated | `mock` (default) | `MockClient` over `MockWorld`, in memory | Working |
| Testnet | `testnet` | `SorobanClient` over the deployed contracts, with real transactions | Working |

Mainnet cannot be selected: any other value means mock, and `mainnet` also prints a warning.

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

From the bond only: 200 `AccountFrozen`, 201 `FaucetDisabled`. From the vault only: 300 `Paused`, 301 `AccountCapExceeded`, 302 `TotalCapExceeded`, 303 `InvalidConfig`, 304 `MathOverflow`, 305 `TargetNotEligible`, 306 `NotClosable`, 307 `ReserveSufficient`.

Five names belong to the client and carry code 0, because no contract returns them:

| Name | Meaning |
|---|---|
| `NotAvailable` | The deployed vault does not have this function yet. Nothing was sent |
| `AlreadySending` | This account has another transaction in flight |
| `NetworkUnavailable` | No answer, or the transaction expired without being applied. Nothing changed |
| `Unconfirmed` | Sent, and still not confirmed after two minutes. It may go through |
| `TransactionRejected` | The network refused it for a reason none of the other names covers |

## How screens use it

`app/potosi-provider.tsx` works on a `Backend` (`lib/potosi/backend.ts`): how to get a client, a test account and news of changes in one mode. It keeps a `Snapshot` (price, health, history and the account's balances, position and limit) that it re-reads after every change, and every 15 seconds on testnet. Screens read the snapshot with `usePotosi()` and send operations through `ActionPanel` (`app/ui/action-panel.tsx`), which always runs `simulate` to show what is about to happen, then `submit`, then the result with its hash.

`enterDemo()` returns a promise in both modes. On testnet it takes several seconds and can fail, so whoever calls it shows both states. `readProblem` says why the last reading failed; `app/ui/read-problem.tsx` shows it above every screen.

## Showing where the money is

`app/ui/money-picture.tsx` draws the wallet, the vault and, once something was paid, the recipient. It only formats what it is given. The guided story, the dashboard and the example on the home page use it.

The story reads `position` and `balances` before and after each step (`runPictured` in `lib/potosi/story.ts`) and `movements` turns the two readings into the arrows. When a reading fails, the picture keeps the last numbers it had. The "Paid out" amount is the story's own record of its payment, not a balance of the recipient, which other visitors pay too.

Things that only exist in the mock (the demo clock, the simulated issuer and oracles) are reached through `usePotosi().demo`, which is `null` outside mock mode.

## Testnet mode

`lib/potosi/soroban/` holds `SorobanClient` and what it needs. It is imported only in testnet mode, so the simulated mode does not download the Stellar SDK.

| File | What it does |
|---|---|
| `deployment.ts` | Contract IDs from `deployments/testnet.json`, read at build time, and service URLs |
| `codec.ts` | Pure translation: arguments, structs, error codes, effects |
| `network.ts` | Requests: batched reads, dry runs, sign, send and wait |
| `client.ts` | `SorobanClient` |
| `store.ts` | Test account and receipts, in the tab's `sessionStorage` |
| `backend.ts` | Creates the test account: Friendbot, then the bond's faucet |

- **Reads** are contract views run as simulations, with no signature. They travel in batches of 10, the most the public RPC accepts, so a full refresh takes two requests.
- **`price()`** takes the values from the price contract. The oracles' status is worked out with `classifyOracles` from `pricing.ts`, using the parameters on chain.
- **`simulate`** runs the real call without sending it. **`submit`** does the same, then signs, sends and waits. The effects come from the event the vault emits, applied to the account as read just before.
- **A receipt exists only for a confirmed transaction.** A transaction is valid for 60 seconds. If it is not in a ledger by then it can never be applied, and the client says that nothing changed.
- **Timeouts:** 15 seconds per request, with one retry for reads.
- **Several nodes answer the public RPC.** After a transaction, a reply from a node that has not seen it yet is discarded and asked for again.
- `sync_freeze`, `set_agent`, `agent_topup` and `agent_repay` throw `NotAvailable`: the deployed vault does not have them.
- The price named in a withdrawal's effects is read just before the call, because the vault does not report it.
- `limit()` does not subtract the vault's caps (100,000 PTSI per account). The faucet gives 10,000 bonds per account, so a visitor cannot reach them.

What differs on screen: no demo clock; step 3 of the guided story shows today's limit instead of jumping to Sunday; Break It is still a simulation and says so; the two charts on Price are a simulated week in both modes.

Unit tests replay replies recorded on testnet (`recorded.fixture.json`), with no network. `pnpm test:e2e:testnet` runs the end-to-end suite with real transactions.

## Not in the app yet

`close`, `pause` and `unpause` exist in the vault interface but have no screen and are not in `PotosiClient`.
