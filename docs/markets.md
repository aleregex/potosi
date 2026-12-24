# Markets

PTSI has a swap market on Stellar testnet: a PTSI/USDC pool on [Soroswap](https://soroswap.finance), a third-party exchange. We use its deployed contracts; we deploy and copy none of them.

**Testnet only.** The USDC is Soroswap's test token, which anybody can get for free. It is not Circle's USDC and it has no value. Every price here is PTSI in that token, taken to be worth 1.

## Run it

```bash
pnpm markets:setup      # create and seed the pool; does nothing if it is seeded
pnpm peg:check          # price of PTSI in the pool; exit 1 above 100 bps from 1
pnpm peg:check --json   # the same as one JSON line
pnpm markets:demo       # swaps, a price drop and the arbitrage that undoes it
```

All three need the `stellar` CLI and a network. `markets:setup` and `markets:demo` also need a test price (they wait up to 40 minutes for the reporter) and Soroswap's faucet. `peg:check` needs no key; it exits 2 when the pool cannot be read.

## What the app shows

My vault has a card, **Where you can use your dollars**, that reads the pool and sends nothing. It has no swap button.

| Row | What it says |
|---|---|
| Swap for USDC on Soroswap | The rate, such as `1 PTSI = 0.9961 USDC`; how far that is from 1 dollar; and what the pool holds. More than 1% away from 1, the limit of `peg:check`, it adds a warning that swapping PTSI for bonds at the vault still gives the official price |
| Lend on Blend | `Not available on testnet yet` ([why](#lending-on-blend-blocked)) |

The rate is the pool's middle price, USDC over PTSI, with no fee: a real swap pays less, by the 0.3% fee and by how much it moves the pool. The screen rounds it to 4 decimals and works out the difference from that rounded number. The warning uses the exact price. The dollar is the test USDC, taken to be worth 1.

The app calls `get_reserves`, `token_0` and `token_1` on the pair recorded in `deployments/testnet.json`, and matches each reserve to its token by address. It reads them again whenever it refreshes its other numbers. When nothing is recorded for the deployed PTSI, or the pool is empty, the card says there is no pool to read. In mock mode the pool is [simulated](simulated.md). The math is `lib/potosi/pool.ts`, which the scripts use too.

## Contracts

Listed in `deployments/testnet.json` under `markets.soroswap`.

| What | Address | Taken from |
|---|---|---|
| Router | `CCJUD55AG6W5HAI5LRVNKAE5WDP5XGZBUDS5WNTIVDU7O264UZZE7BRD` | [soroswap/core `public/testnet.contracts.json`](https://github.com/soroswap/core/blob/main/public/testnet.contracts.json) |
| Factory | `CDP3HMUH6SMS3S7NPGNDJLULCOXXEPSHY4JKUKMBNQMATHDHWXRRJTBY` | the same file |
| Test USDC | `CB3TLW74NBIOT3BUWOZ3TUM6RFDF6A4GVIRUQRQZABG5KPOUL4JJOV2F` | [soroswap/core `public/tokens.json`](https://github.com/soroswap/core/blob/main/public/tokens.json), and the [faucet's](https://github.com/soroswap/faucet) token list |
| PTSI/USDC pair | `CBBTWAS2JBVYKNZLWXCR5ZRH2PTJGJJMBYJHNZXDXU35HKH4EEJ37PDW` | the factory's `get_pair` |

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

A market-maker account, used for nothing else, gets its PTSI the way any user does: test bonds locked in the vault. For the current pool it locked 564 bonds, minted 500 PTSI and called `add_liquidity` with **500 PTSI and 500 USDC**, which created the pair. Its test USDC came from the first pool it had seeded. The transaction hashes are in `deployments/testnet.json`.

Its key is a `stellar` CLI identity (`potosi-market-maker`) in `.potosi/stellar` of the checkout that ran the setup. Git ignores the directory. Losing it loses the pool shares and the 564 locked test bonds, and nothing else: `markets:setup` sees liquidity and sends nothing.

### Moving to a new PTSI

A new vault needs a new PTSI ([vault.md](vault.md)), and a pool holds one PTSI. `markets:setup` then creates the pair of the new one and moves the old entry of `deployments/testnet.json` to `superseded.markets`.

On 24 December 2026, when the vault with the 92% close line was deployed, the market maker first closed its old position, with these calls made one by one, not by a script of this repository:

| Call | Result | Transaction |
|---|---|---|
| Router `remove_liquidity`, all its shares of the pair `CBGCZ7EI…HBBJ` | 501.1140812 old PTSI and 499.1491730 USDC | [`3c99243e…461b`](https://stellar.expert/explorer/testnet/tx/3c99243eb1cb124f5a14329ab7600a7fbde9151ebd37ebe51ed70ac1983f461b) |
| Old vault `repay(500)` | Debt 0 | [`2c2e64b9…ed6a`](https://stellar.expert/explorer/testnet/tx/2c2e64b9d0182adc8fd5f27f799ab6dcf2455be2f26ac31ef71fccda6a65ed6a) |
| Old vault `withdraw(564)` | Collateral 0 | [`c7de1231…5b9c`](https://stellar.expert/explorer/testnet/tx/c7de1231256acd49a4d3e673c8fac393bef95e7e42ba73cb7e482f027eb65b9c) |

Nothing is left locked in the old vault for this account. It keeps 1.1140812 old PTSI, which the pool had gained from the demo's swaps, and the old pair keeps the dust that belongs to the shares nobody holds: 0.0001003 old PTSI and 0.0000999 USDC.

## Why the price returns to 1

`redeem` burns PTSI and pays bonds from the vault's reserve, worth 1 per PTSI at the official value less the 0.1% redemption fee ([vault.md](vault.md)). When PTSI is cheap in the pool, buying it there and redeeming it pays, and the buying raises the price. It stops paying when the next PTSI costs, with the pool's 0.3% fee, what its bonds are worth: at a pool price of about 0.996. So this mechanism brings the price back to about 40 bps under 1, not to 1.

`redeem` needs the reserve. The reserve only holds bonds that somebody sold to the vault (`sell`), less what was redeemed. On the day of the run it held 63.17 bonds from earlier sales, so the demo needed no sale; when it is short, the demo first has another account sell. With an empty reserve, `redeem_from` is the other way, under its own conditions; the demo does not use it.

## The demo run

Output: [evidence/markets-demo.txt](evidence/markets-demo.txt), without the package manager's header and Node's module-type warning.

| Step | Result |
|---|---|
| Swap 2 PTSI for USDC and back | Each received exactly the router's quote. The round trip cost 0.0119347 PTSI |
| Sell 13.0286056 PTSI | Price 0.9499048, 501 bps under 1. `peg:check` exit 1 |
| Spend 11.7201895 USDC, redeem 12.0132197 PTSI | 11.0603765 bonds, worth 12.0012064 at 1.0850631: a gain of 0.2810169 |
| Pool afterwards | Price 0.9960731, 40 bps under 1. `peg:check` exit 0 |

## What this shows, and what it does not

Shown, with real testnet transactions:

- PTSI can be swapped for another token on a market we did not write.
- After a sale that moved the price 5%, one arbitrage through `redeem` was profitable and brought it back within 1%.

Not shown:

- **Nobody arbitrages by themselves.** The demo's own account does it. No bot watches the pool: `peg:check` runs only when somebody runs it, and the app warns only whoever has My vault open.
- **A price above 1.** The opposite trade (getting PTSI from the vault and selling it) was not run.
- **Depth.** The pool holds about 500 of each. A few dozen PTSI move it by percents.
- **Value.** Both tokens are test tokens. The gain is counted with the test USDC at 1 and the bond at our own official value.
- **A lasting deployment.** A testnet reset removes the pool and Soroswap's addresses may change. Update the constants in `scripts/lib/markets-net.ts` from their file and run the setup again.
- **The other exchanges.** Soroswap's aggregator is not used: its documentation says it has no testnet deployment with live venues.

A lending market for PTSI on [Blend](https://www.blend.capital) is not done: see below.

## Lending on Blend: blocked

**There is no working Blend market for PTSI.** Nothing can be supplied or borrowed. A Blend v2 pool lends only once its backstop holds a minimum deposit, and one claim from Blend's testnet faucet gives about 4% of it. Found on 24 December 2026.

### What is required

- Borrowing needs pool status 0 or 1. Status 0, which the admin sets, and status 1, which `update_status` sets, both need the backstop threshold.
- The threshold is `BLND^4 * USDC >= 100,000^5`, in whole tokens, over what the deposited BLND:USDC LP tokens are a share of.
- At the pool's ratio of that day (14,269,830 BLND, 1,058,047 USDC, 1,771,890 LP tokens) that is **20,894 LP tokens: about 168,270 BLND and 12,477 USDC**, or about 62,400 USDC bought in as one asset.

### What can be obtained

| Route | What it gives |
|---|---|
| [Blend's faucet](https://github.com/blend-capital/blend-ui/blob/main/src/contexts/wallet.tsx), one claim | 5,000 BLND, 1,000 USDC, 0.5 wETH, 0.05 wBTC. The BLND and USDC make about 831 LP tokens |
| The same account asking again | A transaction with no operations: the faucet pays an account once |
| Stellar's order book | No offers selling Blend's USDC or BLND for XLM |
| Soroswap | An XLM/USDC pair holding about 5,800 USDC; no XLM/BLND pair |

Borrowing against everything else the account holds would not close the gap. At the mock oracle's prices, its about 20,000 XLM (0.42 each) and the claim's wETH (4,000) and wBTC (100,000) are worth about 15,400. Adding the claim's 2,500 in BLND and USDC, the total stays under 30% of what is needed even with every unit borrowed. That borrowing was not tried.

About 26 claims from 26 throwaway accounts, sent on to one, would reach the threshold. **We did not do that.** It works around the faucet's once-per-account limit on a shared service that is not ours. To go on, either:

- Blend's team sends or approves about 130,000 BLND and 26,000 test USDC, or about 21,500 LP tokens; or
- the project owner decides that claiming from many accounts is acceptable.

### What was left on testnet

Created before the limit showed, by the market-maker account. None of it is recorded in `deployments/testnet.json`, and nothing uses it.

| What | Address or amount |
|---|---|
| Pool, status 6 (setup): no supplying, no borrowing | `CBOTU5VL7Y6CXFTLDJZKTFM375AIYZZ5F3MLDLFJQCUATLMMZXQI64DX` ([creation](https://stellar.expert/explorer/testnet/tx/bd94d710e702cd7ff5b8ecb4f47cbad5585521a532c359f715f7ca0f042036ae)) |
| Its PTSI reserve | collateral factor 0.75, liability factor 0.75 |
| Its USDC reserve | collateral factor 0.90, liability factor 0.90 |
| Its backstop | empty |
| Its price feed: a second instance of `contracts/test-oracle`, price 1 for any asset | `CBPPHHZSV5IKVPDT4RBC2RILZEBBW7LS4UCA5CPYW5FWDZN4LJUEIBNQ`. The price expires for the pool after a day |
| One faucet claim, held by the market maker | 5,000 BLND, 1,000 USDC, 0.5 wETH, 0.05 wBTC ([transaction](https://stellar.expert/explorer/testnet/tx/680650dbe7c2c272a52407943f434fe03a26a29ee98ae0c97cdfae3506b0add2)) |

The factors were chosen so that at most 67.5 USDC could be owed against 100 PTSI. No deposit, borrow, repayment, withdrawal or refusal was ever run.

The local branch `markets/blend-wip` keeps the unfinished setup script. Its backstop, activation and lending steps have never run.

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

Blend's mock oracle prices USDC, XLM, wETH and wBTC, not PTSI, and it is shared, so its asset list is not ours to change.

### Sources

All read on 24 December 2026.

| Source | Used for |
|---|---|
| <https://github.com/blend-capital/blend-utils> (`testnet.contracts.json`, `README.md`, `src/`) | Addresses, deployment parameters, the mock oracle's setup |
| <https://github.com/blend-capital/blend-contracts-v2> (`pool-factory/`, `pool/src/pool/`, `backstop/src/`) | `deploy`, reserve settings, statuses, the threshold, the price checks. Read only; no code was copied |
| <https://github.com/blend-capital/blend-ui> (`src/contexts/wallet.tsx`, `.env.testnet`) | The faucet |
| <https://docs.blend.capital/tech-docs/core-contracts/lending-pool/pool-management> | Pool statuses |
| <https://docs.blend.capital/pool-creators/selecting-an-oracle> | A pool's oracle needs SEP-40 `lastprice` and `decimals`, and cannot be changed |
