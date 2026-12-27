# Potosí

[![CI](https://github.com/aleregex/potosi/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/aleregex/potosi/actions/workflows/ci.yml)

**Potosí puts tokenized Treasury bonds to work. They earn interest, but to spend them you sell them, or you borrow in a pool that needs lenders' dollars and charges interest. Here you lock your bonds on Stellar, get dollars (PTSI) against them without a lender or interest, and spend those dollars while the bonds keep earning.**

- **Why it is needed.** On <!-- figure:market-date -->27 December 2026<!-- /figure --> Stellar held <!-- figure:market-total -->$12.1 million<!-- /figure --> of USTRY, a tokenized US Treasury bond, <!-- figure:market-largest-share -->86%<!-- /figure --> of it in one account. Lending against it already exists and is barely used: the lending contracts we checked held <!-- figure:market-lending -->$1,932<!-- /figure --> of it (`pnpm market:figure`). In February a pool that believed a pushed price lent <!-- figure:february-lent -->$10,871,337<!-- /figure --> against <!-- figure:february-worth -->$162,034<!-- /figure --> of USTRY. Articles report <!-- figure:february-reported-high -->$10.97 million<!-- /figure --> and <!-- figure:february-reported-low -->$10.2 million<!-- /figure -->, which we could not reproduce ([the record](docs/february.md)).
- **What a holder gains.** Dollars without selling, on any day when at least two price sources read in the last <!-- figure:reading-age -->2 hours<!-- /figure --> agree with the bond's official value and that value is at most <!-- figure:pause-age -->96 hours<!-- /figure --> old. The bonds stay theirs and keep earning ([how the vault works](docs/vault.md)).
- **What it costs.** No interest. The limit is <!-- figure:limit-fresh -->90%<!-- /figure --> of what the bonds are worth, and falls to <!-- figure:limit-aged -->80%<!-- /figure --> as the official price ages. The two fees are <!-- figure:fee-sell -->0.20%<!-- /figure --> when bonds are sold to the vault and <!-- figure:fee-redeem -->0.10%<!-- /figure --> when PTSI is exchanged for bonds ([the numbers and why](docs/parameters.md)).
- **What it cannot prevent.** The issuer can freeze the bonds or take them back ([freeze.md](docs/freeze.md)). For the real bond, only [one independent source](docs/mainnet.md#prices) could contradict a wrong official value. In a market, the dollars are worth [what somebody pays for them](docs/markets.md#what-this-shows-and-what-it-does-not).

**Limits today.** Testnet only, with a test bond and price sources that are [stand-ins of ours](docs/simulated.md#testnet). [No audit](docs/security.md).

- **With the real bond, nobody could get dollars most of the day.** Under the deployed limit of <!-- figure:reading-age -->2 hours<!-- /figure -->, the feed of its official value was recent enough <!-- figure:accrual-readable -->18.2%<!-- /figure --> of the time, and it is one of only two feeds. A mainnet run needs [a longer limit](docs/mainnet.md#prices), and still has one independent source.
- **Two stolen keys can take bonds**, and the fix needs a new release of the contracts. The price admin's key takes nearly every bond, with no delay, and cannot be replaced; on testnet the same account is also the vault's admin and the bond's issuer ([S-15](docs/security.md#s-15)). The price reporter's key can drain the vault's reserve, and then take from loans near the limit ([S-14](docs/security.md#s-14)). [Every open finding](docs/security.md#open-findings).

## Try it

**https://potosi-lemon.vercel.app** runs on testnet with test money. <!-- figure:site-state -->**The site is behind this repository.** When last checked, on 27 December 2026, it did not have: the button for a test account, `/proof`, `/accounts`, six attacks in Break It (it had five).<!-- /figure --> In this repository's version, one tap on **Try with a test account** opens a real testnet account, with no wallet and nothing to install. `pnpm test:e2e:testnet` walks from that tap to a refused request and fails if it takes more than <!-- figure:one-tap-limit -->90 seconds<!-- /figure -->.

- **A loan recorded on <!-- figure:loan-date -->27 December 2026<!-- /figure -->:** <!-- figure:loan-links -->[test bonds received](https://stellar.expert/explorer/testnet/tx/a7a5414f5698a3cb0e1aacc70c693e94a666c4cd7b1e87017a63af2340aa2664), [bonds set aside](https://stellar.expert/explorer/testnet/tx/9bbfd6ea4f00f7f84dd5354e3395e30e1640e952579ddf0992dcb998bc4f9a7a), [dollars out](https://stellar.expert/explorer/testnet/tx/4fddc05a00c142b5b408bddd5b468981214f02054c26a9aaa0de3307f41c3364), [dollars given back](https://stellar.expert/explorer/testnet/tx/29bd15969f9109bf2d87cdbd4b2f220a953f34b82f473b476e487d2fc26c4aa9), [bonds free](https://stellar.expert/explorer/testnet/tx/54be251f87ef81fa2610cc31ea1d362b67f0e0048ea98eea8dd0f2b8d61ed149)<!-- /figure -->. In the same loan, <!-- figure:loan-refused -->[a request over the limit, refused](https://stellar.expert/explorer/testnet/tx/09b1d3d37b1d671a23e94470c0621f7e3ed15f5411eaf565a55d60bab80962ef)<!-- /figure -->. `pnpm judge` decodes these transactions.
- **The last loan on testnet** has a page of text that needs no scripts, `/proof`. This repository's version has it. [On the published site](https://potosi-lemon.vercel.app/proof), <!-- figure:site-proof -->it is not there yet: the address answered 404 on 27 December 2026<!-- /figure -->. `pnpm judge --live` looks again.

## Check it

```bash
pnpm install          # Node 22 or 24, and pnpm
pnpm judge            # the recorded evidence, with no network, wallet or key
pnpm judge --live     # the same, then against testnet
pnpm demo             # makes a loan on testnet, then serves the simulated app (--mode testnet: the real one)
pnpm proof            # every claim in docs/claims.json; needs the stellar CLI
```

`pnpm judge` took <!-- figure:judge-time -->1.5 seconds<!-- /figure --> on <!-- figure:judge-date -->27 December 2026<!-- /figure -->. It prints PASS or FAIL per check, and the one that covers `/proof` fails while the published site lacks that page. `pnpm proof` checks <!-- figure:claims -->119<!-- /figure --> claims. `pnpm test:contracts` is slow the first time: with nothing compiled it took <!-- figure:contracts-time -->4 minutes<!-- /figure --> (<!-- figure:contracts-machine -->Apple M4 Pro, 12 cores<!-- /figure -->), downloads apart. What each command checks and what it does not: [JUDGE.md](JUDGE.md).

## Where to look

| | What is there | What checks its evidence |
|---|---|---|
| Working product | The app and [its contracts on testnet](#contracts-on-testnet) | `pnpm judge --live`, `pnpm demo` |
| Innovation | [A limit that falls as the price ages](#an-old-price), and a rule that refuses the pushed price of [February](docs/february.md) | `pnpm february --offline`, `pnpm accrual --offline` |
| Market fit | [Three rings](docs/market.md), two measured on the network and one taken from a public page, with what it earns and hard questions | `pnpm market:assets --check` |
| Code quality | <!-- figure:tests-app -->1,506<!-- /figure --> app tests and <!-- figure:tests-contracts -->508<!-- /figure --> contract tests passed at the last count. Of <!-- figure:mutants-viable -->508<!-- /figure --> small changes made to the price and vault contracts to break them, the tests caught <!-- figure:mutants-caught -->502<!-- /figure -->; of <!-- figure:mutants-pricing-viable -->174<!-- /figure --> made to the app's copy of the price rules, <!-- figure:mutants-pricing-caught -->163<!-- /figure --> ([each of the others](docs/verification.md#mutation-testing)) | `pnpm test`, `pnpm test:contracts` |

These commands check evidence. None of them is a verdict on a row ([what each one does not show](JUDGE.md)).

## Market

- **The bond Potosí is built around:** USTRY, <!-- figure:market-total -->$12.1 million<!-- /figure -->, of which swap pools held <!-- figure:market-swap -->$1.1 million<!-- /figure -->. **One account held <!-- figure:market-largest-share -->86%<!-- /figure --> of it**, and we do not know whose it is ([what was counted](docs/market.md#ring-1-ustry)).
- **The same network:** <!-- figure:assets-total -->$606.6 million<!-- /figure --> in <!-- figure:assets-count -->11<!-- /figure --> tokenized Treasury funds and notes on <!-- figure:assets-date -->27 December 2026<!-- /figure -->, counting only those whose address we could confirm. Left out: <!-- figure:assets-left-out -->BENJI, gBENJI, sgBENJI, grBENJI and SWEEP<!-- /figure -->. With its own list, <!-- figure:networks-name -->RWA.xyz<!-- /figure --> gives <!-- figure:networks-stellar -->$1.85 billion<!-- /figure --> for Stellar. The vault as written could hold <!-- figure:assets-as-is -->$556.1 million<!-- /figure --> of what we counted, each bond in its own vault. Most of that is one token, <!-- figure:assets-largest -->USDY<!-- /figure -->, with one price feed on Stellar where our rules ask for two, so nobody could get dollars against it today ([asset by asset](docs/market.md#ring-2-the-same-network)).
- **Every network:** <!-- figure:networks-total -->$15.45 billion<!-- /figure --> on <!-- figure:networks-date -->26 December 2026<!-- /figure -->, according to one page, which we did not measure: <!-- figure:networks-source -->[RWA.xyz](https://app.rwa.xyz/treasuries.md)<!-- /figure -->. Potosí does not bring bonds from other networks.
- **Who adopts it, and what it earns.** A holder presses once, a wallet adds [one button](docs/market.md#who-adopts-it) and, because our client is not a published package, copies its folder. An issuer changes nothing in its token. The fees come to <!-- figure:earn-once -->$2,400<!-- /figure --> a year for each <!-- figure:earn-example -->$1,000,000<!-- /figure --> of bonds, [under assumptions we write out](docs/market.md#what-it-earns), and stay in the vault.
- **Why now.** <!-- figure:quote-working-share -->"About 0.1% of Stellar's $3.56B in RWAs is working as collateral."<!-- /figure --> (<!-- figure:quote-working-share-source -->[RedStone Research, "Next Phase for RWAs on Stellar: Putting $3.5 Billion to Work"](https://redstone.finance/research/next-phase-rwa-stellar-2026/), figures as of 16 October 2026, read on 27 December 2026<!-- /figure -->.) <!-- figure:quote-next-step -->"The next step is putting these assets to work: a tokenized fund share posted as collateral, financed in repo, or spent in a payment."<!-- /figure --> (<!-- figure:quote-next-step-source -->[Stellar Development Foundation, "2026 on Stellar: The year money moved and institutional adoption scaled"](https://stellar.org/blog/foundation-news/stellar-2026-year-in-review), figures as of 21 December 2026, read on 27 December 2026<!-- /figure -->.) Neither speaks of Potosí, and the first report also shows lending markets for these assets with almost nothing borrowed: [demand may be weak](docs/market.md#hard-questions).

**Who has used it.** Recorded on <!-- figure:accounts-date -->27 December 2026<!-- /figure -->, <!-- figure:accounts-total -->101<!-- /figure --> accounts had used the vault: <!-- figure:accounts-ours -->13<!-- /figure --> are ours, <!-- figure:accounts-cannot-tell -->88<!-- /figure --> cannot be told apart from our own test runs, and <!-- figure:accounts-not-ours -->0<!-- /figure --> are confirmed as somebody else's ([how they are counted](docs/simulated.md#testnet)). That is the recorded count; `pnpm judge --live` counts again now.

**Whose code it is.** The first commit is from <!-- figure:first-commit -->23 December 2026<!-- /figure --> (`git log --reverse`). Not ours, used unmodified: <!-- figure:third-party-packages -->`next` 16.5.3 (MIT), `react` 19.3.1 (MIT), `react-dom` 19.3.1 (MIT), `@stellar/stellar-sdk` 17.5.0 (Apache-2.0), `@stellar/varial-sdk` 7.0.0 (Apache-2.0), `smart-account-kit` 0.11.1 (Apache-2.0), `soroban-sdk` 28.0.0 and 29.0.1 (Apache-2.0), `stellar-tokens` 0.8.0 (MIT)<!-- /figure -->; on testnet, the contracts of <!-- figure:third-party-contracts -->Soroswap ([Apache-2.0](https://github.com/soroswap/core/blob/main/LICENSE)), Blend ([MIT](https://github.com/blend-capital/blend-contracts-v2/blob/main/LICENSE)), OpenZeppelin's smart account ([MIT](https://github.com/OpenZeppelin/stellar-contracts/blob/main/LICENSE)), Circle's CCTP ([Apache-2.0](https://github.com/circlefin/stellar-cctp))<!-- /figure -->.

## Who it is for

Someone who holds a tokenized Treasury bond, needs dollars on a Saturday and wants the bond back. The issuer of USTRY redeems for bank money [on business days](https://etherfuse.com/products/stablebonds). On Stellar the holder can also sell into a pool, [if it has enough liquidity](https://support.etherfuse.com/articles/7757063545-+how-on-chain-purchases-and-redemptions-work). Either way the bond is gone, and so is what it would have earned. Lending pools take it too, if somebody has put in dollars to lend, and charge interest.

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

**Try to break it.** On [Break It](https://potosi-lemon.vercel.app/break-it) your browser deploys its own copy of the contracts and attacks it, live. This repository's version has <!-- figure:break-it-attacks -->six<!-- /figure --> attacks; <!-- figure:site-attacks -->the published site had five on 27 December 2026<!-- /figure -->. They are: borrow over the limit, a lying price source, frozen bonds, a helper key that tries to steal, an aging price, and the one of February, replayed from its public record. `pnpm break-it` runs the first five from the command line against the shared contracts; without our admin key, add `--no-admin` to run three of the five.

What the replay of February shows is narrow. The lender it is compared with lends whatever was asked while the pushed price allows it, so its total is the record's own, not a finding of the model. And the refusal rests on trusting an official value, which for that day comes from the issuer's page and not from the chain ([what it does not show](docs/february.md#what-it-does-not-show)).

The test tokens have no value: the dollars can be sent and swapped on testnet, not spent in a shop.

## How it works

![Bonds go into the vault, dollars come out, and paying them back unlocks the bonds](docs/assets/how-it-works.svg)

1. **Lock.** Your bonds go into the vault, and what they earn stays yours.
2. **Get dollars.** PTSI for up to 90% of what the bonds are worth. The contracts charge no interest or fee for this.
3. **Spend.** Send PTSI at any hour. Pay it back to unlock the bonds.

**Borrow 80% or less and no other user can take your bonds** while their official price holds. That says nothing about the issuer, who can freeze or take them, nor about whoever has the price admin's key, who can lower that price ([S-15](docs/security.md#s-15)). If the bonds lose value, the same debt can pass 80%. Above it, somebody redeeming PTSI may take some of them when the vault's own reserve runs out, and your debt falls by the same value.

### An old price

A bond's official price can go silent, over a weekend for example. As it ages, the limit for new dollars falls from 90% to 80%, and once it is 96 hours old no new dollars are issued. That is the age of the issuer's official price. Separately, new dollars need readings under 2 hours old from at least two market price sources (oracles), close to the official price. An old price alone never makes a loan closable. A loan can be closed only when it is above 92% of what its bonds are worth, and still is 24 hours after somebody reports it. [The rules](docs/vault.md), [the numbers and why](docs/parameters.md).

**The real bond has hardly needed this so far.** From <!-- figure:accrual-first -->12 May 2026<!-- /figure --> to <!-- figure:accrual-last -->24 December 2026<!-- /figure --> its official value was never older than <!-- figure:accrual-oldest -->21.0 hours<!-- /figure -->. The limit would have fallen to <!-- figure:accrual-lowest-limit -->88.5%<!-- /figure --> at the lowest and been under 90% for <!-- figure:accrual-below-top -->0.21%<!-- /figure --> of the time, and the stages of 72 and 96 hours were never reached ([how it was worked out](docs/accrual.md#how-far-the-borrowing-limit-would-have-fallen)).

### The price between two official values

A bond earns a little every day, so between one official value and the next the price contract adds a small daily amount: the accrual price. We replayed that rule over every official value of USTRY from <!-- figure:accrual-first -->12 May 2026<!-- /figure --> to <!-- figure:accrual-last -->24 December 2026<!-- /figure -->. With no update missed, it was at most <!-- figure:accrual-worst -->1.82<!-- /figure --> basis points too high (a basis point is 0.01%). Leaving updates out, to imitate a silence of any length within those months, it was at most <!-- figure:accrual-worst-silence -->2.26<!-- /figure -->. It was above the next official value in <!-- figure:accrual-above -->82<!-- /figure --> of <!-- figure:accrual-updates -->643<!-- /figure --> updates, mostly because the feed repeated a value or because the value fell, which it did <!-- figure:accrual-falls -->19<!-- /figure --> times. The daily amount was chosen by looking at this same history, so this shows how well it fits the past, not how well it predicts. [Method and limits](docs/accrual.md).

![Official values of USTRY, the accrual price, and the gap between them](docs/evidence/accrual-history.svg)

### Three ways out

| Way out | What you give and get | Limit |
|---|---|---|
| Pay back | Your PTSI for your own locked bonds | It needs no price, and no pause stops it. Above 80%, somebody can make a repayment of the whole debt fail by paying a tiny part of it first; repaying a part still works ([S-12](docs/security.md#s-12)). Bonds do not leave while their issuer has frozen you or the vault |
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
pnpm test                # the app's tests; pnpm test:contracts runs the contracts', slowly the first time
```

The tests run <!-- figure:coverage-lines -->98.7%<!-- /figure --> of the lines of the price and vault contracts. If the `stellar` CLI is installed, `pnpm demo` prints a link per transaction of its loan; the app it serves is the simulated one, and `pnpm demo --mode testnet` serves the real one. Every command, setting and fix: [docs/running.md](docs/running.md).
