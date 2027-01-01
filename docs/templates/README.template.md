# Potosí

[![CI](https://github.com/aleregex/potosi/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/aleregex/potosi/actions/workflows/ci.yml) [![Attack run](https://github.com/aleregex/potosi/actions/workflows/attack-run.yml/badge.svg)](https://github.com/aleregex/potosi/actions/workflows/attack-run.yml) [![Price reporter](https://github.com/aleregex/potosi/actions/workflows/reporter.yml/badge.svg)](https://github.com/aleregex/potosi/actions/workflows/reporter.yml) [![Helper](https://github.com/aleregex/potosi/actions/workflows/helper.yml/badge.svg)](https://github.com/aleregex/potosi/actions/workflows/helper.yml) [![Licence: Apache](https://img.shields.io/badge/licence-Apache--2.0-blue.svg)](LICENSE)

**Save in US Treasuries. Spend in your local money. Without selling.** **Potosí puts tokenized Treasury bonds to work on Stellar:** you lock a bond and take out dollars (PTSI, our own token) against it, with no interest, and the bond keeps earning. **Built for Latin America, and already run on mainnet with real money, in Bolivia first:** one wallet walked the whole path from the app, from [bolivianos paid by QR]({{path-link-in}}) to [a US Treasury bond bought]({{path-link-buy}}) and [locked]({{path-link-lock}}), [dollars taken out against it]({{path-link-mint}}), and [bolivianos in a bank account]({{path-link-out}}), on {{path-date}}. Then [the loan was paid back]({{path-link-repay}}) and [the bond came home]({{path-link-unlock}}): borrowed {{path-borrowed}}, paid back {{path-borrowed}}, with no interest, and {{path-seconds}} seconds from bond to dollars ([every step](docs/mainnet-run.md#the-path-with-one-wallet), [limits today](#limits-today)).

**Why it matters.** In parts of Latin America money loses value: from January to {{bolivia-fx-date}} the boliviano lost {{bolivia-fx}} of its official value against the dollar, and in Argentina prices rose {{argentina-inflation}} in the twelve months to {{argentina-inflation-month}}, which pushes people there to save in dollars. Dollars ready to spend, such as USDC, earn nothing by themselves, and cash without selling them can mean a personal loan, at {{brazil-rate}} a year on average in Brazil: {{brazil-interest}} of interest on {{brazil-loan}} in a year, against none here, while the savings keep earning what the bond earns ([sources](docs/evidence/local-rates.json)). **What is new.** Each piece exists apart: dollars issued against a tokenized Treasury on Stellar, for institutions, and loans against bitcoin in Latin America, for up to half its value and with interest once the month's due date passes ([what already exists](docs/market.md#what-already-exists)). Potosí joins them for a person with one dollar: the collateral is a Treasury bond, so up to {{limit-fresh}} of its value comes out, with no interest, and local money goes in and out of the same app. **Where it goes.** Bolivia first, then Argentina and Brazil on the same rail, which is not tried from this app yet ([the roadmap](docs/roadmap.md)); the vault can hold {{assets-as-is}} of the tokenized Treasuries on Stellar as they are, {{assets-one-feed}} of it lendable only under the rules for a bond with one price feed, which no bond of the app uses yet ([the sizes](docs/market.md#ring-2-the-same-network)); and any wallet can offer it with one button, tried on testnet ([the button](docs/market.md#who-adopts-it)).

**https://potosi-lemon.vercel.app** opens an account on testnet, Stellar's test network, in two taps, with no wallet and with test money ([limits today](#limits-today)).{{video}}

![The walk through the app: the first screen, Earn with nothing in it, Loan, confirming a loan in a sheet over it, the receipt, Earn some days later, Home with its movements, paying the dollars back, and a request over the limit that is refused](docs/img/walk.gif)

The simulated app on a desktop, one picture per step. Below, the same app on a phone (`pnpm readme:shots` takes them).

| The first screen | Earn, one of the three places | The receipt | Over the limit: refused |
|---|---|---|---|
| ![First screen on a phone: save in US Treasuries, spend in bolivianos, without selling; a drawing of the hill of Potosí, Start, and a link to the run on mainnet](docs/img/phone-enter.png) | ![Earn with dollars out: what the bonds are worth, how many there are, what they earn day by day, what is owed, and the buttons Buy and Sell](docs/img/phone-account.png) | ![Receipt over Loan, with the dollars taken out, what is owed and what is in the wallet](docs/img/phone-receipt.png) | ![Request stamped refused, with what was asked, the limit, and nothing received](docs/img/phone-refused.png) |

## Who it is for

- **Somebody who saves in dollars and pays in local money, or who already holds tokenized Treasury bonds,** and needs cash without selling them ([how it works](docs/vault.md#how-it-works), [the alternatives](docs/market.md#what-a-holder-who-needs-dollars-can-do)).
- **A wallet or app developer who wants to offer that**, with [one button](examples/spend-without-selling.tsx) and the client of [`lib/potosi`](lib/potosi) ([the wallet's side](docs/market.md#who-adopts-it)).

**What Potosí earns.** No interest: {{fee-sell}} when somebody sells bonds to the vault for PTSI and {{fee-redeem}} when somebody exchanges PTSI for bonds, which is nothing on a loan that is opened and paid back ([what it earns](docs/market.md#what-it-earns)).

**Why somebody would use it.** Savings in a Treasury bond earn about {{ustry-yield}} a year where USDC by itself earns nothing ([both sources](docs/evidence/local-rates.json)), and taking cash out against them costs no interest. On mainnet, from the app, buying a bond with one dollar, locking it, taking dollars out and swapping them took {{path-seconds}} seconds ([the path](docs/mainnet-run.md#the-path-with-one-wallet)). Otherwise a person who wants dollars today finds a lender and pays interest, or sells the bonds ([the alternatives](docs/market.md#what-a-holder-who-needs-dollars-can-do), [what that leaves open](#limits-today)).

Outside use so far, on testnet: of the {{accounts-total}} accounts that had used the vault on {{accounts-date}}, {{accounts-not-ours}} are confirmed as somebody else's, and {{testers-named}}, each with a whole loan on testnet ([how they are counted](docs/simulated.md#testnet)). {{reviews-outside-use}}

## Try it

Open **https://potosi-lemon.vercel.app** and press **Start**, then **Enter without signing in** on `/login`. Those two taps open a real testnet account, with nothing to install and no sign-up ([the ways in](docs/app.md#the-ways-in)). {{site-state}} On your computer, `pnpm dev` opens the simulated app, with no keys ([how to run](#how-to-run)).

- **The other ways in** on `/login` are **Continue with Google**, **Use my wallet** and **Use my fingerprint or face**. They go through [Pollar](https://docs.pollar.xyz/), a wallet service ([who holds the key, and who pays](docs/entry.md#signing-in-through-pollar)).
- **A loan recorded on {{loan-date}}:** {{loan-links}}. In the same loan, {{loan-refused}}, which our script sent on purpose: the site asks by simulation and sends nothing when refused ([why](docs/simulated.md)).
- **The path on mainnet and the last loan on testnet** have a page of text that needs no scripts, [`/proof`](https://potosi-lemon.vercel.app/proof): {{site-proof}}.
- **Try to break it.** On [Break It](https://potosi-lemon.vercel.app/break-it) your browser deploys its own copy of the contracts and attacks it, live. This repository's version has {{break-it-attacks}} [attacks](docs/break-it.md); {{site-attacks}}.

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

`pnpm judge` prints PASS or FAIL for each of its {{judge-checks}} checks. It took {{judge-time}} on {{judge-date}}. `pnpm proof` asks about {{claims}} claims. At the last count {{tests-app}} tests of the app and {{tests-contracts}} of the contracts passed (`pnpm test`; `pnpm test:contracts`, which took {{contracts-time}} with nothing compiled on an {{contracts-machine}}, downloads apart). Of {{mutants-viable}} small faults put in the price and vault contracts on purpose, the tests caught {{mutants-caught}} ([each of the others](docs/verification.md#mutation-testing)). What each command checks, and what a PASS means: [JUDGE.md](JUDGE.md). Every six hours a [scheduled run](https://github.com/aleregex/potosi/actions/workflows/attack-run.yml) attacks the testnet vault with real transactions and runs the helper's demo; the attacks that need the admin's signatures are run by hand ([which ones](docs/break-it.md)).

## What is different here

- **The whole path in one app, with no lender and no interest.** Local money in, a Treasury bond, dollars against it and local money out: one wallet walked it on mainnet ([the path](docs/mainnet-run.md#the-path-with-one-wallet)). A sale needs a buyer's dollars and a lending pool needs lenders'; Potosí issues its own, PTSI, against bonds you keep ([the two compared](docs/market.md#the-lending-market-that-exists)). On Stellar, USST also issues dollars against a tokenized Treasury, for institutions ([what already exists](docs/market.md#what-already-exists)).
- **The share you can take out falls as the price gets old**, from {{limit-fresh}} of the bonds' value to {{limit-aged}}, and after {{pause-age}} no new dollars are issued ([the rule](docs/vault.md#when-the-price-gets-old)).
- **A pushed price lends nothing.** On {{february-date}} one small trade moved the market price of USTRY, a tokenized Treasury bond, from {{february-price-before}} to {{february-price-pushed}}, and a lending pool on Stellar lent {{february-lent}} against {{february-worth}} of bonds. Our contracts, given the same bonds, price and requests, refuse all three loans ([the replay](docs/february.md), [its limits](docs/february.md#what-it-does-not-show), `pnpm february --offline`).
- **The rule between two official values was tried on a real bond.** Replayed over {{accrual-updates}} values of USTRY, the small amount we add each day left the price at most {{accrual-worst}} basis points too high, and {{accrual-worst-silence}} after any silence in those months. That amount was chosen on that same history ([method and limits](docs/accrual.md)).

| | Potosí | Selling the bond | Borrowing in a lending pool | [A loan against bitcoin at an exchange](docs/market.md#what-already-exists) |
|---|---|---|---|---|
| [Whose dollars](docs/market.md#the-lending-market-that-exists) | The vault's own: PTSI, issued against your bonds | A buyer's | Lenders' | Borrowed USDC: Binance does not say whose |
| [Interest](docs/vault.md#how-it-works) | None | None: the bond is sold | Yes | None until the first of the next month; when overdue, {{pay-later-interest}} a day at Binance |
| [When no dollars are waiting](docs/market.md#selling-instead) | The loan is made all the same. PTSI becomes other dollars only where somebody buys it ([limits today](#limits-today)) | No sale, or a lower price the larger it is | No loan | Subject to availability, as Binance puts it |
| [Your bonds](docs/market.md#what-a-holder-who-needs-dollars-can-do) | Stay yours and keep earning | Sold | Stay yours | Bitcoin, not bonds: up to half its value comes out |

![Table of three loans: a lender that believes the market price grants all three, and Potosí refuses all three](docs/img/desktop-february.png)

The three loans of that day under two rules, on [Break It](docs/break-it.md). The lender in the picture is a model that believes the pushed price.

## The path, on mainnet

One wallet, from the app, signed in through Pollar, with the author's own money, on {{path-date}}. Each row is a transaction anybody can open ([the record](docs/evidence/mainnet-one-wallet.json)).

{{path-steps}}

From buying the bond to holding the dollars taken out against it: {{path-seconds}} seconds. The first swap gave {{path-swap-cost}} less than one for one. The loan was paid back {{path-hours}} hours later: the same {{path-borrowed}} PTSI, with no interest. The bond is back in the wallet, and it was never sold. Out and back through the pool cost about {{path-round-trip}}. [One order in between]({{path-link-failed}}) did not complete, and its {{path-failed}} have not come back; that the bolivianos arrived in the bank is the order's state and the owner's word ([what this does not show](docs/mainnet-run.md#what-this-does-not-show)). Local money goes through [Pollar](https://docs.pollar.xyz/), which the author works with.

## In short

| The question | The short answer | Where to check |
|---|---|---|
| Does it build, run and do what this page says? | On mainnet one wallet went from bolivianos to a Treasury bond, to dollars against it and to bolivianos in a bank, and back: the loan was paid and the bond unlocked, from the app, with the author's own money ([the path](#the-path-on-mainnet)). A whole loan runs on testnet from two taps, and the transactions of the last one are on [`/proof`](https://potosi-lemon.vercel.app/proof). A [scheduled run](https://github.com/aleregex/potosi/actions/workflows/attack-run.yml) attacks the testnet vault with real transactions | [Try it](#try-it), [what works on testnet today](#what-works-on-testnet-today), [the contracts](#contracts-on-testnet) |
| Is it new for Stellar? | Each piece exists apart: USST issues dollars against a tokenized Treasury on Stellar, for institutions, and exchanges in Latin America lend against bitcoin. New here is the path for a person, in one app: a Treasury bond as the collateral, dollars against it with no lender and no interest, and local money at both ends. The vault issues its own dollars against bonds that stay the holder's, so no lender has to come first and there is no interest. What can be taken out falls as the price gets old, and a pushed price lends nothing: the loans of [a real attack on a lending pool](docs/february.md) are refused | [What is different here](#what-is-different-here), [what already exists](docs/market.md#what-already-exists) |
| Who is it for, and would they use it? | People who save in dollars and pay in local money, holders of tokenized Treasury bonds, and wallets that want to offer that with one button. On testnet, of the {{accounts-total}} accounts that had used the vault on {{accounts-date}}, {{accounts-not-ours}} are confirmed as somebody else's, and {{testers-named}} ([who](https://potosi-lemon.vercel.app/accounts)) | [Who it is for](#who-it-is-for), [the evidence against us](docs/market.md#the-evidence-against-us) |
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

Anybody can exchange PTSI at the vault for bonds, less {{fee-redeem}}, with a bond counted at its official value: the highest of thirty days, or the market's when that is higher. So when PTSI is cheap in a market, buying it there and exchanging it pays, and that buying lifts its price back to about {{ptsi-floor}} dollars ([why it stops there](docs/markets.md#why-the-price-returns-to-1)).

Shown on testnet on {{peg-date}}, in the pool of today: {{peg-steps}} ([the whole run](docs/evidence/markets-demo.txt), [what it leaves out](docs/markets.md#what-this-shows-and-what-it-does-not)). The dollars in that pool are ours, and the account that bought was the demo's own. The app shows that price, in colour, on [its overview](https://potosi-lemon.vercel.app/vault).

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
| The whole loan | {{built-screens}} screens in English and Spanish. A test walks from **Start**, the first of the two taps, to the bonds back with real transactions, and fails above {{one-tap-limit}} | [The screens](docs/app.md#the-fifteen-screens), [the test](tests/e2e/one-tap.spec.ts) |
| Contracts | {{built-contracts}} of ours: vault, PTSI, price and test bond. Also {{built-price-sources}} stand-in price sources and a desk that sells test bonds | [Addresses](docs/running.md#what-is-deployed-on-testnet), [every deployment](CHANGELOG.md) |
| Attacks | {{attacks-recorded}} recorded, all refused | `pnpm break-it --no-admin` runs three of them; [the others need two signatures](docs/running.md#what-stops-working) |
| A helper that can only help | You name one key, usually a program, to look after your loan. Inside limits you set, it adds your bonds to the loan or pays your debt, and takes nothing out. On Break It, a helper's key that tries to is refused. A scheduled job of ours can be that helper, from the Loan screen; no action it sent on a schedule is recorded yet | [The screen](https://potosi-lemon.vercel.app/agent), [the rule](docs/agent.md), [Break It](https://potosi-lemon.vercel.app/break-it) |
| Pay without selling | The Pay screen sends dollars to somebody straight from the bonds you locked, in one step. You owe those dollars, and the bonds stay yours | [The screen](https://potosi-lemon.vercel.app/pay), [what it does](docs/app.md#what-each-call-must-do) |
| PTSI in other protocols | A swap pool on Soroswap and a lending pool on Blend, with our own liquidity | [Markets](docs/markets.md) |
| Around it | Signing in through Pollar, whose passkey is the one the published site offers. The app's own passkey accounts run only where there is no key of Pollar's. An API paid per call | [Entry](docs/entry.md), [API](docs/x402.md) |

On testnet the contracts and transactions are real. The bond is a test token that nothing backs, the price sources are ours, and the dollars can be sent and swapped, not spent in a shop ([every stand-in](docs/simulated.md)). The rest of what is built, with its numbers: [the full table](docs/verification.md#what-is-built-and-what-checks-it).

### Contracts on testnet{{contracts}}The ones before these, and what changed: [every deployment](CHANGELOG.md).

## Limits today

- {{reviews-limit}} From our own review {{findings-open}} findings are open, {{findings-levels}} ([in detail](docs/security.md#open-findings)): {{findings-links}}. Testnet has all the open ones but [S-11](docs/security.md#s-11), which needs a Stellar asset as the bond; the bond on mainnet is one. The main way in depends on Pollar's service, and its packages are a release candidate, pinned to one version. Entering without signing in needs neither ([entry](docs/entry.md#signing-in-through-pollar)).
- **One account is still the admin** of the price and the vault, and the bond's issuer. It needs two signatures of three, and three different people hold one key each, on their own devices, by the owner's word: the network shows the three keys and not who holds them. No key signs alone, and two of the three together are the admin ([S-18](docs/security.md#s-18), `pnpm admin:signers --check`). Its changes to the price rules wait five days on chain, inside bounds ([S-15](docs/security.md#s-15)), and the price reporter's key can no longer drain the reserve ([S-14](docs/security.md#s-14), [rehearsed](docs/evidence/release-rehearsal.txt)); [the contracts before](docs/release.md) have both faults. That is testnet: on mainnet one key still signs alone, though [the plan](docs/mainnet.md#keys) asks for two of three.
- **New dollars stop without two price readings under {{reading-age}} old.** On the only two feeds of the real bond's price, that would have left dollars available {{freshness-now}} of the time, against {{freshness-before}} with the {{freshness-before-age}} of the contracts before ([the table](docs/freshness.md)). On testnet the official value is copied from USTRY's real one, read from RedStone's feed on Stellar mainnet, whenever that feed stores a newer one, and the market sources are test oracles of ours, refreshed around it (`node scripts/report-nav.ts --check` says whether the value testnet holds is a real one). Only one of the two feeds could contradict a wrong official value ([prices](docs/mainnet.md#prices)).
- **The issuer can freeze the bonds or take them back**, and no code can prevent it. The loss falls on a frozen holder first, the reserve next and whoever leaves last after that ([freeze.md](docs/freeze.md)).
- **Use, of loans like this and of ours.** When a public report looked, lenders had put {{terms-supplied}} into the lending market that takes USTRY and {{terms-borrowed}} was borrowed, and on {{market-date}} the lending contracts we checked held {{market-lending}} of USTRY ([the evidence against us](docs/market.md#the-evidence-against-us), and [what Potosí earns](docs/market.md#what-it-earns), which is nothing on a loan that is opened and paid back). Of the {{accounts-total}} accounts on {{accounts-date}}, {{accounts-ours}} are ours, {{accounts-cannot-tell}} cannot be told apart from our own test runs, {{accounts-not-ours}} are confirmed as somebody else's, and {{testers-named}} ([how](docs/simulated.md#testnet)). Selling the bond itself loses more the larger the sale: on {{selling-day}}, {{selling-small-bonds}} USTRY sold at once would have lost {{selling-small-cost}} on Stellar's exchange and {{selling-small-pool-cost}} in the largest swap pool, and {{selling-bonds}} would have lost {{selling-cost}} and {{selling-pool-cost}} ([four days before, the exchange had buyers](docs/market.md#selling-instead)). The pools that take PTSI are ours: test pools, and one on mainnet that the author filled. The vault also swaps PTSI for bonds, less {{fee-redeem}} and only while it has bonds to give, so turning many PTSI into dollars meets those same losses.

## What is not finished

- **Closing a loan** above {{close-line}} of its bonds' value is shown on Break It [as a simulation, with who pays and who gets the bonds](docs/break-it.md#closing-a-loan-over-the-line). It has not run on testnet with the contracts of today, which accept no delay under a day: only [on an earlier version of them, with a delay of a minute](docs/security.md#shown-on-testnet).
- **One loan made with a real passkey is recorded, and none with a wallet extension.** It is the author's own run, not a tester's, on the published site, through Pollar's passkey ([the record](docs/entry.md#signing-in-through-pollar)). The app's own wallet and passkey ways in were tested with stand-ins only. A lost passkey loses the account ([entry](docs/entry.md#not-done)).
- **The client of `lib/potosi` is not on the npm registry yet**: `pnpm client:pack` builds a tarball to install it from ([how](docs/running.md#publishing-the-client-package)).
- **One dollar for several bonds** needs a new release: a vault holds one bond ([the design](docs/several-bonds.md)).
- **Who may hold the bond** through a contract is an open question for its issuer and a lawyer ([mainnet.md](docs/mainnet.md#the-bond)).
- **Mainnet is a first run, not a release.** Only the author has used it. One key signs and the brakes were not tried. Of the two loans, one was paid back and its bond unlocked from the app; the first is still open. Selling the bond has not been signed from the app there ([what it does not show](docs/mainnet-run.md#what-this-does-not-show)). Of [the plan](docs/mainnet.md#which-steps-were-run), whose {{mainnet-steps}} steps were rehearsed on testnet, only part was run.

More: [the full list](docs/running.md#what-is-not-finished), and [what the contracts do not defend against](docs/security.md#not-defended-and-accepted).

## How to run

Needs Node 22 or 24, and pnpm in the version that `packageManager` in `package.json` names.

```bash
pnpm install
pnpm dev                                   # the simulated app at http://localhost:3000: no keys, no wallet
NEXT_PUBLIC_POTOSI_MODE=testnet pnpm dev   # the same app, with real testnet transactions
pnpm test                                  # the app's tests
```

On testnet, new dollars need price readings under {{reading-age}} old: if they are older, the app refuses until somebody with the price keys refreshes them ([what keeps testnet alive](docs/running.md#what-keeps-testnet-alive)). Settings go in `.env` ([`.env.example`](.env.example)). On testnet, `NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY` (a `pub_testnet_` key) turns on signing in through Pollar; without it `/login` offers a test account, a wallet and a passkey of the app's own ([entry](docs/entry.md#signing-in-through-pollar)). Every command, setting and fix: [docs/running.md](docs/running.md).

## Licence

Ours, under the [Apache License](LICENSE); the first commit is from {{first-commit}} (`git log --reverse`), at [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail), where it started. Not ours, used unmodified: {{third-party-packages}}; the Pollar ones are a release candidate, pinned to one version ([`package.json`](package.json)); on testnet, the contracts of {{third-party-contracts}}. The fonts are IBM Plex, by IBM, under the [SIL Open Font License](app/fonts/OFL.txt), copied from Fontsource into `app/fonts`.

This page is generated: `pnpm readme:figures` writes it from [its template](docs/templates/README.template.md) and the recorded evidence. Change the template, not this file.
