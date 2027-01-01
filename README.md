# Potosí

[![CI](https://github.com/aleregex/potosi/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/aleregex/potosi/actions/workflows/ci.yml) [![Attack run](https://github.com/aleregex/potosi/actions/workflows/attack-run.yml/badge.svg)](https://github.com/aleregex/potosi/actions/workflows/attack-run.yml) [![Price reporter](https://github.com/aleregex/potosi/actions/workflows/reporter.yml/badge.svg)](https://github.com/aleregex/potosi/actions/workflows/reporter.yml) [![Helper](https://github.com/aleregex/potosi/actions/workflows/helper.yml/badge.svg)](https://github.com/aleregex/potosi/actions/workflows/helper.yml) [![Licence: Apache](https://img.shields.io/badge/licence-Apache--2.0-blue.svg)](LICENSE)

**Save in US Treasuries. Spend in your local money. Without selling.** **Potosí puts tokenized Treasury bonds to work on Stellar:** you lock a bond and take out dollars (PTSI, our own token) against it, with no interest, and the bond keeps earning. **Built for Latin America, and already run on mainnet with real money, in Bolivia first:** one wallet walked the whole path from the app, from [bolivianos paid by QR](https://stellar.expert/explorer/public/tx/bb3109cfbc245abd5edcb2a7cf93485f43c541c206457e7a24c898ff49b2638e) to [a US Treasury bond bought](https://stellar.expert/explorer/public/tx/36c36dcfeb530b527ce121b3ef84ea56a8a1de356aebbeaa1310d2beb48ed530) and [locked](https://stellar.expert/explorer/public/tx/d9370c1c3e880097023369db9a5fcc685db75e4123a5fcddffe369bb5fb98439), [dollars taken out against it](https://stellar.expert/explorer/public/tx/cf2f3a8d43c20ed09a816ffd19fdf0d584cdf969296db03315d44ca02add2a03), and [bolivianos in a bank account](https://stellar.expert/explorer/public/tx/65ed5c48f68a2e5f0082caa55e93b48fdd7f831919cc1bbfc62ca37eb14559d5), on 1 January 2027 (UTC). Then [the loan was paid back](https://stellar.expert/explorer/public/tx/681885a838fbbe29a088a43e8ed0f25090dd95a364954969bd52dc32bc029e55) and [the bond came home](https://stellar.expert/explorer/public/tx/b332a27a768ea74678371cf8cbf59bf93faa373e9211f34f20baae223c4804b4): borrowed 0.64, paid back 0.64, with no interest, and 110 seconds from bond to dollars ([every step](docs/mainnet-run.md#the-path-with-one-wallet), [limits today](#limits-today)).

**Why it matters.** In parts of Latin America money loses value: from January to 24 November 2026 the boliviano lost 41.5% of its official value against the dollar, and in Argentina prices rose 31.9% in the twelve months to November 2026, which pushes people there to save in dollars. Dollars ready to spend, such as USDC, earn nothing by themselves, and cash without selling them can mean a personal loan, at 120% a year on average in Brazil: 1,200 of interest on 1,000 in a year, against none here, while the savings keep earning what the bond earns ([sources](docs/evidence/local-rates.json)). **What is new.** Each piece exists apart: dollars issued against a tokenized Treasury on Stellar, for institutions, and loans against bitcoin in Latin America, for up to half its value and with interest once the month's due date passes ([what already exists](docs/market.md#what-already-exists)). Potosí joins them for a person with one dollar: the collateral is a Treasury bond, so up to 90% of its value comes out, with no interest, and local money goes in and out of the same app. **Where it goes.** Bolivia first, then Argentina and Brazil on the same rail, which is not tried from this app yet ([the roadmap](docs/roadmap.md)); the vault can hold $557.3 million of the tokenized Treasuries on Stellar as they are, $545.2 million of it lendable only under the rules for a bond with one price feed, which no bond of the app uses yet ([the sizes](docs/market.md#ring-2-the-same-network)); and any wallet can offer it with one button, tried on testnet ([the button](docs/market.md#who-adopts-it)).

**https://potosi-lemon.vercel.app** opens an account on testnet, Stellar's test network, in two taps, with no wallet and with test money ([limits today](#limits-today)). [Watch the video](https://youtu.be/rBxbLliECdo).

![The walk through the app: the first screen, Earn with nothing in it, Loan, confirming a loan in a sheet over it, the receipt, Earn some days later, Home with its movements, paying the dollars back, and a request over the limit that is refused](docs/img/walk.gif)

The simulated app on a desktop, one picture per step. Below, the same app on a phone (`pnpm readme:shots` takes them).

| The first screen | Earn, one of the three places | The receipt | Over the limit: refused |
|---|---|---|---|
| ![First screen on a phone: save in US Treasuries, spend in bolivianos, without selling; a drawing of the hill of Potosí, Start, and a link to the run on mainnet](docs/img/phone-enter.png) | ![Earn with dollars out: what the bonds are worth, how many there are, what they earn day by day, what is owed, and the buttons Buy and Sell](docs/img/phone-account.png) | ![Receipt over Loan, with the dollars taken out, what is owed and what is in the wallet](docs/img/phone-receipt.png) | ![Request stamped refused, with what was asked, the limit, and nothing received](docs/img/phone-refused.png) |

## Who it is for

- **Somebody who saves in dollars and pays in local money, or who already holds tokenized Treasury bonds,** and needs cash without selling them ([how it works](docs/vault.md#how-it-works), [the alternatives](docs/market.md#what-a-holder-who-needs-dollars-can-do)).
- **A wallet or app developer who wants to offer that**, with [one button](examples/spend-without-selling.tsx) and the client of [`lib/potosi`](lib/potosi) ([the wallet's side](docs/market.md#who-adopts-it)).

**What Potosí earns.** No interest: 0.20% when somebody sells bonds to the vault for PTSI and 0.10% when somebody exchanges PTSI for bonds, which is nothing on a loan that is opened and paid back ([what it earns](docs/market.md#what-it-earns)).

**Why somebody would use it.** Savings in a Treasury bond earn about 3% a year where USDC by itself earns nothing ([both sources](docs/evidence/local-rates.json)), and taking cash out against them costs no interest. On mainnet, from the app, buying a bond with one dollar, locking it, taking dollars out and swapping them took 110 seconds ([the path](docs/mainnet-run.md#the-path-with-one-wallet)). Otherwise a person who wants dollars today finds a lender and pays interest, or sells the bonds ([the alternatives](docs/market.md#what-a-holder-who-needs-dollars-can-do), [what that leaves open](#limits-today)).

Outside use so far, on testnet: of the 69 accounts that had used the vault on 1 January 2027, 5 are confirmed as somebody else's, and 5 testers are named, each with a whole loan on testnet ([how they are counted](docs/simulated.md#testnet)). One review from outside is recorded: [dexalien](https://github.com/aleregex/potosi/issues/1), 10 findings: 10 fixed, 10 confirmed by them, 0 accepted, 0 open ([each one](docs/review-status.md#r1-dexalien)).

## Try it

Open **https://potosi-lemon.vercel.app** and press **Start**, then **Enter without signing in** on `/login`. Those two taps open a real testnet account, with nothing to install and no sign-up ([the ways in](docs/app.md#the-ways-in)). When last checked, on 1 January 2027, it had the way in without signing in, `/proof`, `/accounts` and six attacks in Break It, as this repository has. On your computer, `pnpm dev` opens the simulated app, with no keys ([how to run](#how-to-run)).

- **The other ways in** on `/login` are **Continue with Google**, **Use my wallet** and **Use my fingerprint or face**. They go through [Pollar](https://docs.pollar.xyz/), a wallet service ([who holds the key, and who pays](docs/entry.md#signing-in-through-pollar)).
- **A loan recorded on 31 December 2026:** [test bonds received](https://stellar.expert/explorer/testnet/tx/72891ac01fb66cf1b5c50c6afcf2f6f6e5618cd4fb884c5c2afea571b74ff955), [bonds locked](https://stellar.expert/explorer/testnet/tx/13edc861070c7ea07e7f91766162504cb620ce111aec1067f057cb68aa1161d6), [dollars out](https://stellar.expert/explorer/testnet/tx/47f646507eaf12cc45082e167168ae7522e6c270f4f9aa908827527c2dad9580), [dollars paid back](https://stellar.expert/explorer/testnet/tx/7bdd19c0f48b988037bfb38d544daf3ebc39d18f0018db6d24159d28293f0337), [bonds free](https://stellar.expert/explorer/testnet/tx/e5c82b8fc17c3b4f3f24c2e908c6b97cc68077ecac0c6345068c25c20ca25134). In the same loan, [a request over the limit, refused](https://stellar.expert/explorer/testnet/tx/7f2d21a23af068a99748d07bbf6dfc8b3a4be7a893b03f1dd15146bdb61f9da5), which our script sent on purpose: the site asks by simulation and sends nothing when refused ([why](docs/simulated.md)).
- **The path on mainnet and the last loan on testnet** have a page of text that needs no scripts, [`/proof`](https://potosi-lemon.vercel.app/proof): it answered on 1 January 2027.
- **Try to break it.** On [Break It](https://potosi-lemon.vercel.app/break-it) your browser deploys its own copy of the contracts and attacks it, live. This repository's version has six [attacks](docs/break-it.md); the published site had the same six on 1 January 2027.

![The page to check it yourself: the path on Stellar mainnet with real money, step by step, each with its transaction; the last loan on testnet follows below](docs/img/desktop-proof.png)

The `/proof` page, here with a loan recorded on testnet ([where the loan comes from](docs/app.md#the-page-that-needs-no-browser)).

## Check it

```bash
pnpm install          # Node 22 or 24, and pnpm
pnpm judge            # the recorded evidence, with no network, wallet or key
pnpm judge --live     # the same, then against testnet
pnpm demo             # a testnet loan (stellar CLI, network), then the simulated app (--mode testnet: the real one)
pnpm proof            # every claim in docs/claims.json; needs the stellar CLI
```

`pnpm judge` prints PASS or FAIL for each of its 18 checks. It took 4.6 seconds on 1 January 2027. `pnpm proof` asks about 130 claims. At the last count 3,185 tests of the app and 627 of the contracts passed (`pnpm test`; `pnpm test:contracts`, which took 4 minutes with nothing compiled on an Apple M4 Pro, 12 cores, downloads apart). Of 711 small faults put in the price and vault contracts on purpose, the tests caught 704 ([each of the others](docs/verification.md#mutation-testing)). What each command checks, and what a PASS means: [JUDGE.md](JUDGE.md). Every six hours a [scheduled run](https://github.com/aleregex/potosi/actions/workflows/attack-run.yml) attacks the testnet vault with real transactions and runs the helper's demo; the attacks that need the admin's signatures are run by hand ([which ones](docs/break-it.md)).

## What is different here

- **The whole path in one app, with no lender and no interest.** Local money in, a Treasury bond, dollars against it and local money out: one wallet walked it on mainnet ([the path](docs/mainnet-run.md#the-path-with-one-wallet)). A sale needs a buyer's dollars and a lending pool needs lenders'; Potosí issues its own, PTSI, against bonds you keep ([the two compared](docs/market.md#the-lending-market-that-exists)). On Stellar, USST also issues dollars against a tokenized Treasury, for institutions ([what already exists](docs/market.md#what-already-exists)).
- **The share you can take out falls as the price gets old**, from 90% of the bonds' value to 80%, and after 96 hours no new dollars are issued ([the rule](docs/vault.md#when-the-price-gets-old)).
- **A pushed price lends nothing.** On 22 February 2026 one small trade moved the market price of USTRY, a tokenized Treasury bond, from $1.06 to $106.74, and a lending pool on Stellar lent $10,871,337 against $162,034 of bonds. Our contracts, given the same bonds, price and requests, refuse all three loans ([the replay](docs/february.md), [its limits](docs/february.md#what-it-does-not-show), `pnpm february --offline`).
- **The rule between two official values was tried on a real bond.** Replayed over 643 values of USTRY, the small amount we add each day left the price at most 1.82 basis points too high, and 2.26 after any silence in those months. That amount was chosen on that same history ([method and limits](docs/accrual.md)).

| | Potosí | Selling the bond | Borrowing in a lending pool | [A loan against bitcoin at an exchange](docs/market.md#what-already-exists) |
|---|---|---|---|---|
| [Whose dollars](docs/market.md#the-lending-market-that-exists) | The vault's own: PTSI, issued against your bonds | A buyer's | Lenders' | Borrowed USDC: Binance does not say whose |
| [Interest](docs/vault.md#how-it-works) | None | None: the bond is sold | Yes | None until the first of the next month; when overdue, 0.1% a day at Binance |
| [When no dollars are waiting](docs/market.md#selling-instead) | The loan is made all the same. PTSI becomes other dollars only where somebody buys it ([limits today](#limits-today)) | No sale, or a lower price the larger it is | No loan | Subject to availability, as Binance puts it |
| [Your bonds](docs/market.md#what-a-holder-who-needs-dollars-can-do) | Stay yours and keep earning | Sold | Stay yours | Bitcoin, not bonds: up to half its value comes out |

![Table of three loans: a lender that believes the market price grants all three, and Potosí refuses all three](docs/img/desktop-february.png)

The three loans of that day under two rules, on [Break It](docs/break-it.md). The lender in the picture is a model that believes the pushed price.

## The path, on mainnet

One wallet, from the app, signed in through Pollar, with the author's own money, on 1 January 2027 (UTC). Each row is a transaction anybody can open ([the record](docs/evidence/mainnet-one-wallet.json)).

| Time (UTC) | Step | Transaction |
|---|---|---|
| 02:52:46 | 29 bolivianos paid by QR became 2.414654 USDC | [`bb3109cf…`](https://stellar.expert/explorer/public/tx/bb3109cfbc245abd5edcb2a7cf93485f43c541c206457e7a24c898ff49b2638e) |
| 03:36:31 | Bought 0.9210381 USTRY for 1 USDC on Stellar's exchange | [`36c36dcf…`](https://stellar.expert/explorer/public/tx/36c36dcfeb530b527ce121b3ef84ea56a8a1de356aebbeaa1310d2beb48ed530) |
| 03:37:41 | Locked 0.9210381 USTRY in the vault (deposit) | [`d9370c1c…`](https://stellar.expert/explorer/public/tx/d9370c1c3e880097023369db9a5fcc685db75e4123a5fcddffe369bb5fb98439) |
| 03:38:01 | Borrowed 0.64 PTSI against it, without selling the bond (mint) | [`cf2f3a8d…`](https://stellar.expert/explorer/public/tx/cf2f3a8d43c20ed09a816ffd19fdf0d584cdf969296db03315d44ca02add2a03) |
| 03:38:21 | Swapped 0.64 PTSI for 0.6247911 USDC in the Soroswap pool | [`4c64faa8…`](https://stellar.expert/explorer/public/tx/4c64faa829e2e4221baf662e4ee225c9c8f82d5e47d3cc26917fc459a4180daa) |
| 04:40:31 | Sent 1 USDC to a bank account: 11.94 bolivianos, order completed. Made after the loan, from the wallet that held the loan's 0.6247911 USDC beside USDC bought with bolivianos | [`65ed5c48…`](https://stellar.expert/explorer/public/tx/65ed5c48f68a2e5f0082caa55e93b48fdd7f831919cc1bbfc62ca37eb14559d5) |
| 15:46:20 | Swapped 0.7 USDC for 0.7110557 PTSI in the Soroswap pool, to pay back | [`3f103218…`](https://stellar.expert/explorer/public/tx/3f103218598aa36c3102bff5351b6834b50380c429d7622188c163903fca7e31) |
| 15:46:40 | Paid back the 0.64 PTSI of the loan, all of it (repay) | [`681885a8…`](https://stellar.expert/explorer/public/tx/681885a838fbbe29a088a43e8ed0f25090dd95a364954969bd52dc32bc029e55) |
| 15:47:10 | Unlocked the 0.9210381 USTRY, back in the wallet and never sold (withdraw) | [`b332a27a…`](https://stellar.expert/explorer/public/tx/b332a27a768ea74678371cf8cbf59bf93faa373e9211f34f20baae223c4804b4) |

From buying the bond to holding the dollars taken out against it: 110 seconds. The first swap gave 2.38% less than one for one. The loan was paid back 12 hours later: the same 0.64 PTSI, with no interest. The bond is back in the wallet, and it was never sold. Out and back through the pool cost about 0.8%. [One order in between](https://stellar.expert/explorer/public/tx/33ddab175d641c5b011ceaf652df4713d5f355bda5361c946006c3a9e4e2c3f1) did not complete, and its 0.6 USDC have not come back; that the bolivianos arrived in the bank is the order's state and the owner's word ([what this does not show](docs/mainnet-run.md#what-this-does-not-show)). Local money goes through [Pollar](https://docs.pollar.xyz/), which the author works with.

## In short

| The question | The short answer | Where to check |
|---|---|---|
| Does it build, run and do what this page says? | On mainnet one wallet went from bolivianos to a Treasury bond, to dollars against it and to bolivianos in a bank, and back: the loan was paid and the bond unlocked, from the app, with the author's own money ([the path](#the-path-on-mainnet)). A whole loan runs on testnet from two taps, and the transactions of the last one are on [`/proof`](https://potosi-lemon.vercel.app/proof). A [scheduled run](https://github.com/aleregex/potosi/actions/workflows/attack-run.yml) attacks the testnet vault with real transactions | [Try it](#try-it), [what works on testnet today](#what-works-on-testnet-today), [the contracts](#contracts-on-testnet) |
| Is it new for Stellar? | Each piece exists apart: USST issues dollars against a tokenized Treasury on Stellar, for institutions, and exchanges in Latin America lend against bitcoin. New here is the path for a person, in one app: a Treasury bond as the collateral, dollars against it with no lender and no interest, and local money at both ends. The vault issues its own dollars against bonds that stay the holder's, so no lender has to come first and there is no interest. What can be taken out falls as the price gets old, and a pushed price lends nothing: the loans of [a real attack on a lending pool](docs/february.md) are refused | [What is different here](#what-is-different-here), [what already exists](docs/market.md#what-already-exists) |
| Who is it for, and would they use it? | People who save in dollars and pay in local money, holders of tokenized Treasury bonds, and wallets that want to offer that with one button. On testnet, of the 69 accounts that had used the vault on 1 January 2027, 5 are confirmed as somebody else's, and 5 testers are named ([who](https://potosi-lemon.vercel.app/accounts)) | [Who it is for](#who-it-is-for), [the evidence against us](docs/market.md#the-evidence-against-us) |
| Would another developer trust the code? | Tests of the app and of the contracts, faults put in the contracts on purpose to see that the tests catch them, a review from outside with its findings open or fixed in public, and a page whose every figure is written from a record | [Check it](#check-it), [security.md](docs/security.md), [JUDGE.md](JUDGE.md) |
| What comes after this first run on mainnet? | Security first, the law and the bond's issuer beside it, then people in one country, then the next country. A first run on mainnet with the author's own money was made ahead of them, and closes none ([the run](docs/mainnet-run.md)). Nothing of it has a date, and each step has a condition | [Where it goes](#where-it-goes) |

## Where it goes

```mermaid
flowchart LR
  T["Testnet: done"] ==> S["Security: outside audit"]
  T ==> L["Law and issuer: who may hold the bond"]
  S ==> M["Mainnet, small: our own money, started"]
  L ==> M
  M ==> P["Closed pilot: first country, first ramp"]
  P ==> O["Open: country by country"]
```

- **The order is by what each step needs, not by a calendar**: a step opens when the ones before it close, and every one says how anybody can check that it closed ([the roadmap](docs/roadmap.md)).
- **Security and the law run side by side, and both come before a pilot**: an outside audit of the vault and the price contracts, and the answer of the bond's issuer and of a lawyer to who may hold the bond through a contract ([what is asked](docs/roadmap.md#law-and-the-issuer)). Neither has started, and the page says so.
- **The first real money is ours, in small amounts.** The contracts and a first loan are on mainnet, with a cap ([the run](docs/mainnet-run.md)). One loan was paid back and its bond unlocked, from the app. Two of three signatures and the brakes are still to do there ([the plan](docs/mainnet.md)).
- **It starts in Latin America**: Mexico, Brazil, Argentina, Colombia and Bolivia are the candidates, and the order among them comes from where a holder is allowed and where local money can go in and out ([why there](docs/roadmap.md#where-it-starts-latin-america)).
- **Local money is the difference for a person**: from a bond to money in a bank account without selling the bond, and back. Bolivianos go in and out on mainnet through Pollar; one wallet has gone from bolivianos to a bond, to a loan, and to bolivianos in a bank, once ([what exists](docs/mainnet-run.md#bolivianos-in-and-out), [the pilot](docs/roadmap.md#closed-pilot-with-the-first-local-ramp)).

## What holds PTSI near a dollar

Anybody can exchange PTSI at the vault for bonds, less 0.10%, with a bond counted at its official value: the highest of thirty days, or the market's when that is higher. So when PTSI is cheap in a market, buying it there and exchanging it pays, and that buying lifts its price back to about 0.996 dollars ([why it stops there](docs/markets.md#why-the-price-returns-to-1)).

Shown on testnet on 31 December 2026, in the pool of today: [a sale left PTSI at 0.946 dollars in the pool](https://stellar.expert/explorer/testnet/tx/2332c7ba1a952dbb8c9526c6439a117b66996e005a782866ca6c57e7e7b257b1), [another account bought it there](https://stellar.expert/explorer/testnet/tx/a714ea23162b133bc2f55cdaa1877e7956b7a49c4e9eaccb0a54d7bc854990b5) and [exchanged it at the vault for bonds](https://stellar.expert/explorer/testnet/tx/a0dd01195ab5074156f683d07e4de995a4471c46953e72ce390110b2b1289131), and the pool was back at 0.996 ([the whole run](docs/evidence/markets-demo.txt), [what it leaves out](docs/markets.md#what-this-shows-and-what-it-does-not)). The dollars in that pool are ours, and the account that bought was the demo's own. The app shows that price, in colour, on [its overview](https://potosi-lemon.vercel.app/vault).

## What is built around the vault

| What | What Potosí has | Where |
|---|---|---|
| Put tokenized assets to work | Deposit bonds, take out dollars without selling them, with no interest. Testnet, and [a first run on mainnet](docs/mainnet-run.md). | [the vault](docs/vault.md) |
| Price guard | A price contract: the official value plus accrual, and readings from more than one source that must agree. Testnet, and mainnet. | [the price](docs/price.md) |
| Paid API, your choice of dollar | An API paid per call in PTSI. Testnet. | `pnpm x402:demo`, [how](docs/x402.md) |
| Deposit from any chain | USDC brought from Ethereum's test network. One transfer is recorded; the app shows it and does not use it yet. | [how](docs/cctp.md) |
| No seed phrase, no fees | An account in two taps, a passkey, fees paid for the user. One loan with a real passkey is recorded. | [entry](docs/entry.md) |

## What works on testnet today

| | What there is | See it |
|---|---|---|
| The whole loan | 15 screens in English and Spanish. A test walks from **Start**, the first of the two taps, to the bonds back with real transactions, and fails above 90 seconds | [The screens](docs/app.md#the-fifteen-screens), [the test](tests/e2e/one-tap.spec.ts) |
| Contracts | 4 of ours: vault, PTSI, price and test bond. Also 3 stand-in price sources and a desk that sells test bonds | [Addresses](docs/running.md#what-is-deployed-on-testnet), [every deployment](CHANGELOG.md) |
| Attacks | 5 recorded, all refused | `pnpm break-it --no-admin` runs three of them; [the others need two signatures](docs/running.md#what-stops-working) |
| A helper that can only help | You name one key, usually a program, to look after your loan. Inside limits you set, it adds your bonds to the loan or pays your debt, and takes nothing out. On Break It, a helper's key that tries to is refused. A scheduled job of ours can be that helper, from the Loan screen; no action it sent on a schedule is recorded yet | [The screen](https://potosi-lemon.vercel.app/agent), [the rule](docs/agent.md), [Break It](https://potosi-lemon.vercel.app/break-it) |
| Pay without selling | The Pay screen sends dollars to somebody straight from the bonds you locked, in one step. You owe those dollars, and the bonds stay yours | [The screen](https://potosi-lemon.vercel.app/pay), [what it does](docs/app.md#what-each-call-must-do) |
| PTSI in other protocols | A swap pool on Soroswap and a lending pool on Blend, with our own liquidity | [Markets](docs/markets.md) |
| Around it | Signing in through Pollar, whose passkey is the one the published site offers. The app's own passkey accounts run only where there is no key of Pollar's. An API paid per call | [Entry](docs/entry.md), [API](docs/x402.md) |

On testnet the contracts and transactions are real. The bond is a test token that nothing backs, the price sources are ours, and the dollars can be sent and swapped, not spent in a shop ([every stand-in](docs/simulated.md)). The rest of what is built, with its numbers: [the full table](docs/verification.md#what-is-built-and-what-checks-it).

### Contracts on testnet

| Contract on testnet | ID |
|---|---|
| Vault: holds the bonds, issues the dollars | [`CCKHGRVGSRCVIDKZ4GKOGLFJCTH32WXMXMUC5HSJVZTQZ7NBYZYLHWC2`](https://stellar.expert/explorer/testnet/contract/CCKHGRVGSRCVIDKZ4GKOGLFJCTH32WXMXMUC5HSJVZTQZ7NBYZYLHWC2) |
| PTSI: the dollars | [`CAVP4LEDUAKR6LBU7QCXATNK5S7HAULUI5JNIGLGZP3IRUUYMBB5HDDF`](https://stellar.expert/explorer/testnet/contract/CAVP4LEDUAKR6LBU7QCXATNK5S7HAULUI5JNIGLGZP3IRUUYMBB5HDDF) |
| Price: official value, accrual, limits | [`CBVAOGRWLH4F3FE6AJAB6ZMBV2NZTY7BLFWQHPLFRZXXLTMSQGGSLPOX`](https://stellar.expert/explorer/testnet/contract/CBVAOGRWLH4F3FE6AJAB6ZMBV2NZTY7BLFWQHPLFRZXXLTMSQGGSLPOX) |
| Bond: our test bond, TBOND | [`CBRAZJWC3OQOLPF32WZXT77VLOSPDPVX5F5GMCAJEPLR3NSFEPNG3BCI`](https://stellar.expert/explorer/testnet/contract/CBRAZJWC3OQOLPF32WZXT77VLOSPDPVX5F5GMCAJEPLR3NSFEPNG3BCI) |
| Desk: a stand-in for the bond's issuer, sells TBOND for test USDC | [`CAOU4HA6Z7ZZJYR6ESW23N44O6Z5RUWVXXQNXKZBKELBH74QCQYFRJ7M`](https://stellar.expert/explorer/testnet/contract/CAOU4HA6Z7ZZJYR6ESW23N44O6Z5RUWVXXQNXKZBKELBH74QCQYFRJ7M) |
| The desk's test USDC, TUSDC: a token of ours, not Circle's | [`CACQG7HLC7YQJH3VIPVIYAU23MZYXTABYHX2SSK6V6U37AXHVD2G3EFD`](https://stellar.expert/explorer/testnet/contract/CACQG7HLC7YQJH3VIPVIYAU23MZYXTABYHX2SSK6V6U37AXHVD2G3EFD) |
| PTSI/USDC pool on Soroswap | [`CANK2YZCD2ETS5JWF4ZGYN66W4B2A4H7S5IBCVYUH3GTQQTAON5KVJDZ`](https://stellar.expert/explorer/testnet/contract/CANK2YZCD2ETS5JWF4ZGYN66W4B2A4H7S5IBCVYUH3GTQQTAON5KVJDZ) |
| PTSI and USDC lending pool on Blend | [`CC2A3BGIRQSF5ZSXG7YYR3C4B7VUKH7VEGP3RGZN7F3NSL3STBH6MZY6`](https://stellar.expert/explorer/testnet/contract/CC2A3BGIRQSF5ZSXG7YYR3C4B7VUKH7VEGP3RGZN7F3NSL3STBH6MZY6) |

The ones before these, and what changed: [every deployment](CHANGELOG.md).

## Limits today

- **No audit.** [dexalien](https://github.com/aleregex/potosi/issues/1) (friend of the author, not part of the project; not paid) looked at it from outside, at [`3adf834`](https://github.com/aleregex/potosi/commit/3adf8349d8b740bd8c13cbe48c3b7a3d5e0bc9dc) and [`448ce39`](https://github.com/aleregex/potosi/commit/448ce39dc38fae9b5c333bd944daccde7687c389). What they read, in their words: `docs/security.md`; of the contracts, `vault/src` (`lib`, `math`, `freeze`, `external`, `agent`, `storage`, `admin`, `types`), `price/src` (`oracle` whole, `pricing` and `lib` in part), `ptsi/src/lib.rs`, `desk/src/lib.rs` and part of `bond/src/lib.rs`; `services/sponsor`; how the app sends, retries and charts (`lib/potosi/soroban/network.ts`, `lib/potosi/pending.ts`, `lib/potosi/growth.ts`, `app/first`). Time, in their words: about an hour and a quarter of work by the AI agent, on 30 December 2026, the use of the site included. 10 findings: 10 fixed, 10 confirmed by them, 0 accepted, 0 open ([each one](docs/review-status.md#r1-dexalien)). From our own review 11 findings are open, 3 medium, 7 low and 1 informational ([in detail](docs/security.md#open-findings)): [S-4](docs/security.md#s-4), [S-11](docs/security.md#s-11), [S-22](docs/security.md#s-22), [S-2](docs/security.md#s-2), [S-7](docs/security.md#s-7), [S-8](docs/security.md#s-8), [S-9](docs/security.md#s-9), [S-13](docs/security.md#s-13), [S-21](docs/security.md#s-21), [S-23](docs/security.md#s-23), [S-10](docs/security.md#s-10); closed before it was deployed, [S-17](docs/security.md#s-17). Testnet has all the open ones but [S-11](docs/security.md#s-11), which needs a Stellar asset as the bond; the bond on mainnet is one. The main way in depends on Pollar's service, and its packages are a release candidate, pinned to one version. Entering without signing in needs neither ([entry](docs/entry.md#signing-in-through-pollar)).
- **One account is still the admin** of the price and the vault, and the bond's issuer. It needs two signatures of three, and three different people hold one key each, on their own devices, by the owner's word: the network shows the three keys and not who holds them. No key signs alone, and two of the three together are the admin ([S-18](docs/security.md#s-18), `pnpm admin:signers --check`). Its changes to the price rules wait five days on chain, inside bounds ([S-15](docs/security.md#s-15)), and the price reporter's key can no longer drain the reserve ([S-14](docs/security.md#s-14), [rehearsed](docs/evidence/release-rehearsal.txt)); [the contracts before](docs/release.md) have both faults. That is testnet: on mainnet one key still signs alone, though [the plan](docs/mainnet.md#keys) asks for two of three.
- **New dollars stop without two price readings under 12 hours old.** On the only two feeds of the real bond's price, that would have left dollars available 99.791% of the time, against 18.139% with the 2 hours of the contracts before ([the table](docs/freshness.md)). On testnet the official value is copied from USTRY's real one, read from RedStone's feed on Stellar mainnet, whenever that feed stores a newer one, and the market sources are test oracles of ours, refreshed around it (`node scripts/report-nav.ts --check` says whether the value testnet holds is a real one). Only one of the two feeds could contradict a wrong official value ([prices](docs/mainnet.md#prices)).
- **The issuer can freeze the bonds or take them back**, and no code can prevent it. The loss falls on a frozen holder first, the reserve next and whoever leaves last after that ([freeze.md](docs/freeze.md)).
- **Use, of loans like this and of ours.** When a public report looked, lenders had put $100K into the lending market that takes USTRY and $223 was borrowed, and on 30 December 2026 the lending contracts we checked held $1,946 of USTRY ([the evidence against us](docs/market.md#the-evidence-against-us), and [what Potosí earns](docs/market.md#what-it-earns), which is nothing on a loan that is opened and paid back). Of the 69 accounts on 1 January 2027, 32 are ours, 32 cannot be told apart from our own test runs, 5 are confirmed as somebody else's, and 5 testers are named ([how](docs/simulated.md#testnet)). Selling the bond itself loses more the larger the sale: on Thursday, 31 December 2026, 1,000 USTRY sold at once would have lost 1.68% on Stellar's exchange and 0.52% in the largest swap pool, and 100,000 would have lost 99.79% and 9.33% ([four days before, the exchange had buyers](docs/market.md#selling-instead)). The pools that take PTSI are ours: test pools, and one on mainnet that the author filled. The vault also swaps PTSI for bonds, less 0.10% and only while it has bonds to give, so turning many PTSI into dollars meets those same losses.

## What is not finished

- **Closing a loan** above 92% of its bonds' value is shown on Break It [as a simulation, with who pays and who gets the bonds](docs/break-it.md#closing-a-loan-over-the-line). It has not run on testnet with the contracts of today, which accept no delay under a day: only [on an earlier version of them, with a delay of a minute](docs/security.md#shown-on-testnet).
- **One loan made with a real passkey is recorded, and none with a wallet extension.** It is the author's own run, not a tester's, on the published site, through Pollar's passkey ([the record](docs/entry.md#signing-in-through-pollar)). The app's own wallet and passkey ways in were tested with stand-ins only. A lost passkey loses the account ([entry](docs/entry.md#not-done)).
- **The client of `lib/potosi` is not on the npm registry yet**: `pnpm client:pack` builds a tarball to install it from ([how](docs/running.md#publishing-the-client-package)).
- **One dollar for several bonds** needs a new release: a vault holds one bond ([the design](docs/several-bonds.md)).
- **Who may hold the bond** through a contract is an open question for its issuer and a lawyer ([mainnet.md](docs/mainnet.md#the-bond)).
- **Mainnet is a first run, not a release.** Only the author has used it. One key signs and the brakes were not tried. Of the two loans, one was paid back and its bond unlocked from the app; the first is still open. Selling the bond has not been signed from the app there ([what it does not show](docs/mainnet-run.md#what-this-does-not-show)). Of [the plan](docs/mainnet.md#which-steps-were-run), whose 29 steps were rehearsed on testnet, only part was run.

More: [the full list](docs/running.md#what-is-not-finished), and [what the contracts do not defend against](docs/security.md#not-defended-and-accepted).

## How to run

Needs Node 22 or 24, and pnpm in the version that `packageManager` in `package.json` names.

```bash
pnpm install
pnpm dev                                   # the simulated app at http://localhost:3000: no keys, no wallet
NEXT_PUBLIC_POTOSI_MODE=testnet pnpm dev   # the same app, with real testnet transactions
pnpm test                                  # the app's tests
```

On testnet, new dollars need price readings under 12 hours old: if they are older, the app refuses until somebody with the price keys refreshes them ([what keeps testnet alive](docs/running.md#what-keeps-testnet-alive)). Settings go in `.env` ([`.env.example`](.env.example)). On testnet, `NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY` (a `pub_testnet_` key) turns on signing in through Pollar; without it `/login` offers a test account, a wallet and a passkey of the app's own ([entry](docs/entry.md#signing-in-through-pollar)). Every command, setting and fix: [docs/running.md](docs/running.md).

## Licence

Ours, under the [Apache License](LICENSE); the first commit is from 23 December 2026 (`git log --reverse`), at [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail), where it started. Not ours, used unmodified: `next` 16.5.3 (MIT), `react` 19.3.1 (MIT), `react-dom` 19.3.1 (MIT), `@stellar/stellar-sdk` 17.5.0 (Apache-2.0), `@stellar/varial-sdk` 7.0.0 (Apache-2.0), `smart-account-kit` 0.11.1 (Apache-2.0), `@pollar/core` 0.12.1-rc.46 (Apache-2.0), `@pollar/react` 0.12.1-rc.46 (Apache-2.0), `@pollar/stellar-wallets-kit-adapter` 0.12.1-rc.46 (Apache-2.0), `@creit.tech/stellar-wallets-kit` 2.8.0 (MIT), `soroban-sdk` 28.0.0 and 29.0.1 (Apache-2.0), `stellar-tokens` 0.8.0 (MIT); the Pollar ones are a release candidate, pinned to one version ([`package.json`](package.json)); on testnet, the contracts of Soroswap ([Apache-2.0](https://github.com/soroswap/core/blob/main/LICENSE)), Blend ([MIT](https://github.com/blend-capital/blend-contracts-v2/blob/main/LICENSE)), OpenZeppelin's smart account ([MIT](https://github.com/OpenZeppelin/stellar-contracts/blob/main/LICENSE)), Circle's CCTP ([Apache-2.0](https://github.com/circlefin/stellar-cctp)). The fonts are IBM Plex, by IBM, under the [SIL Open Font License](app/fonts/OFL.txt), copied from Fontsource into `app/fonts`.

This page is generated: `pnpm readme:figures` writes it from [its template](docs/templates/README.template.md) and the recorded evidence. Change the template, not this file.
