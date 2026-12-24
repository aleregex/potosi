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
  setAgent(user, agent, limits)  revokeAgent(user)
  approveTopups(user, amount, expiresAt)   // a call on the bond
  agentTopup(agent, user, amount)
  agentRepay(agent, user, amount)

  // Reads:
  position(user): Promise<Position>    // collateral, debt, state
  balances(address): Promise<Balances> // bond and PTSI in the wallet
  price(): Promise<PriceInfo>          // official value, accrual, oracles, median, mint price, age, limit
  limit(user): Promise<Limit>          // max debt, room left, collateral value, over-limit flag
  health(): Promise<Health>            // bonds expected, held, shortfall, unbooked, vault frozen
  marketPrice(): Promise<MarketPrice>  // the swap pool: reserves, price, distance from 1; or not available
  agentOf(user): Promise<AgentStatus | null> // helper, limits, used today, bond allowance left
  history(): Promise<Receipt[]>        // operations applied, oldest first
  recentActivity(limit): Promise<ActivityFeed>  // the vault's last events, for everybody
  usage(): Promise<Usage>              // current totals and what was counted from events

  // The lending pool and the other test USDCs:
  lending(user): Promise<Lending>      // the pool's totals and what the user has in it
  simulateLending(action)              // what `lend` would change, or why the pool refuses it
  lend(action): Promise<LendingReceipt> // supply, borrow, repay, withdraw, or the swap for the interest
  bridge(user): Promise<Bridge>        // balances of the three test USDCs
}
```

`Operation` is a tagged union, one variant per contract call a user or an agent can make (`{ kind: "mint", user, amount }` and so on). `Effects` lists the signed changes for the account the operation is about: wallet bonds, wallet PTSI, collateral, debt, fee and its asset, the price used and, for `pay`, the recipient and amount. `Receipt` adds the hash, the ledger time, `simulated` and an explorer link.

Extend `BaseClient` and implement `simulate`, `submit`, the twelve reads, `simulateLending`, `lend`, `mode`, `signer` and `as`. The named wrappers come for free.

## What each call must do

| Call | Authorized by | Rule | Rejections |
|---|---|---|---|
| `deposit` | user | Wallet bonds become collateral | `InvalidAmount`, `ExitOnly`, `VaultFrozen`, `PositionFrozen`, `InsufficientBalance` |
| `mint` | user | Debt after minting must be at most `floor(collateral x mint_price x max_ltv)` | `InvalidAmount`, `ExitOnly`, `VaultFrozen`, `PositionFrozen`, `UnbookedLoss`, `StalePrice`, `PriceDeviation`, `NotEnoughOracles`, `AboveLimit` |
| `pay` | user | `mint`, delivered to `to`, in one atomic step | Same as `mint`, plus `InvalidRecipient` |
| `repay` | user | Burns wallet PTSI and lowers the debt. Always available | `InvalidAmount`, `RepayExceedsDebt`, `InsufficientBalance` |
| `withdraw` | user | What remains must still cover the debt. With no debt it needs no price | `InvalidAmount`, `InsufficientCollateral`, `VaultFrozen`, `PositionFrozen`, `UnbookedLoss`, `StalePrice`, price errors, `AboveLimit`, `VaultShort` |
| `sell` | user | Wallet bonds go to the reserve; pays `floor(bonds x accrual_price x 99.80%)` PTSI, the same price redemption uses. Needs the same healthy data as a mint | `InvalidAmount`, `ExitOnly`, `VaultFrozen`, `PositionFrozen`, `UnbookedLoss`, `StalePrice`, price errors, `AmountTooSmall`, `InsufficientBalance` |
| `redeem` | caller | Burns PTSI; pays bonds worth the same at the accrual price, less 0.10% kept in the reserve. Paid from the reserve only | `InvalidAmount`, `VaultFrozen`, `PositionFrozen`, `UnbookedLoss`, `AmountTooSmall`, `InsufficientBalance`, `NotEnoughBacking` (reserve too small), `VaultShort` |
| `redeem_from` | caller | Same quote. Only when the reserve cannot cover the amount: the reserve is used first and the rest comes out of `target`, whose debt falls by the same value. `target` must owe more than 80% of its collateral's value at the accrual price | as `redeem`, plus `ReserveSufficient` (307), `TargetNotEligible` (305) |
| `syncFreeze` | anyone | Stores what the issuer's flags say. Missing bonds come out of the position only if the issuer has that user frozen; the rest stays unbooked | none |
| `setAgent` | user | Names one agent with a limit per operation, a limit per UTC day and the last second it can act. Replaces any earlier one | `InvalidRecipient`, `InvalidAmount` |
| `revokeAgent` | user | Ends the permission. Without an agent it does nothing | none |
| `approveTopups` | user | Lets the vault take up to an amount of bonds from the wallet until a time. Zero takes it back | `InvalidAmount` |
| `agentTopup` | agent | `deposit` for the user, out of that allowance | `NotAuthorized`, `AgentExpired`, `InvalidAmount`, `AgentLimitExceeded`, then `deposit`'s, then `InsufficientAllowance` |
| `agentRepay` | agent | `repay` for the user | `NotAuthorized`, `AgentExpired`, `InvalidAmount`, `AgentLimitExceeded`, then `repay`'s |

Any call signed by a key other than the one in the "Authorized by" column is rejected with `NotAuthorized`.

The agent's limits apply to top-ups, in bonds, and separately to repayments, in PTSI, each with its own daily counter: [agent.md](agent.md). What a freeze or a clawback does: [freeze.md](freeze.md). While `health().unbooked` is above zero, `limit()` leaves no room to mint.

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
| | | 19 | `ReportTooSoon` |

From the bond's token library: 100 `VaultShort` (the vault checks wallets itself, so from a vault call it means the vault is short of bonds) and 101 `InsufficientAllowance`. From the bond only: 200 `AccountFrozen`, 201 `FaucetDisabled`. From the vault only: 300 `Paused`, 301 `AccountCapExceeded`, 302 `TotalCapExceeded`, 303 `InvalidConfig`, 304 `MathOverflow`, 305 `TargetNotEligible`, 306 `NotClosable`, 307 `ReserveSufficient`, 308 `ExitOnly`, 309 `UnbookedLoss`, 310 `PtsiExists`. The contracts on testnet do not have 19 and 310 yet.

Five names belong to the client and carry code 0, because no contract returns them:

| Name | Meaning |
|---|---|
| `NotAvailable` | The app cannot make this call on testnet. Nothing was sent. No call answers it today |
| `AlreadySending` | This account has another transaction in flight |
| `NetworkUnavailable` | No answer, or the transaction expired without being applied. Nothing changed |
| `Unconfirmed` | Sent, and still not confirmed after two minutes. It may go through |
| `TransactionRejected` | The network refused it for a reason none of the other names covers |
| `PasskeyCancelled` | The passkey prompt was cancelled, timed out, or there is no passkey for this site here. Nothing was sent |
| `PasskeyUnsupported` | This browser or address cannot use passkeys |
| `PasskeyAccountMissing` | No account was found for that passkey |
| `SponsorUnavailable` | The fee sponsor did not answer before anything was sent |
| `SponsorRefused` | The fee sponsor refused; the message carries its reason |

## How screens use it

`app/potosi-provider.tsx` works on a `Backend` (`lib/potosi/backend.ts`): how to get a client, a test account and news of changes in one mode. It keeps a `Snapshot` (price, health, history and the account's balances, position and limit) that it re-reads after every change, and every 15 seconds on testnet. Screens read the snapshot with `usePotosi()` and send operations through `ActionPanel` (`app/ui/action-panel.tsx`), which always runs `simulate` to show what is about to happen, then `submit`, then the result with its hash.

`enterDemo()` returns a promise in both modes. On testnet it takes several seconds and can fail, so whoever calls it shows both states. `readProblem` says why the last reading failed; `app/ui/read-problem.tsx` shows it above every screen.

## The frame around the screens

`app/ui/app-shell.tsx` wraps every screen. From 1024px wide it is a fixed sidebar with three groups (My money, Tools, Proof); below that it is a top bar and a tab bar with Overview, Tour, Break It and More. The sidebar and the top bar are the deep green of the vault; the pages are light. The landing page keeps a plain header. A screen added to `NAV_GROUPS` shows up in both.

Two chips are always on screen. The network chip (`data-testid="mode-strip"`) says Testnet or Simulated, and the footer holds the sentence that explains it. The account chip (`app/ui/passkey-bar.tsx`) shows the short address with a copy button, a menu with Sign out for a passkey account, or a Start button when there is no account. Both are rendered once and moved with CSS, so each test id exists once.

## Showing where the money is

`app/ui/money-map.tsx` draws one picture with three zones: the bonds in the wallet, the vault, and the dollars in the wallet with, once something was paid, what was paid out. The zones sit side by side from 768px wide and one under another below that. The dashboard, the guided story and the landing page use it. It only formats what it is given.

The width of the vessel in the vault is what the locked bonds are worth. The green fill is the dollars owed, the dark mark is today's limit and the red mark is the close line. What is owed above today's limit is amber, or red once it is over the close line. `moneyMap` (`lib/potosi/money-map.ts`) works out those shares, and how many bars and coins stand for an amount, from the pricing helpers and `closeLine`.

A number that changes counts to its new value in 400ms and a bar or a coin crosses once. For a visitor who asks for less motion the picture just changes. The landing page plays the five steps over and over with the fixed numbers of `sampleStory` (`lib/potosi/sample-story.ts`), without a client, and can be paused.

On My vault the four actions sit under the map and open one form at a time. In the guided story the steps are a list under the map, next to the one being taken; on a phone the list is a row of numbers above it.

The story reads `position` and `balances` before and after each step (`runPictured` in `lib/potosi/story.ts`) and `movements` turns the two readings into the arrows. When a reading fails, the picture keeps the last numbers it had. The "Paid out" amount is the story's own record of its payment, not a balance of the recipient, which other visitors pay too.

Things that only exist in the mock (the demo clock, the simulated issuer and oracles) are reached through `usePotosi().demo`, which is `null` outside mock mode.

## Colors and type

The tokens are in `app/globals.css`. Silver stands for bonds, mint green for dollars and `greenback` for the vault. `signal` is for danger and the close line, `amber` for warnings. The one typeface is Archivo: `display` is its semi-expanded cut for titles and figures, `display-wide` the expanded one for the landing headline. Digits have one width (`numeric`). Only addresses, calls and hashes are monospaced (`code`). A box is for a form, a notice or a table; everything else is set apart by space or a hairline.

## Latest activity and usage

The landing page lists the last eight events of the vault and `/usage` shows figures for everybody. Both read once when they are shown, after the page is up, and again only on Refresh. In simulated mode they show the simulated world's own history, labelled as such.

| Figure | Where it comes from |
|---|---|
| Bonds locked, dollars owed, bonds held for swaps | The vault's `totals()` view |
| Dollars in circulation | PTSI's `total_supply()` view |
| Accounts that locked bonds, dollars issued and paid back, sales, swaps, closes | The vault's events |

Events come from the RPC's [`getEvents`](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getEvents), filtered by the vault's address. The public testnet RPC keeps 120,960 ledgers, seven days, so every counted figure covers that window and no more, and the page says so. One request looked through 10,000 ledgers when measured, so the history is asked for in pieces of that size (`lib/potosi/soroban/events.ts`): the landing page goes back from the newest until it has eight entries, the usage page asks for all of them.

Refused attempts are not counted. A failed transaction emits no event, `getEvents` cannot list it, and Horizon lists transactions by account, not by contract.

## Testnet mode

Break It does not go through `PotosiClient`, which stands for the shared vault. It works on `BreakItScenario` (`lib/potosi/break-it-live.ts`), which a `Backend` offers as `breakIt` and is `null` in mock mode: `setUp()`, `run(attack)`, `startOver()` and a `state()` to subscribe to. It keeps running if the visitor goes to another screen, and shares the app's test account, so while one of the two sends a transaction the other answers `AlreadySending`.

`lib/potosi/soroban/` holds `SorobanClient` and what it needs. It is imported only in testnet mode, so the simulated mode does not download the Stellar SDK.

| File | What it does |
|---|---|
| `deployment.ts` | Contract IDs from `deployments/testnet.json`, read at build time, and service URLs |
| `codec.ts` | Pure translation: arguments, structs, error codes, effects |
| `network.ts` | Requests: batched reads, dry runs, sign, send and wait |
| `client.ts` | `SorobanClient` |
| `store.ts` | Test account and receipts, in the tab's `sessionStorage` |
| `backend.ts` | Creates the test account: Friendbot, then the bond's faucet |
| `signer.ts` | How an account signs a call and gets it applied; the tab's test key |
| `passkey/` | Passkey accounts and their signer ([entry.md](entry.md)) |
| `scenario/` | The visitor's own contracts for Break It: how they are created, and the attacks on them |

- **Reads** are contract views run as simulations, with no signature. They travel in batches of 10, the most the public RPC accepts, so a full refresh takes two requests. My vault makes one more for the pool.
- **`marketPrice()`** reads the reserves and the two tokens of the Soroswap pair ([markets.md](markets.md#what-the-app-shows)). It is not part of the `Snapshot`: the card on My vault reads it after each refresh, so a pool that cannot be read leaves the rest of the screen working.
- **`price()`** takes the values from the price contract. The oracles' status is worked out with `classifyOracles` from `pricing.ts`, using the parameters on chain.
- **`simulate`** runs the real call without sending it. **`submit`** does the same, then signs, sends and waits. The effects come from the event the vault emits, applied to the account as read just before.
- **A receipt exists only for a confirmed transaction.** A transaction is valid for 60 seconds. If it is not in a ledger by then it can never be applied, and the client says that nothing changed.
- **Timeouts:** 15 seconds per request, with one retry for reads.
- **Several nodes answer the public RPC.** After a transaction, a reply from a node that has not seen it yet is discarded and asked for again.
- **Who signs.** The client signs with the tab's test account, or with the signed-in [passkey account](entry.md). `sync_freeze` can be sent by any account. `agent_topup` and `agent_repay` need the tab's account to be the agent; the Helper screen can make a second key in the tab, name it and run it, and also takes the address of another program.
- **The allowance** (`approveTopups`) is the one call that goes to the bond. The bond counts its expiry in ledgers, so the client turns the time into a last ledger at about 5 seconds each. The network refuses an expiry beyond the longest lifetime it allows. The agent's own `expiresAt` is exact.
- **`health().unbooked`** is worked out from the three numbers the vault returns.
- **Admin functions** (`write_off_loss`, `release_position`, `set_exit_only`) are not in the client. They are run from the command line.
- The price named in a withdrawal's effects is read just before the call, because the vault does not report it.
- `limit()` does not subtract the vault's caps (100,000 PTSI per account). The faucet gives 10,000 bonds per account, so a visitor cannot reach them.
- `limit()` does not look at the pause or the exit-only mode. The preview of an operation does, and names the reason.

What differs on screen: no demo clock; step 3 of the guided story shows today's limit instead of jumping to Sunday; Break It [runs its attacks for real](break-it.md#live-on-testnet) on contracts the visitor creates; the two charts on Price are a simulated week in both modes.

Unit tests replay replies recorded on testnet (`recorded.fixture.json`), with no network. `pnpm test:e2e:testnet` runs the end-to-end suite with real transactions.

## Not in the app yet

`close`, `pause`, `unpause`, `set_exit_only`, `write_off_loss` and `release_position` exist in the vault interface but have no screen and are not in `PotosiClient`. The Helper screen (`/agent`) covers the agent calls.

## Lending and dollars from another chain

| Screen | Figures | Actions |
|---|---|---|
| `/lend` | `get_reserve` of both assets (pool totals), `get_positions` (what the visitor has), the pool's price feed and settings; wallet balances from the two tokens. What may still be borrowed or taken back is worked out in `lib/potosi/lending.ts` from the pool's factors, prices and smallest collateral | `submit` with one request: supply or withdraw PTSI as collateral, borrow or repay USDC. A refusal of the dry run is shown with the pool's own error name and number |
| `/bridge` | `balance` of Circle's USDC, Soroswap's and Blend's for the visitor; the recorded transfer of [cctp.md](cctp.md) and what its recipient holds now | None. The USDC that arrives with CCTP is neither pool's token, so there is nothing to do with it in the app |

On testnet the first loan takes two transactions: a trustline for Blend's USDC (the asset is read from the token's `name`) and the loan. Interest leaves a repayment a few stroops short, so the screen offers to swap 5 test XLM for that USDC on Soroswap, as `blend:demo` does. A [passkey account](entry.md) cannot use the pool: the fee sponsor pays only for calls to Potosí.

The borrowing limit and the close line are two different things. A position above the borrowing limit, which falls as the official price gets old, only stops `mint`, `pay` and `withdraw`. `close` acts on a position whose debt has been above 92% of its locked bonds' value (`closeLtvBps`) for more than 24 hours after somebody reported it, whatever the age of the price: [vault.md](vault.md#closing-a-position). `closeLine` (`lib/potosi/close-line.ts`) works out that line from a position and the price for getting dollars, and My vault uses it to say which of the two situations an account is in. `SorobanClient` does not read the vault's `config()` or `over_limit_since`: the app takes the line from `params.ts`, and does not show whether an account was reported.
