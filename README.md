# Potosí

[![CI](https://github.com/aleregex/potosi/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/aleregex/potosi/actions/workflows/ci.yml)

**Tokenized Treasury bonds earn interest, but to spend them you have to sell them. Potosí puts them to work: lock your bonds on Stellar, get dollars (PTSI) against them, and spend those dollars any day while the bonds keep earning.**

- **Why it is needed.** On <!-- figure:market-date -->27 December 2026<!-- /figure --> Stellar held <!-- figure:market-total -->$12.1 million<!-- /figure --> of USTRY, a tokenized US Treasury bond, and the lending contracts we checked held <!-- figure:market-lending -->$1,932<!-- /figure --> of it (`pnpm market:figure`). In February a pool that believed a pushed price lent <!-- figure:february-lent -->$10,871,337<!-- /figure --> against <!-- figure:february-worth -->$162,034<!-- /figure --> of USTRY. Articles report <!-- figure:february-reported-high -->$10.97 million<!-- /figure --> and <!-- figure:february-reported-low -->$10.2 million<!-- /figure -->, which we could not reproduce ([the record](docs/february.md)).
- **What a holder gains.** Dollars on any day, without selling. The bonds stay theirs and keep earning ([how the vault works](docs/vault.md)).
- **What it costs.** No interest. The limit is <!-- figure:limit-fresh -->90%<!-- /figure --> of what the bonds are worth, and falls to <!-- figure:limit-aged -->80%<!-- /figure --> as the official price ages. The two fees are <!-- figure:fee-sell -->0.20%<!-- /figure --> when bonds are sold to the vault and <!-- figure:fee-redeem -->0.10%<!-- /figure --> when PTSI is exchanged for bonds ([the numbers and why](docs/parameters.md)).
- **What it cannot prevent.** The issuer can freeze the bonds or take them back ([freeze.md](docs/freeze.md)). For the real bond, only [one independent source](docs/mainnet.md#prices) could contradict a wrong official value. In a market, the dollars are worth [what somebody pays for them](docs/markets.md#what-this-shows-and-what-it-does-not).

**Limits today.** Testnet only, with a test bond and price sources that are [stand-ins of ours](docs/simulated.md#testnet). [No audit](docs/security.md). Findings are [open](docs/security.md#open-findings), among them [S-14](docs/security.md#s-14): whoever steals the price reporter's key can drain the vault's reserve, and the fix needs a new release of the contracts.

## Try it

**https://potosi-lemon.vercel.app** runs on testnet with test money. In the version in this repository, one tap on **Try with a test account** opens a real testnet account, with no wallet and nothing to install. `pnpm test:e2e:testnet` walks from that tap to a refused request and fails if it takes more than <!-- figure:one-tap-limit -->90 seconds<!-- /figure -->.

- **A loan recorded on <!-- figure:loan-date -->27 December 2026<!-- /figure -->:** <!-- figure:loan-links -->[test bonds received](https://stellar.expert/explorer/testnet/tx/a7a5414f5698a3cb0e1aacc70c693e94a666c4cd7b1e87017a63af2340aa2664), [bonds set aside](https://stellar.expert/explorer/testnet/tx/9bbfd6ea4f00f7f84dd5354e3395e30e1640e952579ddf0992dcb998bc4f9a7a), [dollars out](https://stellar.expert/explorer/testnet/tx/4fddc05a00c142b5b408bddd5b468981214f02054c26a9aaa0de3307f41c3364), [dollars given back](https://stellar.expert/explorer/testnet/tx/29bd15969f9109bf2d87cdbd4b2f220a953f34b82f473b476e487d2fc26c4aa9), [bonds free](https://stellar.expert/explorer/testnet/tx/54be251f87ef81fa2610cc31ea1d362b67f0e0048ea98eea8dd0f2b8d61ed149)<!-- /figure -->. In the same loan, <!-- figure:loan-refused -->[a request over the limit, refused](https://stellar.expert/explorer/testnet/tx/09b1d3d37b1d671a23e94470c0621f7e3ed15f5411eaf565a55d60bab80962ef)<!-- /figure -->. `pnpm judge` decodes these transactions.
- **The last loan on testnet** is on [`/proof`](https://potosi-lemon.vercel.app/proof), a page of text that needs no scripts. The site is updated apart from this repository, and `pnpm judge --live` says whether it serves that page.

## Check it

```bash
pnpm install          # Node 22 or 24, and pnpm
pnpm judge            # the recorded evidence, with no network, wallet or key
pnpm judge --live     # the same, then against testnet
pnpm demo             # builds the app, makes a loan on testnet, serves the app
pnpm proof            # every claim in docs/claims.json; needs the stellar CLI
```

`pnpm judge` took <!-- figure:judge-time -->1.5 seconds<!-- /figure --> on <!-- figure:judge-date -->27 December 2026<!-- /figure -->. It prints PASS or FAIL per check, and the one that covers the published site fails while that site serves an earlier version. `pnpm proof` checks <!-- figure:claims -->119<!-- /figure --> claims. What each command proves and what it does not: [JUDGE.md](JUDGE.md).

## Where to look

| | What is there | How to confirm it |
|---|---|---|
| Working product | The app and [its contracts on testnet](#contracts-on-testnet) | `pnpm judge --live`, `pnpm demo` |
| Innovation | [A limit that falls as the price ages](docs/price.md), and a rule that refuses the pushed price of [February](docs/february.md) | `pnpm february --offline`, `pnpm accrual --offline` |
| Market fit | [Three rings, measured](docs/market.md), with what it earns and hard questions | `pnpm market:assets --check` |
| Code quality | <!-- figure:tests-app -->1,506<!-- /figure --> app tests and <!-- figure:tests-contracts -->508<!-- /figure --> contract tests passed at the last count. Of <!-- figure:mutants-viable -->508<!-- /figure --> small changes made to the price and vault contracts to break them, the tests caught <!-- figure:mutants-caught -->502<!-- /figure --> ([each of the others](docs/verification.md#mutation-testing)) | `pnpm test`, `pnpm test:contracts` |

## Market

- **The bond Potosí is built around:** USTRY, <!-- figure:market-total -->$12.1 million<!-- /figure -->, of which swap pools held <!-- figure:market-swap -->$1.1 million<!-- /figure --> ([what was counted](docs/market.md#ring-1-ustry)).
- **The same network:** <!-- figure:assets-total -->$606.6 million<!-- /figure --> in <!-- figure:assets-count -->11<!-- /figure --> tokenized Treasury funds and notes on <!-- figure:assets-date -->27 December 2026<!-- /figure -->. The vault as written could hold <!-- figure:assets-as-is -->$556.1 million<!-- /figure --> of it, each bond in its own vault. Most of that is one token, <!-- figure:assets-largest -->USDY<!-- /figure -->, with one price feed on Stellar where our rules ask for two, so nobody could get dollars against it today ([asset by asset](docs/market.md#ring-2-the-same-network)).
- **Every network:** <!-- figure:networks-total -->$15.45 billion<!-- /figure --> on <!-- figure:networks-date -->26 December 2026<!-- /figure -->, according to <!-- figure:networks-source -->[RWA.xyz](https://app.rwa.xyz/treasuries.md)<!-- /figure -->. Potosí does not bring bonds from other networks.
- **Who adopts it, and what it earns.** A holder presses once, a wallet adds [one button](docs/market.md#who-adopts-it), and an issuer changes nothing in its token. The fees come to <!-- figure:earn-once -->$2,400<!-- /figure --> a year for each <!-- figure:earn-example -->$1,000,000<!-- /figure --> of bonds, [under assumptions we write out](docs/market.md#what-it-earns), and stay in the vault.
- **Why now.** <!-- figure:quote-working-share -->"About 0.1% of Stellar's $3.56B in RWAs is working as collateral."<!-- /figure --> (<!-- figure:quote-working-share-source -->[RedStone Research, "Next Phase for RWAs on Stellar: Putting $3.5 Billion to Work"](https://redstone.finance/research/next-phase-rwa-stellar-2026/), 27 October 2026, with data of 16 October 2026<!-- /figure -->.) <!-- figure:quote-next-step -->"The next step is putting these assets to work: a tokenized fund share posted as collateral, financed in repo, or spent in a payment."<!-- /figure --> (<!-- figure:quote-next-step-source -->[Stellar Development Foundation, "2026 on Stellar: The year money moved and institutional adoption scaled"](https://stellar.org/blog/foundation-news/stellar-2026-year-in-review), 21 December 2026<!-- /figure -->.) Neither speaks of Potosí.

**Who has used it.** On <!-- figure:accounts-date -->27 December 2026<!-- /figure -->, <!-- figure:accounts-total -->101<!-- /figure --> accounts had used the vault: <!-- figure:accounts-ours -->13<!-- /figure --> are ours, <!-- figure:accounts-cannot-tell -->88<!-- /figure --> cannot be told apart from our own test runs, and <!-- figure:accounts-not-ours -->0<!-- /figure --> are confirmed as somebody else's ([how they are counted](docs/simulated.md#testnet), `pnpm judge --live`).

**Whose code it is.** The first commit is from <!-- figure:first-commit -->23 December 2026<!-- /figure --> (`git log --reverse`). Not ours, used unmodified: <!-- figure:third-party-packages -->`next` 16.5.3 (MIT), `react` 19.3.1 (MIT), `react-dom` 19.3.1 (MIT), `@stellar/stellar-sdk` 17.5.0 (Apache-2.0), `@stellar/varial-sdk` 7.0.0 (Apache-2.0), `smart-account-kit` 0.11.1 (Apache-2.0), `soroban-sdk` 28.0.0 and 29.0.1 (Apache-2.0), `stellar-tokens` 0.8.0 (MIT)<!-- /figure -->; on testnet, the contracts of <!-- figure:third-party-contracts -->Soroswap ([Apache-2.0](https://github.com/soroswap/core/blob/main/LICENSE)), Blend ([MIT](https://github.com/blend-capital/blend-contracts-v2/blob/main/LICENSE)), OpenZeppelin's smart account ([MIT](https://github.com/OpenZeppelin/stellar-contracts/blob/main/LICENSE)), Circle's CCTP ([Apache-2.0](https://github.com/circlefin/stellar-cctp))<!-- /figure -->.

## Who it is for

Someone who holds a tokenized Treasury bond and needs dollars on a Saturday. The issuer of USTRY redeems for bank money [on business days](https://etherfuse.com/products/stablebonds). On Stellar the holder can also sell into a pool, [if it has enough liquidity](https://support.etherfuse.com/articles/7757063545-+how-on-chain-purchases-and-redemptions-work). Either way the bond is gone, and so is what it would have earned.

## Contracts on testnet

<!-- figure:contracts -->

| Contract on testnet | ID |
|---|---|
| Vault: holds the bonds, issues the dollars | [`CAHKIPKKND3FAHTXVU7YII23ASGWAK5TXG53B35UO4ZMEJT3N2GZFMIT`](https://stellar.expert/explorer/testnet/contract/CAHKIPKKND3FAHTXVU7YII23ASGWAK5TXG53B35UO4ZMEJT3N2GZFMIT) |
| PTSI: the dollars | [`CC2PIQ2JL2KIJKLRG2BLWBA66IPSN5OPEDDP4UYWYUDZ6LM6Q53TIHKN`](https://stellar.expert/explorer/testnet/contract/CC2PIQ2JL2KIJKLRG2BLWBA66IPSN5OPEDDP4UYWYUDZ6LM6Q53TIHKN) |
| Price: official value, accrual, limits | [`CAMZWJNXU4IBIOBXMM4PNNDSLVVLGZQH72YQPNQGS6SUC64B5MCXF3NX`](https://stellar.expert/explorer/testnet/contract/CAMZWJNXU4IBIOBXMM4PNNDSLVVLGZQH72YQPNQGS6SUC64B5MCXF3NX) |
| Bond: our test bond, TBOND | [`CBRAZJWC3OQOLPF32WZXT77VLOSPDPVX5F5GMCAJEPLR3NSFEPNG3BCI`](https://stellar.expert/explorer/testnet/contract/CBRAZJWC3OQOLPF32WZXT77VLOSPDPVX5F5GMCAJEPLR3NSFEPNG3BCI) |
| PTSI/USDC pool on Soroswap | [`CA4N5VGZIKYUHTKQNWIQ53QMPKKMONKX4NINDHGDE2YCAFNX2ZJSKIOO`](https://stellar.expert/explorer/testnet/contract/CA4N5VGZIKYUHTKQNWIQ53QMPKKMONKX4NINDHGDE2YCAFNX2ZJSKIOO) |
| PTSI and USDC lending pool on Blend | [`CA7BH4WW6SLWOBQIONR5BL2NZCCAPBYECM3MDFKMRXSOPLLFZUSK73DM`](https://stellar.expert/explorer/testnet/contract/CA7BH4WW6SLWOBQIONR5BL2NZCCAPBYECM3MDFKMRXSOPLLFZUSK73DM) |

<!-- /figure -->

**Try to break it.** On [Break It](https://potosi-lemon.vercel.app/break-it) your browser deploys its own copy of the contracts and attacks it, live. This version has six attacks: borrow over the limit, a lying price source, frozen bonds, a helper key that tries to steal, an aging price, and the one of February, replayed from its public record. `pnpm break-it` runs the first five from the command line against the shared contracts; without our admin key, add `--no-admin` to run three of the five.

The test tokens have no value: the dollars can be sent and swapped on testnet, not spent in a shop.

## How it works

![Bonds go into the vault, dollars come out, and paying them back unlocks the bonds](docs/assets/how-it-works.svg)

1. **Lock.** Your bonds go into the vault, and what they earn stays yours.
2. **Get dollars.** PTSI for up to 90% of what the bonds are worth. The contracts charge no interest or fee for this.
3. **Spend.** Send PTSI at any hour. Pay it back to unlock the bonds.

**Borrow 80% or less and no other user can take your bonds** while their price holds. Above 80%, somebody redeeming PTSI may take some of them when the vault's own reserve runs out, and your debt falls by the same value.

**What is different: an old price.** A bond's official price can go silent, over a weekend for example. As it ages, the limit for new dollars falls from 90% to 80%, and once it is 96 hours old no new dollars are issued. That is the age of the issuer's official price. Separately, new dollars need readings under 2 hours old from at least two market price sources (oracles), close to the official price. An old price alone never makes a loan closable. A loan can be closed only when it is above 92% of what its bonds are worth, and still is 24 hours after somebody reports it. [The rules](docs/vault.md), [the numbers and why](docs/parameters.md).

### The price between two official values

A bond earns a little every day, so between one official value and the next the price contract adds a small daily amount: the accrual price. We replayed that rule over every official value of USTRY from <!-- figure:accrual-first -->12 May 2026<!-- /figure --> to <!-- figure:accrual-last -->24 December 2026<!-- /figure -->. With no update missed, it was at most <!-- figure:accrual-worst -->1.82<!-- /figure --> basis points too high (a basis point is 0.01%). Leaving updates out, to imitate a silence of any length within those months, it was at most <!-- figure:accrual-worst-silence -->2.26<!-- /figure -->. It was above the next official value in <!-- figure:accrual-above -->82<!-- /figure --> of <!-- figure:accrual-updates -->643<!-- /figure --> updates, mostly because the feed repeated a value or because the value fell, which it did <!-- figure:accrual-falls -->19<!-- /figure --> times. [Method and limits](docs/accrual.md).

![Official values of USTRY, the accrual price, and the gap between them](docs/evidence/accrual-history.svg)

### Three ways out

| Way out | What you give and get | Limit |
|---|---|---|
| Pay back | Your PTSI for your own locked bonds | Paying back always works. Bonds do not leave while their issuer has frozen you or the vault |
| Swap at the vault | PTSI for bonds, without having a loan, at the accrual price less 0.10% | The vault's reserve (bonds people sold to it), or [a loan above 80%](docs/vault.md#redeeming-from-a-position), must have the bonds |
| The market | PTSI for test USDC in a pool on Soroswap, an exchange | A small pool of test tokens, [filled by us](docs/markets.md#what-this-shows-and-what-it-does-not) |

## What is real and what is simulated

| Piece | On testnet |
|---|---|
| Vault, PTSI and price contracts | Real: our code, deployed, with real transactions |
| The bond | A test token of ours. It is not USTRY and nothing backs it |
| The official price | Started as an invented value. Our reporter copies USTRY's real one from mainnet as soon as the feed has a newer value; testnet can hold either, and `node scripts/report-nav.ts --check` says which |
| The three price sources (oracles) | Stand-ins of ours, fed from that same price. They are not independent |
| The swap and lending pools | Real Soroswap and Blend test contracts. The liquidity is ours, and the lending pool's prices are assumed |

In the simulated app nothing leaves the browser. [Every stand-in](docs/simulated.md).

## What is not finished

- **Closing a loan over the 92% line** has contract tests, and has run on testnet only [on separate contracts, with a 60-second delay instead of 24 hours](docs/security.md#shown-on-testnet). The app does not simulate it.
- **A real weekend.** Break It uses the age the price has at that moment. [The 42-hour case](docs/break-it.md#live-on-testnet) is only in the contract tests.
- **New dollars depend on our price job.** It refreshes the three sources. If it stops for 2 hours, [nobody can get dollars on testnet](docs/running.md#what-keeps-testnet-alive) until it runs again.
- **The helper**, a key you may allow to add your bonds or pay back for you, runs on testnet only [from the command line](docs/simulated.md#the-helper-on-testnet).
- **Passkey accounts**, opened with a fingerprint or face instead of a seed phrase, have [no backup passkey](docs/entry.md#not-done): losing the passkey loses the account. They were tested [only with a simulated reader](docs/entry.md#what-is-proven-and-what-is-not).

## Run it and test it

```bash
pnpm install
pnpm dev                 # the simulated app at http://localhost:3000, no keys
pnpm test                # the app's tests; pnpm test:contracts runs the contracts'
```

The tests run <!-- figure:coverage-lines -->98.7%<!-- /figure --> of the lines of the price and vault contracts. If the `stellar` CLI is installed, `pnpm demo` prints a link per transaction of its loan; the app it serves is the simulated one, and `pnpm demo --mode testnet` serves the real one. Every command, setting and fix: [docs/running.md](docs/running.md).
