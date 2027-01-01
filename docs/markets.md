# Markets

PTSI has two markets on Stellar testnet, both on third-party contracts that we use as deployed and do not copy:

- a swap pool, PTSI/USDC, on [Soroswap](https://soroswap.finance);
- a lending pool, PTSI and USDC, on [Blend](https://www.blend.capital) v2 ([below](#lending-on-blend)). The lending pool itself is created by Blend's factory for us.

**This page is about testnet.** The pool on mainnet is in [the run on mainnet](mainnet-run.md). Each market has its own test USDC: Soroswap's in the swap pool, Blend's in the lending pool. Neither is Circle's USDC and neither has a value. Every swap price here is PTSI in Soroswap's token, taken to be worth 1.

## Run it

```bash
pnpm markets:setup      # set up both pools; sends nothing when they are set up
pnpm peg:check          # price of PTSI in the pool; exit 1 above 100 bps from 1
pnpm peg:check --json   # the same as one JSON line
pnpm markets:demo       # swaps, a price drop and the arbitrage that undoes it
pnpm blend:demo         # supply, borrow, a refused over-borrow, repay and withdraw
```

All need the `stellar` CLI and a network. `markets:demo` and `blend:demo` also need a test price (they wait up to 40 minutes for the reporter); `markets:demo` needs Soroswap's faucet. `markets:setup` needs those only when something is missing. `peg:check` needs no key; it exits 2 when the pool cannot be read.

## What the app shows

The Overview page (`/vault`) has a card, **Where you can use your dollars**, that reads the pool and sends nothing. It has no swap button.

| Row | What it says |
|---|---|
| Swap for USDC on Soroswap | The rate, such as `1 PTSI = 0.9961 USDC`; how far that is from 1 dollar; and what the pool holds. More than 1% away from 1, the limit of `peg:check`, it adds a warning that swapping PTSI for bonds at the vault still gives the official price |
| Lend on Blend | A sentence and a link to the Lending screen (`/lend`), which reads the [pool](#lending-on-blend) and lets the visitor's test account supply, borrow, repay and withdraw ([app.md](app.md#lending-and-dollars-from-another-chain)) |

The rate is the pool's middle price, USDC over PTSI, with no fee: a real swap pays less, by the 0.3% fee and by how much it moves the pool. The screen rounds it to 4 decimals and works out the difference from that rounded number. The warning uses the exact price. The dollar is the test USDC, taken to be worth 1.

The app calls `get_reserves`, `token_0` and `token_1` on the pair recorded in `deployments/testnet.json`, and matches each reserve to its token by address. It reads them again whenever it refreshes its other numbers. When nothing is recorded for the deployed PTSI, or the pool is empty, the card says there is no pool to read. In mock mode the pool is [simulated](simulated.md). The math is `lib/potosi/pool.ts`, which the scripts use too.

## Contracts

Listed in `deployments/testnet.json` under `markets.soroswap`.

| What | Address | Taken from |
|---|---|---|
| Router | `CCJUD55AG6W5HAI5LRVNKAE5WDP5XGZBUDS5WNTIVDU7O264UZZE7BRD` | [soroswap/core `public/testnet.contracts.json`](https://github.com/soroswap/core/blob/main/public/testnet.contracts.json) |
| Factory | `CDP3HMUH6SMS3S7NPGNDJLULCOXXEPSHY4JKUKMBNQMATHDHWXRRJTBY` | the same file |
| Test USDC | `CB3TLW74NBIOT3BUWOZ3TUM6RFDF6A4GVIRUQRQZABG5KPOUL4JJOV2F` | [soroswap/core `public/tokens.json`](https://github.com/soroswap/core/blob/main/public/tokens.json), and the [faucet's](https://github.com/soroswap/faucet) token list |
| PTSI/USDC pair | `CANK2YZCD2ETS5JWF4ZGYN66W4B2A4H7S5IBCVYUH3GTQQTAON5KVJDZ` | the factory's `get_pair` |

Checked on testnet (protocol 30) on 24 December 2026:

- The WASM hashes of the router (`4b95bbf9…824c`), factory (`86285a92…2993`), pair (`8447525e…a464`) and USDC token (`263d165c…0e46`) are the ones in `testnet.contracts.json`.
- The router's `get_factory` returns the factory, and the token answers `USDC`, 7 decimals.

## Sources

All read on 24 December 2026.

| Source | Used for |
|---|---|
| <https://docs.soroswap.finance/amm/technical-reference/deployed-addresses> | Says the testnet addresses are in `testnet.contracts.json` |
| <https://docs.soroswap.finance/amm/technical-reference/contracts/soroswap-router> | `add_liquidity`, `swap_exact_tokens_for_tokens`, `router_get_amounts_out` and their arguments |
| <https://docs.soroswap.finance/amm/technical-reference/contracts/soroswap-factory> | `pair_exists`, `get_pair` |
| <https://docs.soroswap.finance/amm/technical-reference/contracts/soroswap-pair> | `token_0`, `get_reserves` |
| <https://docs.soroswap.finance/concepts/fees> | The 0.3% swap fee, kept by the pool |
| <https://docs.soroswap.finance/tutorials/soroswap-testnet-overview> | Test tokens come from faucet.soroswap.finance |
| <https://github.com/soroswap/faucet> | The faucet is `POST https://api.soroswap.finance/api/faucet?address=&contract=`, with no key. One call gave 25,000 test USDC |
| <https://github.com/soroswap/core/tree/main/contracts/library> | How the fee and the output are rounded (fee up, output down), read to reproduce the quote. No code was copied |

The function names and argument names were also read from the deployed contracts with `stellar contract info interface`.

## How the pool was seeded

A market-maker account, used for nothing else, gets its PTSI the way any user does: test bonds locked in the vault. For the current pool it locked 564 bonds, minted 500 PTSI and called `add_liquidity` with **500 PTSI and 500 USDC**, which created the pair. Its test USDC was left over from seeding the first pool. The transaction hashes are in `deployments/testnet.json`.

Its key is a `stellar` CLI identity (`potosi-market-maker`) in `.potosi/stellar` of the checkout that ran the setup. Git ignores the directory. Losing it loses the pool shares and the 564 locked test bonds, and nothing else: `markets:setup` sees liquidity and sends nothing.

### Moving to a new PTSI

A new vault needs a new PTSI ([vault.md](vault.md)), and a pool holds one PTSI. `markets:setup` then creates the pair of the new one and moves the old entry of `deployments/testnet.json` to `superseded.markets`.

Later the same day the vault with `settle` was deployed, with a new PTSI and
another pool. The position and the liquidity in the pool before it,
`CBBTWAS2…7PDW`, were left where they are.

On 24 December 2026, when the vault with the 92% close line was deployed, the market maker first closed its old position, with these calls made one by one, not by a script of this repository:

| Call | Result | Transaction |
|---|---|---|
| Router `remove_liquidity`, all its shares of the pair `CBGCZ7EI…HBBJ` | 501.1140812 old PTSI and 499.1491730 USDC | [`3c99243e…461b`](https://stellar.expert/explorer/testnet/tx/3c99243eb1cb124f5a14329ab7600a7fbde9151ebd37ebe51ed70ac1983f461b) |
| Old vault `repay(500)` | Debt 0 | [`2c2e64b9…ed6a`](https://stellar.expert/explorer/testnet/tx/2c2e64b9d0182adc8fd5f27f799ab6dcf2455be2f26ac31ef71fccda6a65ed6a) |
| Old vault `withdraw(564)` | Collateral 0 | [`c7de1231…5b9c`](https://stellar.expert/explorer/testnet/tx/c7de1231256acd49a4d3e673c8fac393bef95e7e42ba73cb7e482f027eb65b9c) |

Nothing is left locked in the old vault for this account. It keeps 1.1140812 old PTSI, which the pool had gained from the demo's swaps, and the old pair keeps the dust that belongs to the shares nobody holds: 0.0001003 old PTSI and 0.0000999 USDC.

On 27 December 2026 the vault that asks its bond `authorized` was deployed, with a new test bond and PTSI, and the setup created a new pair and a new lending pool. The position and the liquidity in the ones before, the pair `CDD2U4PI…VPWL` and the Blend pool `CCOBT2BE…6LCG`, were left where they are.

On 30 December 2026 the same happened with the vault of [the release](release.md): a new pair and a new lending pool, the ones on this page. The ones before, the pair `CA4N5VGZ…KIOO` and the Blend pool `CA7BH4WW…73DM`, were left where they are. **The run of `pnpm markets:demo` below was made on the new pair**, on 31 December 2026, and the one of `pnpm blend:demo` on the lending pool before, on 27 December 2026.

## Why the price returns to 1

`redeem` burns PTSI and pays bonds from the vault's reserve, worth 1 per PTSI less the 0.1% redemption fee, with a bond counted at the highest of its official values of thirty days and the market ([vault.md](vault.md)). On the day of the run that was 0.03% above the official value, so the bonds received were that much fewer. When PTSI is cheap in the pool, buying it there and redeeming it pays, and the buying raises the price. It stops paying when the next PTSI costs, with the pool's 0.3% fee, what its bonds are worth: at a pool price of about 0.996. That counts a bond at its official value: whoever has to sell it at once [gets less, and much less for a large amount](market.md#selling-instead), and stops sooner. So this mechanism brings the price back to about 40 bps under 1, not to 1.

`redeem` needs the reserve. The reserve only holds bonds that somebody sold to the vault (`sell`), less what was redeemed. On the day of the run it held 1.01 bonds and the redemption needed 12.00, so the demo first had another account sell 11.99 bonds to the vault; when earlier sales left enough, it needs no sale. With an empty reserve, `redeem_from` is the other way, under its own conditions; the demo does not use it.

## The demo run

Output: [evidence/markets-demo.txt](evidence/markets-demo.txt), without the package manager's header and Node's module-type warning.

| Step | Result |
|---|---|
| Pool at the start | Price 0.9960731, 40 bps under 1: where an earlier run on this pair had left it |
| Swap 2 PTSI for USDC and back | Each received exactly the router's quote. The round trip cost 0.0119347 PTSI |
| Sell 13.0553614 PTSI | Price 0.9461748, 539 bps under 1. `peg:check` exit 1 |
| Spend 12.6819181 USDC, redeem 13.0245907 PTSI | 11.9885141 bonds, worth 13.0076996 at the official value of 1.0850135: a gain of 0.3257815 |
| Pool afterwards | Price 0.9960789, 40 bps under 1. `peg:check` exit 0 |

## What this shows, and what it does not

Shown, with real testnet transactions:

- PTSI can be swapped for another token on a market we did not write.
- After a sale that moved the price 5%, one arbitrage through `redeem` was profitable and brought it back within 1%.

Not shown:

- **Nobody arbitrages by themselves.** The demo's own account does it. No bot watches the pool: `peg:check` runs only when somebody runs it, and the app warns only whoever has the Overview page open.
- **A price above 1.** The opposite trade (getting PTSI from the vault and selling it) was not run.
- **Depth.** The pool holds about 500 of each. A few dozen PTSI move it by percents.
- **Value.** Both tokens are test tokens. The gain is counted with the test USDC at 1 and the bond at our own official value.
- **A lasting deployment.** A testnet reset removes the pool and Soroswap's addresses may change. Update the constants in `scripts/lib/markets-net.ts` from their file and run the setup again.
- **The other exchanges.** Soroswap's aggregator is not used: its documentation says it has no testnet deployment with live venues.

## PTSI used as a dollar by two people

One person takes PTSI out of the vault and pays a second person, who swaps it in this pool for test USDC. **No such run by two people is recorded yet**: it is when `docs/evidence/paid-as-a-dollar.json` exists. The app has a Pay screen but no swap, so the payee's step is a command.

**The payee, first**, on their own computer: a clone of this repository (`pnpm install`) and the [`stellar` CLI](https://developers.stellar.org/docs/tools/cli/install-cli).

```bash
stellar keys generate payee --network testnet --fund   # a testnet account of their own
stellar keys public-key payee                          # send this address, G..., to the payer
```

**The payer**, on https://potosi-lemon.vercel.app, with any way in: **Get 1,000 test bonds**, then **Borrow** in **Loan**, and then **Send** in **Home**, with the payee's address and an amount such as 5. A wallet asks three times: to lock the bonds, to borrow and to send. The payer keeps owing what was borrowed. Then send the payee nothing else, and copy the payer's own address (**Receive**, **Copy the address**).

**The payee**, when the payment is made:

```bash
pnpm paid:swap --identity payee --amount 5             # prints the transaction and the test USDC received
```

It is refused if the account holds less. It accepts 0.5% under the router's quote, and takes the name of an identity, never a key.

**The record**, by whoever has a clone, within about seven days:

```bash
pnpm paid:record \
  --payer <G...> --payer-name "<name or handle>" --payer-relation "<relation to the author>" \
  --payee <G...> --payee-name "<name or handle>" --payee-relation "<relation to the author>"
```

It reads testnet, finds the payer's PTSI from the vault, the payment and the swap after it, and writes `docs/evidence/paid-as-a-dollar.json`; or it says which step is missing and writes nothing. All six options are needed, and a missing one is named (`paid-record: --payer is missing`). There is no dry run: `--out <another file>` tries it without touching the record. What the app does, a mint and then a transfer of PTSI of the same amount or less, is accepted. With the vault's `pay`, which the Pay screen under **Advanced** sends, the first two are one transaction. Commit the file.

**What the checks can tell.** `pnpm judge` decodes the recorded transactions: who signed them, the amounts in the events the ledger hashed, and the order. `pnpm judge --live` compares them with testnet. **What they cannot tell:** that the two accounts belong to two people, who those are, what their relation to the author is, or that anything was bought: those are as stated on the command line. The USDC is a test token and the pool's liquidity is ours.

`pnpm paid:rehearse` does the same three steps with two throwaway accounts and runs the same reading and checks. It writes to a temporary folder. A rehearsal is not the evidence.

## Lending on Blend

A Blend v2 pool holds PTSI and Blend's test USDC. Either can be supplied, used as collateral and borrowed. It was set up with real testnet transactions on 31 December 2026, for the present PTSI. The demo ran on an earlier pool, with the same settings, on 27 December.

| | |
|---|---|
| Pool | `CC2A3BGIRQSF5ZSXG7YYR3C4B7VUKH7VEGP3RGZN7F3NSL3STBH6MZY6`, "Potosi PTSI-USDC test" |
| Admin | the market-maker account |
| Status | 0, active: it lends |
| Liquidity supplied at the start | 200 PTSI and 500 USDC, both the market maker's |
| Backstop's share of borrowers' interest | 20% |
| Smallest collateral of a borrower | 1 |

| Reserve (index) | Collateral factor | Liability factor | Target utilization | Maximum utilization | Supply cap |
|---|---|---|---|---|---|
| PTSI (0) | 0.75 | 0.75 | 50% | 90% | 10,000 |
| USDC (1) | 0.90 | 0.90 | 75% | 90% | 10,000 |

- Against 100 PTSI at most 67.5 USDC can be owed: 100 × 0.75 × 0.90. PTSI counts for less than USDC because it is new and thinly traded. The values are a cautious choice for a demo, not a risk study.
- Interest a year, both reserves: 1% with nothing borrowed, rising to 6% at the target utilization, then steeply. The rate modifier moves at Blend's slow speed (`reactivity` 100).

Everything is recorded in `deployments/testnet.json` under `markets.blend`: addresses, reserve settings and indexes read back from the pool, faucet claims and transaction hashes. `markets:setup` reads testnet before each step, so a run that stopped half way goes on from there, and a second run sends nothing.

### The assumed prices

**The pool is told that PTSI and USDC are each worth 1. That is assumed, not measured.** Its price feed is a second instance of our own `contracts/test-oracle`, which returns 1 for any asset asked about. It does not follow the swap pool, the vault or any market. A lending pool with real money could not use it.

**The price goes stale after a day.** A Blend pool refuses a price older than 24 hours. `markets:setup` renews it when it is more than 12 hours old, and nothing else does. By Blend's source, a stale price makes every request that checks a position's health fail (`InvalidPrice`, 1210), borrowing among them; this was not run. Run `markets:setup` before using the pool.

A pool's oracle cannot be changed: a real price feed needs a new pool.

### The backstop, and how it was met

A Blend pool lends only once its backstop holds enough BLND:USDC LP tokens: `BLND^4 * USDC >= 100,000^5`, in whole tokens, over what the tokens are a share of. At the ratio of that day this is **20,893 LP tokens**. That was measured for the pool of 27 December, where the market maker deposited **22,121** (a share of 176,649 BLND and 13,665 USDC). In the present one it deposited **22,008**.

[Blend's faucet](https://github.com/blend-capital/blend-ui/blob/main/src/contexts/wallet.tsx) pays an account once: 5,000 BLND and 1,000 USDC, about 831 LP tokens. So the setup claimed **from many throwaway accounts, which the project owner authorized**: each was created for one claim, passed the BLND and USDC to the market maker and was dropped.

| | |
|---|---|
| Claims for this pool | 27, one after another with a pause between, none refused |
| Claims in all, with the earlier pools | 135. The setup makes at most 40 for one pool |
| Collected for this pool | 135,000 BLND and 27,000 test USDC |
| Where it went | 22,008 LP tokens in the backstop, 500 USDC lent to the pool |

The setup asks once per account and stops at the first refusal or error, with no second try. These are valueless test tokens on a shared service that is not ours; do not rerun it to claim more without need.

The margin over the threshold is about 6%. The ratio of the BLND:USDC pool moves when others trade in it: if the backstop falls under the threshold, anyone can have Blend put the pool "on ice" (no borrowing). The deposit can only be withdrawn after Blend's 17-day queue.

### The demo run

Output of `pnpm blend:demo`: [evidence/blend-demo.txt](evidence/blend-demo.txt).

| Step | Result | Transaction |
|---|---|---|
| Supply 100 PTSI as collateral | Position: 100 PTSI | [`8809831f…4b0e`](https://stellar.expert/explorer/testnet/tx/8809831f1a9d22bf13acab7603e295cf7ec727bf8e69b43eaa3cbcada8764b0e) |
| Borrow 60 USDC | Health factor 1.1249999 | [`2f9a02f8…5852`](https://stellar.expert/explorer/testnet/tx/2f9a02f8db109513f9275ca56d313bde81403eb9f631f5d99e5966e2653d5852) |
| Ask for 7 more (67 in all) | Would be accepted | simulated, not submitted |
| Ask for 10 more (70 in all) | Refused: `InvalidHf`, 1205 | simulated, not submitted |
| Repay | 60.0000007 USDC paid; nothing owed | [`82003be5…93fe`](https://stellar.expert/explorer/testnet/tx/82003be548bc5982301f781afe1ba0f88443d040d103bb0b77e4865e8fc093fe) |
| Withdraw the collateral | 100 PTSI back in the wallet | [`721974e9…63ae`](https://stellar.expert/explorer/testnet/tx/721974e975d56c52397f3dd0056db1db45dbd1840045e3eb111f63beddc363ae) |

The account needs a little more USDC than it borrowed, for the interest. It swaps 5 XLM for it on Soroswap, in an XLM pair of Blend's USDC that is not ours.

### What this shows, and what it does not

Shown: PTSI from our vault is accepted by a lending protocol we did not write; it can be supplied, borrowed against within the factors, not beyond them, and taken back after repaying.

Not shown:

- **Any price.** 1 and 1 are typed in by us.
- **Liquidation**, bad debt and the backstop's auctions. None was run.
- **Borrowing PTSI**, or supplying USDC as collateral.
- **Rewards.** The pool is not in Blend's reward zone and emits no BLND.
- **Users.** All liquidity and the whole backstop are our own account's.
- **A lasting deployment.** A testnet reset removes everything. The claim count is read from `deployments/testnet.json`: after a reset, remove the Blend entries there first.

A new PTSI needs a new pool: `markets:setup` creates it and moves the old entry to `superseded.markets`. It needs a new backstop too, about 27 more faucet claims: the old pool's deposit can only be taken back after Blend's 17-day queue.

### The first pool

`CBOTU5VL7Y6CXFTLDJZKTFM375AIYZZ5F3MLDLFJQCUATLMMZXQI64DX` was created for the PTSI of an earlier deployment, before faucet claims from several accounts were authorized. It stays in status 6 (setup) with an empty backstop, and is listed under `superseded.markets`. Nothing uses it. The later pools reuse its price feed. The pools of the vault without `settle`, `CAZLZTMU…54RD`, and of the vault that asked `is_frozen`, `CCOBT2BE…6LCG`, are listed there too, with their backstop deposits still in them.

### Blend's contracts

All are Blend's, from [`testnet.contracts.json`](https://github.com/blend-capital/blend-utils/blob/main/testnet.contracts.json). Each was found on testnet, and the WASM hashes of the last seven are the ones in that file.

| What | Address |
|---|---|
| BLND | `CB22KRA3YZVCNCQI64JQ5WE7UY2VAV7WFLK6A2JN3HEX56T2EDAFO7QF` |
| Test USDC | `CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU` |
| Pool factory v2 | `CDV6RX4CGPCOKGTBFS52V3LMWQGZN3LCQTXF5RVPOOCG4XVMHXQ4NTF6` |
| Backstop v2 | `CBDVWXT433PRVTUNM56C3JREF3HIZHRBA64NB2C3B2UNCKIS65ZYCLZA` |
| Emitter | `CC3WJVJINN4E3LPMNTWKK7LQZLYDQMZHZA7EZGXATPHHBPKNZRIO3KZ6` |
| BLND:USDC pool (Comet), whose token the backstop takes | `CA5UTUUPHYL5K22UBRUVC37EARZUGYOSGK3IKIXG2JLCC5ZZLI4BDWDM` |
| Comet factory | `CDX2TKELFKHP2MWISDCXWWZ73CL7F57GHYRJAWJWNOTLNJNNM7XLT4JY` |
| Mock oracle | `CAZOKR2Y5E2OSWSIBRVZMJ47RUTQPIGVWSAQ2UISGAVC46XKPGDG5PKI` |
| A deployed v2 pool | `CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF` |

Blend's test USDC is **not** the USDC of the Soroswap pool. It is another token, from another issuer.

Blend's mock oracle prices USDC, XLM, wETH and wBTC, not PTSI, and it is shared, so its asset list is not ours to change. Hence our own price feed, `CBPPHHZSV5IKVPDT4RBC2RILZEBBW7LS4UCA5CPYW5FWDZN4LJUEIBNQ`.

### Sources

All read on 24 December 2026.

| Source | Used for |
|---|---|
| <https://github.com/blend-capital/blend-utils> (`testnet.contracts.json`, `README.md`, `src/`) | Addresses, deployment parameters |
| <https://github.com/blend-capital/blend-contracts-v2> (`pool-factory/`, `pool/src/`, `backstop/src/`, at `0bf9b74`) | `deploy`, reserve settings, `submit` request types, statuses, the threshold, the price checks, error codes. Read only; no code was copied |
| <https://github.com/blend-capital/blend-ui> (`src/contexts/wallet.tsx`, `.env.testnet`) | The faucet |
| <https://docs.blend.capital/tech-docs/core-contracts/lending-pool/pool-management> | Pool statuses |
| <https://docs.blend.capital/pool-creators/selecting-an-oracle> | A pool's oracle needs SEP-40 `lastprice` and `decimals`, and cannot be changed |

The function names and argument names were also read from the deployed contracts with `stellar contract info interface`.
