# Potosí

[![CI](https://github.com/aleregex/potosi/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/aleregex/potosi/actions/workflows/ci.yml)

**Potosí puts tokenized Treasury bonds to work on Stellar. You deposit your bonds and take out dollars (PTSI) against them, without selling, without a lender and without interest. You give the dollars back and withdraw your bonds, which never stopped earning.**

**https://potosi-lemon.vercel.app** opens a testnet account in one tap, with no wallet. Test money only, no audit: [limits today](#limits-today).

![The walk through the app: the way in, an account with no bonds, test bonds, an amount, the receipt, the account with dollars out, giving them back, and a request over the limit that is refused](docs/img/walk.gif)

The simulated app on a desktop, one picture per step. Below, the same app on a phone. `pnpm readme:shots` takes these pictures again.

| Three ways in | The account and its four actions | The receipt | Over the limit: refused |
|---|---|---|---|
| ![First screen on a phone: what Potosí does in three steps, a button for a test account, and buttons for a wallet and for a fingerprint, which are off in the simulation](docs/img/phone-enter.png) | ![Account screen with dollars out: a certificate with the bonds and what is owed, and the actions deposit, take out, give back and withdraw](docs/img/phone-account.png) | ![Receipt stamped delivered, with the dollars received, the bonds deposited and what is owed](docs/img/phone-receipt.png) | ![Request stamped refused, with what was asked, the limit, and nothing received](docs/img/phone-refused.png) |

## How it works

```mermaid
flowchart LR
  holder["Holder"] -->|"bonds"| vault["Vault: keeps the bonds, which go on earning"]
  vault -->|"PTSI, the dollars"| holder
  official["Official value of the bond, copied by our reporter"] --> price["Price contract: price and limit"]
  price -->|"how much can be taken out"| vault
  sources["Market price sources"] --> check{"Close to the official value?"}
  check -->|"yes, at least two"| price
  check -->|"no: a pushed price"| dropped["Reading dropped. Fewer than two left: no new dollars"]
```

```mermaid
sequenceDiagram
  actor Holder
  participant Vault
  participant Price as Price contract
  Holder->>Vault: Deposit bonds
  Holder->>Vault: Take out dollars
  Vault->>Price: What is the price, and the limit?
  Price-->>Vault: Both, or a refusal
  Vault-->>Holder: PTSI, up to the limit
  Note over Holder,Vault: The bonds keep earning. PTSI can be sent at any hour.
  Holder->>Vault: Give the dollars back (needs no price)
  Holder->>Vault: Withdraw the bonds
```

The numbers behind each arrow: [the rules](#the-rules).

## What is here

| Built | How much | See it |
|---|---|---|
| The app | <!-- figure:built-screens -->9<!-- /figure --> screens from the first tap to the refused request, in English and Spanish, and <!-- figure:built-advanced -->16<!-- /figure --> pages behind them | [The screens](docs/app.md#the-nine-screens), `pnpm dev` |
| One tap to dollars | A test makes the whole walk with real testnet transactions, checks that each one succeeded and that the bonds came back, and fails above <!-- figure:one-tap-limit -->90 seconds<!-- /figure --> | [The test](tests/e2e/one-tap.spec.ts), `pnpm test:e2e:testnet` |
| Contracts on testnet | <!-- figure:built-contracts -->4<!-- /figure --> of ours: vault, PTSI, price and test bond. Also <!-- figure:built-price-sources -->3<!-- /figure --> stand-in price sources | [Addresses](#contracts-on-testnet) |
| Attacks | <!-- figure:attacks-recorded -->5<!-- /figure --> recorded on testnet, all refused, and the replay of February. Anybody can run them on their own copy of the contracts | [Break It](https://potosi-lemon.vercel.app/break-it), `pnpm break-it` |
| Evidence that checks itself | <!-- figure:judge-checks -->10<!-- /figure --> checks without a network, and <!-- figure:claims -->119<!-- /figure --> claims, most of them against testnet | `pnpm judge`, `pnpm proof` |
| Tests | <!-- figure:tests-app -->1,551<!-- /figure --> of the app and <!-- figure:tests-contracts -->508<!-- /figure --> of the contracts passed at the last count. <!-- figure:property-tests-count -->16<!-- /figure --> tests state a rule and try it on random cases | `pnpm test`, `pnpm test:contracts` |
| Mutation testing | Small faults put in the code on purpose, and caught by the tests: price contract <!-- figure:mutants-price -->173 of 174<!-- /figure -->, vault <!-- figure:mutants-vault -->329 of 334<!-- /figure -->, the app's copy of the price rules <!-- figure:mutants-pricing -->163 of 174<!-- /figure --> | [Each one left](docs/verification.md#mutation-testing), `pnpm mutants` |
| Coverage | Tests run <!-- figure:coverage-lines -->98.7%<!-- /figure --> of the lines of the price and vault contracts, and <!-- figure:coverage-app -->83.8%<!-- /figure --> of the app's data layer | [By file](docs/verification.md#coverage), `pnpm coverage` |
| Reproducible builds | The source gives the <!-- figure:built-compiled -->5<!-- /figure --> compiled contracts that testnet runs, byte for byte, on a Mac with Apple silicon. On Linux the vault may differ | [How](docs/security.md#reproducible-builds), `pnpm wasm:hashes` |
| A price rule tried on a real bond | Replayed over <!-- figure:accrual-updates -->643<!-- /figure --> official values of USTRY, a tokenized Treasury bond | [Method](docs/accrual.md), `pnpm accrual --offline` |
| A market that is measured | One bond and one network read from mainnet, every network from a public page | [Three rings](docs/market.md), `pnpm market:assets --check` |
| PTSI in other protocols | A swap pool on Soroswap and a lending pool on Blend, on testnet, with our own liquidity | [Markets](docs/markets.md), `pnpm markets:demo`, `pnpm blend:demo` |
| An API paid per call | The price, paid in PTSI with the `x402` protocol. Tried only with our own client | [How](docs/x402.md), `pnpm x402:demo` |
| Entry without a seed phrase | An account opened with a passkey, whose network fees our sponsor pays | [Entry](docs/entry.md), `pnpm sponsor` |
| Dollars from Ethereum | One transfer of test USDC into Stellar with Circle's CCTP. The app does not use it yet | [The transfer](docs/cctp.md#what-is-proven-and-what-is-not), `pnpm cctp status` |
| A helper with a narrow key | It can add your bonds or pay back for you, and nothing else | [The permission](docs/agent.md), `pnpm keeper --demo` |
| A plan for mainnet | What a small run would cost, read only. Its <!-- figure:mainnet-steps -->27<!-- /figure --> steps were rehearsed on testnet on <!-- figure:mainnet-rehearsed -->27 December 2026<!-- /figure --> | [The plan](docs/mainnet.md), `pnpm mainnet:plan` |

## Why it matters

**A pool lent against a pushed price this year.** On <!-- figure:february-date -->22 February 2026<!-- /figure --> one small trade moved the market price of USTRY from <!-- figure:february-price-before -->$1.06<!-- /figure --> to <!-- figure:february-price-pushed -->$106.74<!-- /figure -->. A lending pool on Stellar believed it and lent <!-- figure:february-lent -->$10,871,337<!-- /figure --> against <!-- figure:february-worth -->$162,034<!-- /figure --> of bonds, by the transactions on chain. Potosí's contracts, given the same bonds, price and requests, lend nothing ([the record and the replay](docs/february.md), `pnpm february --offline`).

![Table of three loans: a lender that believes the market price grants all three, and Potosí refuses all three](docs/img/desktop-february.png)

The three loans of that day under two rules, on the app's [Break It](docs/break-it.md) page. What the replay shows is narrow. The lender it is compared with is a model that grants whatever the pushed price allows, so its total is the record's own. The refusal rests on trusting an official value, which for that day comes from the issuer's page and not from the chain ([what it does not show](docs/february.md#what-it-does-not-show)). Articles report other losses, <!-- figure:february-reported-high -->$10.97 million<!-- /figure --> and <!-- figure:february-reported-low -->$10.2 million<!-- /figure -->, which we could not reproduce.

**Little of what is on the network is used for a loan.** <!-- figure:quote-working-share -->"About 0.1% of Stellar's $3.56B in RWAs is working as collateral."<!-- /figure --> (<!-- figure:quote-working-share-source -->[RedStone Research, "Next Phase for RWAs on Stellar: Putting $3.5 Billion to Work"](https://redstone.finance/research/next-phase-rwa-stellar-2026/), figures as of 16 October 2026, read on 27 December 2026<!-- /figure -->.) That counts every tokenized asset, and only loans. Of USTRY itself, on <!-- figure:market-date -->27 December 2026<!-- /figure --> the lending contracts we checked held <!-- figure:market-lending -->$1,932<!-- /figure --> and swap pools <!-- figure:market-swap-share -->9%<!-- /figure --> (`pnpm market:figure`).

**What a holder who needs dollars does today:**

- **Sells.** Often that is better, also on a weekend. On <!-- figure:selling-day -->Sunday, 27 December 2026<!-- /figure -->, Stellar's exchange quoted <!-- figure:selling-usdc -->108,398<!-- /figure --> USDC for <!-- figure:selling-bonds -->100,000<!-- /figure --> USTRY, <!-- figure:selling-cost -->0.09%<!-- /figure --> under the official value. For <!-- figure:selling-most-bonds -->500,000<!-- /figure --> it quoted only <!-- figure:selling-most-usdc -->272,338<!-- /figure --> ([by size](docs/market.md#selling-instead)): it works [while there is enough liquidity](https://support.etherfuse.com/articles/7757063545-+how-on-chain-purchases-and-redemptions-work). The bond is gone, and so is what it would have earned.
- **Redeems** with the issuer for bank money, [on business days](https://etherfuse.com/products/stablebonds). Approved customers can also do it at once, by [the report quoted above](docs/market.md#the-reasons-the-report-gives). The bond is gone too.
- **Borrows** in a lending pool, if somebody put in dollars to lend, and pays interest. One takes USTRY up to about the same share of its value as Potosí, and almost nobody uses it ([the two compared](docs/market.md#the-lending-market-that-exists)).

Potosí is for somebody who wants the same bond back, does not want to depend on a lender, and accepts [the limits below](#limits-today).

## Limits today

- **Testnet only**, with a test bond and price sources that are [stand-ins of ours](docs/simulated.md#testnet). [No audit](docs/security.md).
- **No interest does not mean that spending is free.** Only test pools that we filled take PTSI today. By design it can be exchanged at the vault for bonds, less <!-- figure:fee-redeem -->0.10%<!-- /figure -->, while the vault has them, and those bonds would then have to be sold. In a market, that exchange brings PTSI back only to about <!-- figure:ptsi-floor -->0.996<!-- /figure --> dollars. It is worth [what somebody pays for it](docs/markets.md#what-this-shows-and-what-it-does-not).
- **With the real bond, nobody could get dollars most of the day.** Under the deployed limit of <!-- figure:reading-age -->2 hours<!-- /figure -->, the feed of its official value was recent enough <!-- figure:accrual-readable -->18.2%<!-- /figure --> of the time, and it is one of only two feeds. A mainnet run needs [a longer limit](docs/mainnet.md#prices). Only one independent source could contradict a wrong official value.
- **Two stolen keys can take bonds**, and the fix needs a new release of the contracts. The price admin's key takes nearly every bond, with no delay, and cannot be replaced; on testnet the same account is also the vault's admin and the bond's issuer ([S-15](docs/security.md#s-15)). The price reporter's key can drain the vault's reserve, and then take from loans near the limit ([S-14](docs/security.md#s-14)). [Every open finding](docs/security.md#open-findings).
- **The issuer can freeze the bonds or take them back.** No code can prevent it ([freeze.md](docs/freeze.md)).
- **Demand is not proven.** Of the <!-- figure:accounts-total -->101<!-- /figure --> accounts that had used the vault on <!-- figure:accounts-date -->27 December 2026<!-- /figure -->, <!-- figure:accounts-not-ours -->0<!-- /figure --> are confirmed as somebody else's: <!-- figure:accounts-ours -->13<!-- /figure --> are ours and <!-- figure:accounts-cannot-tell -->88<!-- /figure --> cannot be told apart from our own test runs ([how they are counted](docs/simulated.md#testnet)). `pnpm judge --live` counts again now.

Also: [what is simulated](#what-is-real-and-what-is-simulated) and [what is not finished](#what-is-not-finished).

## Try it

**https://potosi-lemon.vercel.app** runs on testnet. <!-- figure:site-state -->When last checked, on 27 December 2026, it had the button for a test account, `/proof`, `/accounts` and six attacks in Break It, as this repository has.<!-- /figure --> Press **Try with a test account**: it opens a real testnet account, with no wallet and nothing to install ([the ways in](docs/app.md#the-ways-in)).

- **A loan recorded on <!-- figure:loan-date -->27 December 2026<!-- /figure -->:** <!-- figure:loan-links -->[test bonds received](https://stellar.expert/explorer/testnet/tx/a7a5414f5698a3cb0e1aacc70c693e94a666c4cd7b1e87017a63af2340aa2664), [bonds set aside](https://stellar.expert/explorer/testnet/tx/9bbfd6ea4f00f7f84dd5354e3395e30e1640e952579ddf0992dcb998bc4f9a7a), [dollars out](https://stellar.expert/explorer/testnet/tx/4fddc05a00c142b5b408bddd5b468981214f02054c26a9aaa0de3307f41c3364), [dollars given back](https://stellar.expert/explorer/testnet/tx/29bd15969f9109bf2d87cdbd4b2f220a953f34b82f473b476e487d2fc26c4aa9), [bonds free](https://stellar.expert/explorer/testnet/tx/54be251f87ef81fa2610cc31ea1d362b67f0e0048ea98eea8dd0f2b8d61ed149)<!-- /figure -->. In the same loan, <!-- figure:loan-refused -->[a request over the limit, refused](https://stellar.expert/explorer/testnet/tx/09b1d3d37b1d671a23e94470c0621f7e3ed15f5411eaf565a55d60bab80962ef)<!-- /figure -->. `pnpm judge` decodes these transactions.
- **The last loan on testnet** has a page of text that needs no scripts, `/proof`. [On the published site](https://potosi-lemon.vercel.app/proof), <!-- figure:site-proof -->it answered on 27 December 2026<!-- /figure -->. `pnpm judge --live` looks again.
- **Try to break it.** On [Break It](https://potosi-lemon.vercel.app/break-it) your browser deploys its own copy of the contracts and attacks it, live. This repository's version has <!-- figure:break-it-attacks -->six<!-- /figure --> attacks; <!-- figure:site-attacks -->the published site had the same six on 27 December 2026<!-- /figure -->. They are: borrow over the limit, a lying price source, frozen bonds, a helper key that tries to steal, an aging price, and the one of February, replayed from its public record. `pnpm break-it` runs the first five from the command line against the shared contracts; without our admin key, `--no-admin` runs three of them.

![The page of the last complete loan, marked as recorded: bonds set aside, dollars received, dollars given back and bonds free, each with its transaction](docs/img/desktop-proof.png)

The `/proof` page, here with a loan recorded on testnet: every transaction is a link ([where the loan comes from](docs/app.md#the-page-that-needs-no-browser)).

The test tokens have no value: the dollars can be sent and swapped on testnet, not spent in a shop ([every stand-in](docs/simulated.md)).

## Check it

```bash
pnpm install          # Node 22 or 24, and pnpm
pnpm judge            # the recorded evidence, with no network, wallet or key
pnpm judge --live     # the same, then against testnet
pnpm demo             # makes a loan on testnet, then serves the simulated app (--mode testnet: the real one)
pnpm proof            # every claim in docs/claims.json; needs the stellar CLI
```

`pnpm judge` took <!-- figure:judge-time -->1.7 seconds<!-- /figure --> on <!-- figure:judge-date -->27 December 2026<!-- /figure -->. It prints PASS or FAIL per check, and the one that covers `/proof` fails while the published site lacks that page. `pnpm test:contracts` is slow the first time: with nothing compiled it took <!-- figure:contracts-time -->4 minutes<!-- /figure --> (<!-- figure:contracts-machine -->Apple M4 Pro, 12 cores<!-- /figure -->), downloads apart. What each command checks and what it does not: [JUDGE.md](JUDGE.md).

## Where to look

| | What is there | What checks its evidence |
|---|---|---|
| Working product | The app and [its contracts on testnet](#contracts-on-testnet) | `pnpm judge --live`, `pnpm demo` |
| Innovation | [A limit that falls as the price ages](#an-old-price), and a rule that refuses the pushed price of [February](docs/february.md) | `pnpm february --offline`, `pnpm accrual --offline` |
| Market fit | [Three rings](docs/market.md), two measured on the network and one taken from a public page, with what it earns, the alternatives and [the evidence against us](docs/market.md#the-evidence-against-us) | `pnpm market:assets --check` compares figures; no command shows demand |
| Code quality | Of <!-- figure:mutants-viable -->508<!-- /figure --> small changes made to the price and vault contracts to break them, the tests caught <!-- figure:mutants-caught -->502<!-- /figure -->; of <!-- figure:mutants-pricing-viable -->174<!-- /figure --> made to the app's copy of the price rules, <!-- figure:mutants-pricing-caught -->163<!-- /figure --> ([each of the others](docs/verification.md#mutation-testing)) | `pnpm test`, `pnpm test:contracts` |

These commands check evidence. None of them is a verdict on a row ([what each one does not show](JUDGE.md)).

## Market

- **The bond Potosí is built around:** USTRY, <!-- figure:market-total -->$12.1 million<!-- /figure --> on Stellar, of which swap pools held <!-- figure:market-swap -->$1.1 million<!-- /figure -->. **One account held <!-- figure:market-largest-share -->86%<!-- /figure --> of it**, and we do not know whose it is. Without that account, the pools and other contracts, what is left for others to bring is <!-- figure:market-reachable -->$601,899<!-- /figure -->, and <!-- figure:market-small -->$35,139<!-- /figure --> without the second-largest account too ([what was counted](docs/market.md#ring-1-ustry)).
- **The same network:** <!-- figure:assets-total -->$606.6 million<!-- /figure --> in <!-- figure:assets-count -->11<!-- /figure --> tokenized Treasury funds and notes on <!-- figure:assets-date -->27 December 2026<!-- /figure -->, counting only those whose address we could confirm. Left out: <!-- figure:assets-left-out -->BENJI, gBENJI, sgBENJI, grBENJI and SWEEP<!-- /figure -->. With its own list, <!-- figure:networks-name -->RWA.xyz<!-- /figure --> gives <!-- figure:networks-stellar -->$1.85 billion<!-- /figure --> for Stellar. The vault as written could hold <!-- figure:assets-as-is -->$556.1 million<!-- /figure --> of what we counted, each bond in its own vault. Of that, <!-- figure:assets-largest-share -->98%<!-- /figure --> is one token, <!-- figure:assets-largest -->USDY<!-- /figure -->, with one price feed on Stellar where our rules ask for two, so nobody could get dollars against it today ([asset by asset](docs/market.md#ring-2-the-same-network)).
- **Every network:** <!-- figure:networks-total -->$15.45 billion<!-- /figure --> on <!-- figure:networks-date -->26 December 2026<!-- /figure -->, according to one page, which we did not measure: <!-- figure:networks-source -->[RWA.xyz](https://app.rwa.xyz/treasuries.md)<!-- /figure -->. Potosí does not bring bonds from other networks.
- **Who adopts it.** A holder presses once. A wallet adds [one button](docs/market.md#who-adopts-it) and, because our client is not a published package, copies its folder. An issuer changes nothing in its token.
- **What it earns.** Nothing on a loan that is opened and paid back. The two fees are <!-- figure:fee-sell -->0.20%<!-- /figure --> when bonds are sold to the vault and <!-- figure:fee-redeem -->0.10%<!-- /figure --> when PTSI is exchanged for bonds. If the dollars taken out against <!-- figure:earn-example -->$1,000,000<!-- /figure --> of bonds go once a year through both, that is <!-- figure:earn-once -->$2,400<!-- /figure --> a year; on the <!-- figure:market-reachable -->$601,899<!-- /figure --> above, <!-- figure:earn-reachable -->$1,444<!-- /figure -->. Nobody has said that they would do it, and the fees stay in the vault: today no function pays them to a company ([assumptions and what is missing](docs/market.md#what-it-earns)).
- **Why now.** <!-- figure:quote-next-step -->"The next step is putting these assets to work: a tokenized fund share posted as collateral, financed in repo, or spent in a payment."<!-- /figure --> (<!-- figure:quote-next-step-source -->[Stellar Development Foundation, "2026 on Stellar: The year money moved and institutional adoption scaled"](https://stellar.org/blog/foundation-news/stellar-2026-year-in-review), figures as of 21 December 2026, read on 27 December 2026<!-- /figure -->.) It does not speak of Potosí. The report quoted further up gives reasons why so little is used, and some of them hold for Potosí too: [demand may be weak](docs/market.md#hard-questions).

**Whose code it is.** The first commit is from <!-- figure:first-commit -->23 December 2026<!-- /figure --> (`git log --reverse`). Not ours, used unmodified: <!-- figure:third-party-packages -->`next` 16.5.3 (MIT), `react` 19.3.1 (MIT), `react-dom` 19.3.1 (MIT), `@stellar/stellar-sdk` 17.5.0 (Apache-2.0), `@stellar/varial-sdk` 7.0.0 (Apache-2.0), `smart-account-kit` 0.11.1 (Apache-2.0), `soroban-sdk` 28.0.0 and 29.0.1 (Apache-2.0), `stellar-tokens` 0.8.0 (MIT)<!-- /figure -->; on testnet, the contracts of <!-- figure:third-party-contracts -->Soroswap ([Apache-2.0](https://github.com/soroswap/core/blob/main/LICENSE)), Blend ([MIT](https://github.com/blend-capital/blend-contracts-v2/blob/main/LICENSE)), OpenZeppelin's smart account ([MIT](https://github.com/OpenZeppelin/stellar-contracts/blob/main/LICENSE)), Circle's CCTP ([Apache-2.0](https://github.com/circlefin/stellar-cctp))<!-- /figure -->.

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

## The rules

- **Deposit.** Your bonds go into the vault, and what they earn stays yours.
- **Take out dollars.** PTSI for up to <!-- figure:limit-fresh -->90%<!-- /figure --> of what the bonds are worth, on any day when at least two price sources read in the last <!-- figure:reading-age -->2 hours<!-- /figure --> agree with the bond's official value and that value is at most <!-- figure:pause-age -->96 hours<!-- /figure --> old. The contracts charge no interest or fee for this.
- **Spend, and give back.** Send PTSI at any hour. Pay it back to unlock the bonds ([how the vault works](docs/vault.md)).

**Borrow <!-- figure:redeem-line -->80%<!-- /figure --> or less and no other user can take your bonds** while their official price holds. That says nothing about the issuer, who can freeze or take them, nor about whoever has the price admin's key, who can lower that price ([S-15](docs/security.md#s-15)). If the bonds lose value, the same debt can pass <!-- figure:redeem-line -->80%<!-- /figure -->. Above it, somebody redeeming PTSI may take some of them when the vault's own reserve runs out, and your debt falls by the same value.

### An old price

A bond's official price can go silent, over a weekend for example. As it ages, the limit for new dollars falls from <!-- figure:limit-fresh -->90%<!-- /figure --> to <!-- figure:limit-aged -->80%<!-- /figure -->, and once it is <!-- figure:pause-age -->96 hours<!-- /figure --> old no new dollars are issued. That is the age of the issuer's official price. Separately, new dollars need readings under <!-- figure:reading-age -->2 hours<!-- /figure --> old from at least two market price sources (oracles), close to the official price. An old price alone never makes a loan closable. A loan can be closed only when it is above <!-- figure:close-line -->92%<!-- /figure --> of what its bonds are worth, and still is a day after somebody reports it. [The rules](docs/vault.md), [the numbers and why](docs/parameters.md).

**The real bond has hardly needed this so far.** From <!-- figure:accrual-first -->12 May 2026<!-- /figure --> to <!-- figure:accrual-last -->24 December 2026<!-- /figure --> its official value was never older than <!-- figure:accrual-oldest -->21.0 hours<!-- /figure -->. The limit would have fallen to <!-- figure:accrual-lowest-limit -->88.5%<!-- /figure --> at the lowest and been under <!-- figure:limit-fresh -->90%<!-- /figure --> for <!-- figure:accrual-below-top -->0.21%<!-- /figure --> of the time, and the stages of <!-- figure:aged-age -->72 hours<!-- /figure --> and <!-- figure:pause-age -->96 hours<!-- /figure --> were never reached ([how it was worked out](docs/accrual.md#how-far-the-borrowing-limit-would-have-fallen)).

### The price between two official values

A bond earns a little every day, so between one official value and the next the price contract adds a small daily amount: the accrual price. We replayed that rule over every official value of USTRY from <!-- figure:accrual-first -->12 May 2026<!-- /figure --> to <!-- figure:accrual-last -->24 December 2026<!-- /figure -->. With no update missed, it was at most <!-- figure:accrual-worst -->1.82<!-- /figure --> basis points too high (a basis point is a hundredth of a percent). Leaving updates out, to imitate a silence of any length within those months, it was at most <!-- figure:accrual-worst-silence -->2.26<!-- /figure -->. It was above the next official value in <!-- figure:accrual-above -->82<!-- /figure --> of <!-- figure:accrual-updates -->643<!-- /figure --> updates, mostly because the feed repeated a value or because the value fell, which it did <!-- figure:accrual-falls -->19<!-- /figure --> times. The daily amount was chosen by looking at this same history, so this shows how well it fits the past, not how well it predicts. [Method and limits](docs/accrual.md).

![Official values of USTRY, the accrual price, and the gap between them](docs/evidence/accrual-history.svg)

### Three ways out

| Way out | What you give and get | Limit |
|---|---|---|
| Pay back | Your PTSI for your own locked bonds | It needs no price, and no pause stops it. Above <!-- figure:redeem-line -->80%<!-- /figure -->, somebody can make a repayment of the whole debt fail by paying a tiny part of it first; repaying a part still works ([S-12](docs/security.md#s-12)). Bonds do not leave while their issuer has frozen you or the vault |
| Swap at the vault | PTSI for bonds, without having a loan, at the accrual price less <!-- figure:fee-redeem -->0.10%<!-- /figure --> | The vault's reserve (bonds people sold to it), or [a loan above <!-- figure:redeem-line -->80%<!-- /figure -->](docs/vault.md#redeeming-from-a-position), must have the bonds |
| The market | PTSI for test USDC in a pool on Soroswap, an exchange | A small pool of test tokens, [filled by us](docs/markets.md#what-this-shows-and-what-it-does-not) |

## What is real and what is simulated

| Piece | On testnet |
|---|---|
| Vault, PTSI and price contracts | Real: our code, deployed, with real transactions |
| The bond | A test token of ours. It is not USTRY and nothing backs it |
| The official price | Started as an invented value. Our reporter copies USTRY's real one from mainnet as soon as the feed has a newer value; testnet can hold either, and `node scripts/report-nav.ts --check` says which |
| The three price sources (oracles) | Stand-ins of ours, fed from that same price. They are not independent |
| The swap and lending pools | Real Soroswap and Blend test contracts. The liquidity is ours, and the lending pool's prices are assumed |

In the simulated app, the one in the pictures above, nothing leaves the browser. [Every stand-in](docs/simulated.md).

## What is not finished

- **Closing a loan over the <!-- figure:close-line -->92%<!-- /figure --> line** has contract tests, and has run on testnet only [on separate contracts, with a delay of a minute instead of a day](docs/security.md#shown-on-testnet). The app does not simulate it.
- **A real weekend.** Break It uses the age the price has at that moment. [The weekend case](docs/break-it.md#live-on-testnet) is only in the contract tests.
- **New dollars depend on our price job.** It refreshes the three sources. If it stops for <!-- figure:reading-age -->2 hours<!-- /figure -->, [nobody can get dollars on testnet](docs/running.md#what-keeps-testnet-alive) until it runs again.
- **The helper**, a key you may allow to add your bonds or pay back for you, runs on testnet only [from the command line](docs/simulated.md#the-helper-on-testnet).
- **Passkey accounts**, opened with a fingerprint or face instead of a seed phrase, have [no backup passkey](docs/entry.md#not-done): losing the passkey loses the account. They were tested [only with a simulated reader](docs/entry.md#what-is-proven-and-what-is-not).
- **A wallet of your own** was tested with a stand-in that answers in the extension's place. [No run with the extension itself is recorded](docs/simulated.md#testnet).

## Run it and test it

```bash
pnpm install
pnpm dev                 # the simulated app at http://localhost:3000, no keys
pnpm test                # the app's tests; pnpm test:contracts runs the contracts', slowly the first time
```

If the `stellar` CLI is installed, `pnpm demo` prints a link per transaction of its loan; the app it serves is the simulated one, and `pnpm demo --mode testnet` serves the real one. Every command, setting and fix: [docs/running.md](docs/running.md).
