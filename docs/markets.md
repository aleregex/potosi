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

## Contracts

Listed in `deployments/testnet.json` under `markets.soroswap`.

| What | Address | Taken from |
|---|---|---|
| Router | `CCJUD55AG6W5HAI5LRVNKAE5WDP5XGZBUDS5WNTIVDU7O264UZZE7BRD` | [soroswap/core `public/testnet.contracts.json`](https://github.com/soroswap/core/blob/main/public/testnet.contracts.json) |
| Factory | `CDP3HMUH6SMS3S7NPGNDJLULCOXXEPSHY4JKUKMBNQMATHDHWXRRJTBY` | the same file |
| Test USDC | `CB3TLW74NBIOT3BUWOZ3TUM6RFDF6A4GVIRUQRQZABG5KPOUL4JJOV2F` | [soroswap/core `public/tokens.json`](https://github.com/soroswap/core/blob/main/public/tokens.json), and the [faucet's](https://github.com/soroswap/faucet) token list |
| PTSI/USDC pair | `CBGCZ7EIH6EIWHGATIUIASE3BKCBPMYZORQSJS4KO32XEIBQU7TMHBBJ` | the factory's `get_pair` |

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

A market-maker account, used for nothing else, got its PTSI the way any user does: it took 564 test bonds from the bond's faucet, locked them in the vault and minted 500 PTSI. It got 25,000 test USDC from Soroswap's faucet and called `add_liquidity` with **500 PTSI and 500 USDC**, which created the pair. The five transaction hashes are in `deployments/testnet.json`.

Its key is a `stellar` CLI identity (`potosi-market-maker`) in `.potosi/stellar` of the checkout that ran the setup. Git ignores the directory. Losing it loses the pool shares and the 564 locked test bonds, and nothing else: `markets:setup` sees liquidity and sends nothing.

## Why the price returns to 1

`redeem` burns PTSI and pays bonds from the vault's reserve, worth 1 per PTSI at the official value less the 0.1% redemption fee ([vault.md](vault.md)). When PTSI is cheap in the pool, buying it there and redeeming it pays, and the buying raises the price. It stops paying when the next PTSI costs, with the pool's 0.3% fee, what its bonds are worth: at a pool price of about 0.996. So this mechanism brings the price back to about 40 bps under 1, not to 1.

`redeem` needs the reserve. The reserve only holds bonds that somebody sold to the vault (`sell`), less what was redeemed. On the day of the run it held 5,634 bonds from earlier sales, so the demo needed no sale; when it is short, the demo first has another account sell. With an empty reserve, `redeem_from` is the other way, under its own conditions; the demo does not use it.

## The demo run

Output: [evidence/markets-demo.txt](evidence/markets-demo.txt), without the package manager's header and Node's module-type warning.

| Step | Result |
|---|---|
| Swap 2 PTSI for USDC and back | Each received exactly the router's quote. The round trip cost 0.0119347 PTSI |
| Sell 13.0286056 PTSI | Price 0.9499048, 501 bps under 1. `peg:check` exit 1 |
| Spend 11.7201895 USDC, redeem 12.0132197 PTSI | 11.0604672 bonds, worth 12.0012063 at 1.0850542: a gain of 0.2810168 |
| Pool afterwards | Price 0.9960731, 40 bps under 1. `peg:check` exit 0 |

## What this shows, and what it does not

Shown, with real testnet transactions:

- PTSI can be swapped for another token on a market we did not write.
- After a sale that moved the price 5%, one arbitrage through `redeem` was profitable and brought it back within 1%.

Not shown:

- **Nobody arbitrages by themselves.** The demo's own account does it. No bot watches the pool, and `peg:check` runs only when somebody runs it.
- **A price above 1.** The opposite trade (getting PTSI from the vault and selling it) was not run.
- **Depth.** The pool holds about 500 of each. A few dozen PTSI move it by percents.
- **Value.** Both tokens are test tokens. The gain is counted with the test USDC at 1 and the bond at our own official value.
- **A lasting deployment.** A testnet reset removes the pool and Soroswap's addresses may change. Update the constants in `scripts/lib/markets-net.ts` from their file and run the setup again.
- **The other exchanges.** Soroswap's aggregator is not used: its documentation says it has no testnet deployment with live venues.

A lending market for PTSI on [Blend](https://www.blend.capital) is not done.
