# Potosí

[![CI](https://github.com/aleregex/potosi/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/aleregex/potosi/actions/workflows/ci.yml)

**Potosí puts tokenized Treasury bonds to work on Stellar. You deposit your bonds and take out dollars (PTSI) against them, without selling, without a lender and without interest. You give the dollars back and withdraw your bonds, which never stopped earning.**

**https://potosi-lemon.vercel.app** opens a testnet account in one tap, with no wallet and with test money ([limits today](#limits-today)).

![The walk through the app: the first screen, the account with nothing, depositing bonds and taking out dollars in a sheet over it, the receipt, the account with dollars out, giving them back, and a request over the limit that is refused](docs/img/walk.gif)

The simulated app on a desktop, one picture per step. Below, the same app on a phone. `pnpm readme:shots` takes these pictures again.

| Three ways in | The account and its four actions | The receipt | Over the limit: refused |
|---|---|---|---|
| ![First screen on a phone: an example with what some bonds are worth, what they earn in a year and the dollars that can be taken out at no interest, one button to start with a test account, and three short answers](docs/img/phone-enter.png) | ![Account screen with dollars out: what the bonds are worth and earn, a line of how they grew with its dates, round buttons to buy, take out dollars, give back and sell, a card with what is owed, and two wide buttons, buy more and take out dollars](docs/img/phone-account.png) | ![Receipt over the account, with the dollars taken out, what is owed and what is in the wallet](docs/img/phone-receipt.png) | ![Request stamped refused, with what was asked, the limit, and nothing received](docs/img/phone-refused.png) |

## Try it

Press **Try with a test account** on **https://potosi-lemon.vercel.app**: it opens a real testnet account, with nothing to install ([the ways in](docs/app.md#the-ways-in)). <!-- figure:site-state -->When last checked, on 27 December 2026, it had the button for a test account, `/proof`, `/accounts` and six attacks in Break It, as this repository has.<!-- /figure -->

- **A loan recorded on <!-- figure:loan-date -->27 December 2026<!-- /figure -->:** <!-- figure:loan-links -->[test bonds received](https://stellar.expert/explorer/testnet/tx/a7a5414f5698a3cb0e1aacc70c693e94a666c4cd7b1e87017a63af2340aa2664), [bonds set aside](https://stellar.expert/explorer/testnet/tx/9bbfd6ea4f00f7f84dd5354e3395e30e1640e952579ddf0992dcb998bc4f9a7a), [dollars out](https://stellar.expert/explorer/testnet/tx/4fddc05a00c142b5b408bddd5b468981214f02054c26a9aaa0de3307f41c3364), [dollars given back](https://stellar.expert/explorer/testnet/tx/29bd15969f9109bf2d87cdbd4b2f220a953f34b82f473b476e487d2fc26c4aa9), [bonds free](https://stellar.expert/explorer/testnet/tx/54be251f87ef81fa2610cc31ea1d362b67f0e0048ea98eea8dd0f2b8d61ed149)<!-- /figure -->. In the same loan, <!-- figure:loan-refused -->[a request over the limit, refused](https://stellar.expert/explorer/testnet/tx/09b1d3d37b1d671a23e94470c0621f7e3ed15f5411eaf565a55d60bab80962ef)<!-- /figure -->. `pnpm judge` decodes these transactions. The site asks by simulation and sends nothing when refused, so a visitor's attempt leaves no transaction; the linked one was sent by our script on purpose ([why](docs/simulated.md)).
- **The last loan on testnet** has a page of text that needs no scripts, [`/proof`](https://potosi-lemon.vercel.app/proof): <!-- figure:site-proof -->it answered on 27 December 2026<!-- /figure -->. `pnpm judge --live` looks again.
- **Try to break it.** On [Break It](https://potosi-lemon.vercel.app/break-it) your browser deploys its own copy of the contracts and attacks it, live. This repository's version has <!-- figure:break-it-attacks -->six<!-- /figure --> attacks; <!-- figure:site-attacks -->the published site had the same six on 27 December 2026<!-- /figure -->. They are: borrow over the limit, a lying price source, frozen bonds, a helper key that tries to steal, an aging price, and the one of February, replayed from its public record. `pnpm break-it --no-admin` runs three of them from the command line, with no key of ours.

![The page of the last complete loan, marked as recorded: bonds set aside, dollars received, dollars given back and bonds free, each with its transaction](docs/img/desktop-proof.png)

The `/proof` page, here with a loan recorded on testnet: every transaction is a link ([where the loan comes from](docs/app.md#the-page-that-needs-no-browser)).

## Check it

```bash
pnpm install          # Node 22 or 24, and pnpm
pnpm judge            # the recorded evidence, with no network, wallet or key
pnpm judge --live     # the same, then against testnet
pnpm demo             # makes a loan on testnet, then serves the simulated app (--mode testnet: the real one)
pnpm proof            # every claim in docs/claims.json; needs the stellar CLI
```

`pnpm judge` took <!-- figure:judge-time -->2.4 seconds<!-- /figure --> on <!-- figure:judge-date -->30 December 2026<!-- /figure --> and prints PASS or FAIL per check. `pnpm test:contracts`, with nothing compiled, took <!-- figure:contracts-time -->4 minutes<!-- /figure --> (<!-- figure:contracts-machine -->Apple M4 Pro, 12 cores<!-- /figure -->), downloads apart. What each command checks: [JUDGE.md](JUDGE.md).

## Where to look

| | What is there | What checks its evidence |
|---|---|---|
| Working product | The app and [its contracts on testnet](#contracts-on-testnet) | `pnpm judge --live`, `pnpm demo` |
| Innovation | [A limit that falls as the price ages](#an-old-price), and a rule that refuses the pushed price of [February](docs/february.md) | `pnpm february --offline`, `pnpm accrual --offline` |
| Market fit | [Three rings](docs/market.md), two measured on the network and one taken from a public page, what selling costs by size, the alternatives, what it earns and [the evidence against us](docs/market.md#the-evidence-against-us) | `pnpm market:assets --check` reads the network again |
| Code quality | Of <!-- figure:mutants-viable -->678<!-- /figure --> small changes made to the price and vault contracts to break them, the tests caught <!-- figure:mutants-caught -->671<!-- /figure -->; of <!-- figure:mutants-pricing-viable -->224<!-- /figure --> made to the app's copy of the price rules, <!-- figure:mutants-pricing-caught -->211<!-- /figure --> ([each of the others](docs/verification.md#mutation-testing)) | `pnpm test`, `pnpm test:contracts` |

What each command covers: [JUDGE.md](JUDGE.md).

## Why it matters

**A pool lent against a pushed price this year.** On <!-- figure:february-date -->22 February 2026<!-- /figure --> one small trade moved the market price of USTRY from <!-- figure:february-price-before -->$1.06<!-- /figure --> to <!-- figure:february-price-pushed -->$106.74<!-- /figure -->. A lending pool on Stellar believed it and lent <!-- figure:february-lent -->$10,871,337<!-- /figure --> against <!-- figure:february-worth -->$162,034<!-- /figure --> of bonds, by the transactions on chain. Potosí's contracts, given the same bonds, price and requests, lend nothing ([the record and the replay](docs/february.md), `pnpm february --offline`).

**What is lent against.** <!-- figure:quote-working-share -->"About 0.1% of Stellar's $3.56B in RWAs is working as collateral."<!-- /figure --> (<!-- figure:quote-working-share-source -->[RedStone Research, "Next Phase for RWAs on Stellar: Putting $3.5 Billion to Work"](https://redstone.finance/research/next-phase-rwa-stellar-2026/), figures as of 16 October 2026, read on 27 December 2026<!-- /figure -->.) That counts every tokenized asset, and only loans. Of USTRY itself, on <!-- figure:market-date -->27 December 2026<!-- /figure --> the lending contracts we checked held <!-- figure:market-lending -->$1,932<!-- /figure --> and swap pools <!-- figure:market-swap-share -->9%<!-- /figure --> (`pnpm market:figure`).

![Table of three loans: a lender that believes the market price grants all three, and Potosí refuses all three](docs/img/desktop-february.png)

The three loans of that day under two rules, on the app's [Break It](docs/break-it.md) page.

The lender in the picture is a model that grants whatever the pushed price allows, so its total is the record's own. The refusal compares that price with an official value, which for that day comes from the issuer's page and not from the chain ([what the replay does not show](docs/february.md#what-it-does-not-show)). Articles report other losses, <!-- figure:february-reported-high -->$10.97 million<!-- /figure --> and <!-- figure:february-reported-low -->$10.2 million<!-- /figure -->, which we could not reproduce.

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
| The app | <!-- figure:built-screens -->14<!-- /figure --> screens from the first tap to the refused request, in English and Spanish, and <!-- figure:built-advanced -->16<!-- /figure --> pages behind them | [The screens](docs/app.md#the-fourteen-screens), `pnpm dev` |
| One tap to dollars | A test makes the whole walk with real testnet transactions, checks that each one succeeded and that the bonds came back, and fails above <!-- figure:one-tap-limit -->90 seconds<!-- /figure --> | [The test](tests/e2e/one-tap.spec.ts), `pnpm test:e2e:testnet` |
| Contracts on testnet | <!-- figure:built-contracts -->4<!-- /figure --> of ours: vault, PTSI, price and test bond. Also <!-- figure:built-price-sources -->3<!-- /figure --> stand-in price sources | [Addresses](#contracts-on-testnet) |
| Attacks | <!-- figure:attacks-recorded -->5<!-- /figure --> recorded on testnet, all refused, and the replay of February. Anybody can run them on their own copy of the contracts | [Break It](https://potosi-lemon.vercel.app/break-it), `pnpm break-it` |
| Evidence that checks itself | <!-- figure:judge-checks -->11<!-- /figure --> checks without a network, and <!-- figure:claims -->119<!-- /figure --> claims, most of them against testnet | `pnpm judge`, `pnpm proof` |
| Tests | <!-- figure:tests-app -->2,020<!-- /figure --> of the app and <!-- figure:tests-contracts -->602<!-- /figure --> of the contracts passed at the last count. <!-- figure:property-tests-count -->25<!-- /figure --> tests state a rule and try it on random cases | `pnpm test`, `pnpm test:contracts` |
| Mutation testing | Small faults put in the code on purpose, and caught by the tests: price contract <!-- figure:mutants-price -->298 of 300<!-- /figure -->, vault <!-- figure:mutants-vault -->373 of 378<!-- /figure -->, the app's copy of the price rules <!-- figure:mutants-pricing -->211 of 224<!-- /figure --> | [Each one left](docs/verification.md#mutation-testing), `pnpm mutants` |
| Coverage | Tests run <!-- figure:coverage-lines -->98.6%<!-- /figure --> of the lines of the price and vault contracts, and <!-- figure:coverage-app -->86.2%<!-- /figure --> of the app's data layer | [By file](docs/verification.md#coverage), `pnpm coverage` |
| Reproducible builds | The source gives the <!-- figure:built-compiled -->5<!-- /figure --> compiled contracts that testnet runs, byte for byte, on a Mac with Apple silicon. On Linux the vault may differ | [How](docs/security.md#reproducible-builds), `pnpm wasm:hashes` |
| A price rule tried on a real bond | Replayed over <!-- figure:accrual-updates -->643<!-- /figure --> official values of USTRY, a tokenized Treasury bond | [Method](docs/accrual.md), `pnpm accrual --offline` |
| A market that is measured | One bond and one network read from mainnet, every network from a public page | [Three rings](docs/market.md), `pnpm market:assets --check` |
| PTSI in other protocols | A swap pool on Soroswap and a lending pool on Blend, on testnet, with our own liquidity | [Markets](docs/markets.md), `pnpm markets:demo`, `pnpm blend:demo` |
| An API paid per call | The price, paid in PTSI with the `x402` protocol. Tried only with our own client | [How](docs/x402.md), `pnpm x402:demo` |
| Entry without a seed phrase | An account opened with a passkey, whose network fees our sponsor pays | [Entry](docs/entry.md), `pnpm sponsor` |
| Dollars from Ethereum | One transfer of test USDC into Stellar with Circle's CCTP. The app does not use it yet | [The transfer](docs/cctp.md#what-is-proven-and-what-is-not), `pnpm cctp status` |
| A helper with a narrow key | It can add your bonds or pay back for you, and nothing else | [The permission](docs/agent.md), `pnpm keeper --demo` |
| A plan for mainnet | What a small run would cost, read only. Its <!-- figure:mainnet-steps -->27<!-- /figure --> steps were rehearsed on testnet on <!-- figure:mainnet-rehearsed -->27 December 2026<!-- /figure --> | [The plan](docs/mainnet.md), `pnpm mainnet:plan` |

## Market

**Bonds that the vault can hold as it is: <!-- figure:assets-as-is -->$556.1 million<!-- /figure -->** on Stellar, on <!-- figure:assets-date -->27 December 2026<!-- /figure -->, each in its own vault. That is part of <!-- figure:assets-total -->$606.6 million<!-- /figure --> in <!-- figure:assets-count -->11<!-- /figure --> tokenized Treasury funds and notes whose address we could confirm. <!-- figure:assets-largest-share -->98%<!-- /figure --> of what it can hold is one token, <!-- figure:assets-largest -->USDY<!-- /figure -->, which has one price feed on Stellar; our rules ask for two, so nobody could get dollars against it today ([asset by asset](docs/market.md#ring-2-the-same-network)).

**What selling costs depends on the size.** Stellar's exchange, asked on <!-- figure:selling-day -->Sunday, 27 December 2026<!-- /figure -->, without the pools outside it and with one USDC taken as one dollar (`pnpm market:figure --selling`): <!-- figure:selling-sizes -->

| Sold at once | 1,000 USTRY | 100,000 USTRY | 250,000 USTRY | 500,000 USTRY |
|---|---:|---:|---:|---:|
| Lost against the official value ([the quotes](docs/market.md#selling-instead)) | 0.02% | 0.09% | 0.12% | 49.80% |

<!-- /figure -->

**What a holder who needs dollars can do:**

| | What you get | What becomes of the bond |
|---|---|---|
| Sell it on Stellar's exchange | <!-- figure:selling-usdc -->108,398<!-- /figure --> USDC for <!-- figure:selling-bonds -->100,000<!-- /figure --> USTRY, also on a weekend, and <!-- figure:selling-most-usdc -->272,338<!-- /figure --> for <!-- figure:selling-most-bonds -->500,000<!-- /figure --> ([while there is enough liquidity](https://support.etherfuse.com/articles/7757063545-+how-on-chain-purchases-and-redemptions-work)) | It is gone, and so is what it would have earned |
| Redeem it with the issuer | Bank money, [on business days](https://etherfuse.com/products/stablebonds). Approved customers can also do it at once, by [the report quoted above](docs/market.md#the-reasons-the-report-gives) | The same |
| Borrow in a lending pool | USDC that lenders put in, up to <!-- figure:terms-max -->~90%<!-- /figure --> of what the bonds are worth in the one that takes USTRY, with interest ([the two compared](docs/market.md#the-lending-market-that-exists)) | It comes back when you repay. The loan can be closed when the bonds are worth under <!-- figure:terms-liquidates -->111%<!-- /figure --> of the debt |
| Potosí, on testnet | PTSI, up to <!-- figure:limit-fresh -->90%<!-- /figure --> of what the bonds are worth, with no interest and no lender. The vault exchanges PTSI for bonds, less <!-- figure:fee-redeem -->0.10%<!-- /figure -->; in a market, after the pool's own fee too, that brings its price back to about <!-- figure:ptsi-floor -->0.996<!-- /figure --> dollars ([why](docs/markets.md#why-the-price-returns-to-1)) | It keeps earning and comes back when you repay. The loan can be closed when the debt is above <!-- figure:close-line -->92%<!-- /figure --> of the bonds, a day after somebody reports it |

**The evidence against:** when the report quoted above was written, lenders had put <!-- figure:terms-supplied -->$100K<!-- /figure --> into the lending market that takes USTRY and <!-- figure:terms-borrowed -->$223<!-- /figure --> was borrowed ([all of it](docs/market.md#the-evidence-against-us)).

- **What it earns.** Nothing on a loan that is opened and paid back. The two fees are <!-- figure:fee-sell -->0.20%<!-- /figure --> when bonds are sold to the vault and <!-- figure:fee-redeem -->0.10%<!-- /figure --> when PTSI is exchanged for bonds. If the dollars taken out go once a year through both, that is <!-- figure:earn-once -->$2,400<!-- /figure --> a year per <!-- figure:earn-example -->$1,000,000<!-- /figure --> of bonds. On the <!-- figure:assets-as-is -->$556.1 million<!-- /figure --> that the vault can hold as it is, it is <!-- figure:earn-as-is -->$1,334,692<!-- /figure --> with all of those bonds and <!-- figure:earn-as-is-adopted -->$13,345<!-- /figure --> with <!-- figure:earn-adopted -->1%<!-- /figure --> of them. Assumed, not measured: <!-- figure:earn-percent -->80%<!-- /figure --> of their value is taken out, the bond's price does not change, and <!-- figure:assets-largest -->USDY<!-- /figure --> has the second price feed it lacks. Nobody has said that they would use it. The fees stay in the vault, and no function pays them to a company; there is no estimate of running costs, no first customer and no plan to reach the next ones ([the arithmetic and what is missing](docs/market.md#what-it-earns)).
- **USTRY, the bond whose value testnet copies:** <!-- figure:market-total -->$12.1 million<!-- /figure --> on Stellar, of which swap pools held <!-- figure:market-swap -->$1.1 million<!-- /figure --> on <!-- figure:market-date -->27 December 2026<!-- /figure -->. One account held <!-- figure:market-largest-share -->86%<!-- /figure --> of it, and we do not know whose it is. Without that account, the pools and other contracts, <!-- figure:market-reachable -->$601,899<!-- /figure --> is left, and <!-- figure:market-small -->$35,139<!-- /figure --> without the second-largest account too ([what was counted](docs/market.md#ring-1-ustry)).
- **Other counts.** Left out of ours, because we could not confirm their address: <!-- figure:assets-left-out -->BENJI, gBENJI, sgBENJI, grBENJI and SWEEP<!-- /figure -->. With its own list, <!-- figure:networks-name -->RWA.xyz<!-- /figure --> gives <!-- figure:networks-stellar -->$1.85 billion<!-- /figure --> for Stellar, and <!-- figure:networks-total -->$15.45 billion<!-- /figure --> for every network on <!-- figure:networks-date -->26 December 2026<!-- /figure -->. We did not measure those two: <!-- figure:networks-source -->[RWA.xyz](https://app.rwa.xyz/treasuries.md)<!-- /figure -->. About the holders of USDY, the report quoted above says: <!-- figure:quote-holders-usdy -->"One address holds 76% of USDY, and the median USDY holder has $7."<!-- /figure --> Loans made against these bonds outside Stellar, and contracts or assets newer than our lists, are [not in any count](docs/market.md#what-it-does-not-show). Potosí does not bring bonds from other networks ([three rings](docs/market.md#ring-3-every-network)).
- **Who adopts it.** A holder presses once. A wallet adds [one button](docs/market.md#who-adopts-it) and, because our client is not a published package, copies its folder. An issuer changes nothing in its token.
- **Why now.** <!-- figure:quote-next-step -->"The next step is putting these assets to work: a tokenized fund share posted as collateral, financed in repo, or spent in a payment."<!-- /figure --> (<!-- figure:quote-next-step-source -->[Stellar Development Foundation, "2026 on Stellar: The year money moved and institutional adoption scaled"](https://stellar.org/blog/foundation-news/stellar-2026-year-in-review), figures as of 21 December 2026, read on 27 December 2026<!-- /figure -->.) It speaks of the network in general, not of Potosí ([more](docs/market.md#why-now)). Among [the reasons the other report gives](docs/market.md#the-reasons-the-report-gives) for the low use are the issuer's powers to freeze bonds and take them back, which the bonds here have too.

**Whose code it is.** Ours, under the [Apache License](LICENSE). The first commit is from <!-- figure:first-commit -->23 December 2026<!-- /figure --> (`git log --reverse`). Not ours, used unmodified: <!-- figure:third-party-packages -->`next` 16.5.3 (MIT), `react` 19.3.1 (MIT), `react-dom` 19.3.1 (MIT), `@stellar/stellar-sdk` 17.5.0 (Apache-2.0), `@stellar/varial-sdk` 7.0.0 (Apache-2.0), `smart-account-kit` 0.11.1 (Apache-2.0), `soroban-sdk` 28.0.0 and 29.0.1 (Apache-2.0), `stellar-tokens` 0.8.0 (MIT)<!-- /figure -->; on testnet, the contracts of <!-- figure:third-party-contracts -->Soroswap ([Apache-2.0](https://github.com/soroswap/core/blob/main/LICENSE)), Blend ([MIT](https://github.com/blend-capital/blend-contracts-v2/blob/main/LICENSE)), OpenZeppelin's smart account ([MIT](https://github.com/OpenZeppelin/stellar-contracts/blob/main/LICENSE)), Circle's CCTP ([Apache-2.0](https://github.com/circlefin/stellar-cctp))<!-- /figure -->.

## Limits today

- **Testnet, and no audit.** Potosí runs on testnet, with a test bond and price sources that are [stand-ins of ours](docs/simulated.md#testnet), and nobody outside the project has audited it. We reviewed the contracts ourselves and keep what we found in public: <!-- figure:findings-open -->20<!-- /figure --> findings are open on testnet, <!-- figure:findings-levels -->3 high, 6 medium, 10 low and 1 informational<!-- /figure -->; the source closes <!-- figure:findings-next -->8<!-- /figure --> of them ([listed below](#open-findings), [in detail](docs/security.md#open-findings)).
- **Two stolen keys can take bonds.** On the contracts deployed today the price admin's key takes nearly every bond at once ([S-15](docs/security.md#s-15)), and the price reporter's key drains the vault's reserve and then takes from loans near the limit ([S-14](docs/security.md#s-14)); no admin can be replaced, and one account is price admin, vault admin and the bond's issuer. Both are closed in the source and [rehearsed on testnet with contracts of their own](docs/evidence/release-rehearsal.txt); the live ones keep them until [the steps of the release](docs/release.md) are carried out, and the [mainnet plan](docs/mainnet.md#keys) asks for two signatures of three.
- **New dollars stop without two price readings under <!-- figure:reading-age -->2 hours<!-- /figure --> old.** Replayed on the only two feeds that publish the real bond's price, that limit would have left dollars available <!-- figure:freshness-now -->18.139%<!-- /figure --> of the time, and the <!-- figure:freshness-next-age -->12 hours<!-- /figure --> of the next release <!-- figure:freshness-next -->99.791%<!-- /figure --> ([the table](docs/freshness.md)). The live contracts keep the shorter one until [the release](docs/release.md) is carried out, and on testnet the readings are our own: the site writes them again when a visitor finds them over an hour old. Only the other feed could contradict a wrong official value ([prices](docs/mainnet.md#prices)).
- **The issuer can freeze the bonds or take them back**, and no code can prevent it. The vault then stops bonds from leaving until the loss is booked, and charges a frozen holder first, the reserve next and whoever leaves last after that ([freeze.md](docs/freeze.md)).
- **Use so far.** Of the <!-- figure:accounts-total -->189<!-- /figure --> accounts that had used the vault on <!-- figure:accounts-date -->27 December 2026<!-- /figure -->, <!-- figure:accounts-not-ours -->0<!-- /figure --> are confirmed as somebody else's (<!-- figure:accounts-ours -->63<!-- /figure --> are ours and <!-- figure:accounts-cannot-tell -->126<!-- /figure --> cannot be told apart from our own test runs), and only test pools that we filled take PTSI. `pnpm judge --live` counts the accounts again ([how](docs/simulated.md#testnet)), and the vault itself exchanges PTSI for bonds, which would then have to be sold, less <!-- figure:fee-redeem -->0.10%<!-- /figure --> and while it has them ([the way back](docs/vault.md#redeeming-from-a-position)).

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

**Borrow <!-- figure:redeem-line -->80%<!-- /figure --> or less and no other user can take your bonds** while their official price holds. That says nothing about the issuer, who can freeze or take them and so cause [a loss that others share](#what-the-rules-leave-open), nor about whoever has the price admin's key, who can lower that price ([S-15](docs/security.md#s-15)). If the bonds lose value, the same debt can pass <!-- figure:redeem-line -->80%<!-- /figure -->. Above it, somebody redeeming PTSI may take some of them when the vault's own reserve runs out, and your debt falls by the same value.

### An old price

A bond's official price can go silent, over a weekend for example. As it ages, the limit for new dollars falls from <!-- figure:limit-fresh -->90%<!-- /figure --> to <!-- figure:limit-aged -->80%<!-- /figure -->, and once it is <!-- figure:pause-age -->96 hours<!-- /figure --> old no new dollars are issued. That is the age of the issuer's official price. Separately, new dollars need readings under <!-- figure:reading-age -->2 hours<!-- /figure --> old from at least two market price sources (oracles), close to the official price. An old price alone never makes a loan closable. A loan can be closed only when it is above <!-- figure:close-line -->92%<!-- /figure --> of what its bonds are worth, and still is a day after somebody reports it; a report from an earlier time over the line can count ([S-2](docs/security.md#s-2)). [The rules](docs/vault.md), [the numbers and why](docs/parameters.md).

**The falling limit, on the real bond.** This is about the age of the official value, and not about the age of the readings, which [stops new dollars far more often](#limits-today). From <!-- figure:accrual-first -->12 May 2026<!-- /figure --> to <!-- figure:accrual-last -->24 December 2026<!-- /figure --> its official value was never older than <!-- figure:accrual-oldest -->21.0 hours<!-- /figure -->. The limit would have fallen to <!-- figure:accrual-lowest-limit -->88.5%<!-- /figure --> at the lowest and been under <!-- figure:limit-fresh -->90%<!-- /figure --> for <!-- figure:accrual-below-top -->0.21%<!-- /figure --> of the time, and the stages of <!-- figure:aged-age -->72 hours<!-- /figure --> and <!-- figure:pause-age -->96 hours<!-- /figure --> were never reached ([how it was worked out](docs/accrual.md#how-far-the-borrowing-limit-would-have-fallen)).

### The price between two official values

A bond earns a little every day, so between one official value and the next the price contract adds a small daily amount: the accrual price. We replayed that rule over every official value of USTRY from <!-- figure:accrual-first -->12 May 2026<!-- /figure --> to <!-- figure:accrual-last -->24 December 2026<!-- /figure -->. With no update missed, it was at most <!-- figure:accrual-worst -->1.82<!-- /figure --> basis points too high (a basis point is a hundredth of a percent). Leaving updates out, to imitate a silence of any length within those months, it was at most <!-- figure:accrual-worst-silence -->2.26<!-- /figure -->. It was above the next official value in <!-- figure:accrual-above -->82<!-- /figure --> of <!-- figure:accrual-updates -->643<!-- /figure --> updates, mostly because the feed repeated a value or because the value fell, which it did <!-- figure:accrual-falls -->19<!-- /figure --> times. The daily amount was chosen by looking at this same history, so this shows how well it fits the past, not how well it predicts. [Method and limits](docs/accrual.md).

![Official values of USTRY, the accrual price, and the gap between them](docs/evidence/accrual-history.svg)

### Three ways out

| Way out | What you give and get | Limit |
|---|---|---|
| Pay back | Your PTSI for your own locked bonds | It needs no price, and no pause stops it. On the contracts deployed today, above <!-- figure:redeem-line -->80%<!-- /figure -->, somebody can make a repayment of the whole debt fail by paying a tiny part of it first; repaying a part still works ([S-12](docs/security.md#s-12)). Bonds do not leave while their issuer has frozen you or the vault |
| Swap at the vault | PTSI for bonds, without having a loan, at the accrual price less <!-- figure:fee-redeem -->0.10%<!-- /figure --> | The vault's reserve (bonds people sold to it), or [a loan above <!-- figure:redeem-line -->80%<!-- /figure -->](docs/vault.md#redeeming-from-a-position), must have the bonds |
| The market | PTSI for test USDC in a pool on Soroswap, an exchange | A small pool of test tokens, [filled by us](docs/markets.md#what-this-shows-and-what-it-does-not) |

### What the rules leave open

- **A loss can fall on somebody else.** If the issuer takes back more bonds than the frozen holder and the reserve can cover, whoever leaves last pays. Any holder who is frozen at that moment can be made to pay for bonds taken because of another, and a vault admin who books the loss too early charges everybody else ([freeze.md](docs/freeze.md#what-risk-remains)).
- **A lost admin key.** If the vault admin's key is lost while the issuer has taken bonds and nobody has booked the loss, exits can stay closed for good ([accepted](docs/security.md#not-defended-and-accepted)).
- **A fast fall.** When a bond loses so much past the <!-- figure:close-line -->92%<!-- /figure --> line that it is worth less than the debt, closing the loan no longer covers it, and while there is no price nobody can close ([accepted](docs/security.md#not-defended-and-accepted)).
- **A wrong official value that every source repeats is believed.** Selling bonds to the vault has no margin beyond the <!-- figure:fee-sell -->0.20%<!-- /figure --> fee, so a later fall in the value is a loss of the reserve ([prices](docs/security.md#not-defended-and-accepted)).
- **No way back.** PTSI sent to a wrong address is lost. Selling and exchanging at the vault take no minimum, so you get what the price is when the transaction runs. Bonds left in our earlier contracts stay there ([accepted](docs/security.md#not-defended-and-accepted)).
- **The smaller keys.** A stolen helper key can lock your free bonds and spend your PTSI on your own debt, within its limits. The keys of the site's server can stop new dollars and move the official value a little each day. A changed site can ask you to sign something else. The sponsor can refuse to pay a fee, and any script can use up its daily quota ([who can do what](docs/security.md#who-can-do-what), [the site's keys](docs/security.md#keys-on-the-hosted-site)).
- **Two smaller notes.** Creating the contracts emits no event, so their first settings have to be read from them, and using the vault does not extend the storage of the price contract ([noted](docs/security.md#noted)).

## What is real and what is simulated

| Piece | On testnet |
|---|---|
| Vault, PTSI and price contracts | Real: our code, deployed, with real transactions |
| The bond | A test token of ours. It is not USTRY and nothing backs it |
| The official price | Started as an invented value. Our reporter copies USTRY's real one from mainnet as soon as the feed has a newer value; testnet can hold either, and `node scripts/report-nav.ts --check` says which |
| The three price sources (oracles) | Stand-ins of ours, fed from that same price. They are not independent |
| The swap and lending pools | Real Soroswap and Blend test contracts. The liquidity is ours, and the lending pool's prices are assumed |

In the simulated app, the one in the pictures above, nothing leaves the browser. The test tokens have no value: the dollars can be sent and swapped on testnet, not spent in a shop. [Every stand-in](docs/simulated.md).

## What is not finished

- **Closing a loan over the <!-- figure:close-line -->92%<!-- /figure --> line** has contract tests, and has run on testnet only [on separate contracts, with a delay of a minute instead of a day](docs/security.md#shown-on-testnet). The app does not simulate it.
- **A real weekend.** Break It uses the age the price has at that moment. [The weekend case](docs/break-it.md#live-on-testnet) is only in the contract tests.
- **New dollars depend on prices we write ourselves.** The three sources on testnet are stand-ins, refreshed by the published site when a visitor finds them over an hour old, with a key that can do nothing else. It has done so with every local process stopped, and the whole path then passed against it ([the record](docs/evidence/live-site-run.json), [what keeps testnet alive](docs/running.md#what-keeps-testnet-alive)). With no visitor for <!-- figure:reading-age -->2 hours<!-- /figure -->, the next one waits for the refresh.
- **The helper**, a key you may allow to add your bonds or pay back for you, runs on testnet only [from the command line](docs/simulated.md#the-helper-on-testnet).
- **Passkey accounts**, opened with a fingerprint or face instead of a seed phrase, have [no backup passkey](docs/entry.md#not-done): losing the passkey loses the account. Our sponsor, which pays their fees, is not audited either. They were tested [only with a simulated reader](docs/entry.md#what-is-proven-and-what-is-not).
- **A wallet of your own** was tested with a stand-in that answers in the extension's place. [No run with the extension itself is recorded](docs/simulated.md#testnet).
- **One dollar for several bonds.** A vault holds one bond, and PTSI accepts one vault for ever, so each bond would have its own dollar. [The design](docs/several-bonds.md) needs a new release.
- **Who may hold the bond.** USTRY's terms exclude US persons, and whether a contract may hold it for several people is an open question for the issuer and a lawyer ([mainnet.md](docs/mainnet.md#the-bond)). We have not read the terms of the other bonds: "can hold" is about their code ([the second ring](docs/market.md#ring-2-the-same-network)).
- **The random tests of the vault** have no helper, pause or fall in the official value ([what they do not reach](docs/security.md#fuzzing)). The long version runs by hand; when that page was written, the nightly run on GitHub had not happened yet.

### Open findings

From our own review of the contracts, from the most severe. Each link says who could do it, what it costs them and the way out: [docs/security.md](docs/security.md#open-findings). <!-- figure:findings-table -->

| | Severity | What can happen | State |
|---|---|---|---|
| [S-15](docs/security.md#s-15) | High; needs the price admin's key | Changing the price rules takes nearly every bond, a safe loan's collateral included, with no delay | Closed in the source, open on testnet |
| [S-16](docs/security.md#s-16) | High; needs the reporter's key | The app's own refresh makes the sources repeat a false official value | Closed in the source, open on testnet |
| [S-17](docs/security.md#s-17) | High; never deployed | The first version of this release left holders of PTSI no way out during the delay | Closed before it was deployed |
| [S-14](docs/security.md#s-14) | Medium to high; needs the reporter's key | Moving the value down and back up, inside the limit, drains the reserve | Closed in the source, open on testnet |
| [S-2](docs/security.md#s-2) | Medium | An old clock closes a position without a new 24 hours | Open |
| [S-4](docs/security.md#s-4) | Medium; needs control of one source | One bad oracle can stop minting and closing | Open |
| [S-11](docs/security.md#s-11) | Medium; only with a Stellar asset as the bond | A frozen account can lift its own freeze | Open |
| [S-18](docs/security.md#s-18) | Medium; needs an admin's key | Whoever copied an admin's key can undo its replacement | Open |
| [S-20](docs/security.md#s-20) | Medium; not with three sources | A minority of the sources can become the market | Closed in the source, open on testnet |
| [S-22](docs/security.md#s-22) | Medium; needs the reporter's key and most of the sources | Selling at a value raised for a moment gains, slowly | Open |
| [S-5](docs/security.md#s-5) | Low | If the reporter goes silent, redemptions pay too many bonds | Closed in the source, open on testnet |
| [S-6](docs/security.md#s-6) | Low | Bonds bought below the accrual price can be sold to the vault | Closed in the source, open on testnet |
| [S-7](docs/security.md#s-7) | Low | Exit-only refuses a top-up while the close clock runs | Open |
| [S-8](docs/security.md#s-8) | Low | A frozen position cannot be closed | Open |
| [S-9](docs/security.md#s-9) | Low | One party can fill the total cap | Open |
| [S-12](docs/security.md#s-12) | Low | A dust redemption just before a full repayment makes it fail | Closed in the source, open on testnet |
| [S-13](docs/security.md#s-13) | Low | A dust sale keeps the last unit of debt from being settled | Open |
| [S-19](docs/security.md#s-19) | Low; needs the reporter's key | `settle` follows a value that nothing checks | Closed in the source, open on testnet |
| [S-21](docs/security.md#s-21) | Low; needs the reporter's key | Two short dips close a loan near the line | Open |
| [S-23](docs/security.md#s-23) | Low; only with three or more sources | A slow source that writes last hides a fall until the live one writes | Open |
| [S-10](docs/security.md#s-10) | Informational | Configuration that is accepted and should not be | Open |

<!-- /figure -->

## Run it and test it

```bash
pnpm install
pnpm dev                 # the simulated app at http://localhost:3000, no keys
pnpm test                # the app's tests; pnpm test:contracts runs the contracts', slowly the first time
```

If the `stellar` CLI is installed, `pnpm demo` prints a link per transaction of its loan; the app it serves is the simulated one, and `pnpm demo --mode testnet` serves the real one. Every command, setting and fix: [docs/running.md](docs/running.md).
