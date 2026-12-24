# How much of the bond is in use

The [README](../README.md) says how many dollars of one tokenized US Treasury bond, USTRY, are on Stellar and how many of them are in lending pools. This page says how that is measured. `pnpm market:figure` measures it again; `pnpm proof` fails when the recorded figures stop holding.

Read on <!-- figure:market-date -->24 December 2026<!-- /figure -->:

| | Dollars |
|---|---:|
| All USTRY on Stellar | <!-- figure:market-total-exact -->12,114,102<!-- /figure --> |
| In swap pools | <!-- figure:market-swap-exact -->1,149,674<!-- /figure --> |
| In lending pools | <!-- figure:market-lending-exact -->1,931<!-- /figure --> |
| In the largest single account | <!-- figure:market-largest-exact -->10,358,002<!-- /figure --> |

## How it is measured

Mainnet is only read: no key, nothing signed, nothing sent.

- **All of it** is what [Horizon reports for the asset](https://horizon.stellar.org/assets?asset_code=USTRY&asset_issuer=GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC): accounts, contracts, liquidity pools and claimable balances added up, times the bond's official value from RedStone's feed ([accrual.md](accrual.md#sources)).
- **Pools.** `scripts/lib/market.ts` names 11 lending contracts and 9 swap contracts, and the script asks the bond's token for the balance of each. The network's own liquidity pools count as swap pools.
- **How the contracts were found**, on 24 December 2026: the public registry at `api.stellarindex.io` lists the contracts of each protocol and their tokens. Every lending pool in it that answers `get_reserve_list` was asked whether it takes USTRY. One more lending contract came from a published list of USTRY holders.

Horizon also reports how much USTRY contracts hold in all. The contracts named here held more than 99% of that on the day they were listed, so no other contract held much.

## What it does not show

- **Other bonds.** Only USTRY is counted. Other tokenized Treasury funds exist on Stellar, some larger, with their own rules about who may hold them.
- **Who holds it.** One account holds most of the supply. We do not know who controls it, or whether it holds the bond for others.
- **Use outside Stellar.** An account can hold bonds for a bridge or a custodian, and a loan could be made against them elsewhere. That looks like an ordinary balance here.
- **Lending without a pool**, by agreement between two parties.
- **New contracts.** The list is from one day. A pool created later is not in it until somebody adds it.

## Tolerance

`pnpm market:figure --check` passes while the total, the swap pools and the largest account are within 15% of the recorded figures and the lending pools hold less than $10,000. `pnpm market:figure --update` records new ones.
