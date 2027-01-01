# Roadmap: from testnet to dollars against bonds in Latin America

Written on 31 December 2026. Potosí works on Stellar's test network: the contracts, the app, the attacks against it and the evidence are in this repository ([what is built](verification.md#what-is-built-and-what-checks-it)). It has also had [a first run on mainnet](mainnet-run.md), with the author's own money. This page is what stands between that and a person who takes out real dollars against a real bond.

**How to read it.** Every step names what opens it, what is done in it, what closes it and how anybody can check that it closed. There are no dates: a step opens when the ones before it close. Where something has not started, the page says so. Part of step 3 and a trial of the ramp of step 4 were done before steps 1 and 2 closed; that closes none of them. Nothing here is signed, funded or promised by anybody else.

```mermaid
flowchart LR
  T["0 · Testnet<br/>done"] --> S["1 · Security<br/>outside audit"]
  T --> L["2 · Law and the issuer<br/>who may hold the bond"]
  S --> M["3 · Mainnet, small<br/>our own money, started"]
  L --> M
  M --> P["4 · Closed pilot<br/>first country, first ramp"]
  P --> O["5 · Open<br/>country by country"]
```

| Step | Opens when | Closes when | State |
|---|---|---|---|
| [0 · Testnet](#testnet) | — | A whole loan, the attacks and an outside review are recorded | Done |
| [1 · Security](#security) | Now | An outside audit is published, and no finding is left open without a written decision | Not started: no auditor chosen |
| [2 · Law and the issuer](#law-and-the-issuer) | Now, beside step 1 | The issuer and a lawyer have answered in writing, and a company exists | Not started: no company, no lawyer engaged |
| [3 · Mainnet, small](#mainnet-small) | Steps 1 and 2 are closed | One whole loan with our own money is recorded on mainnet, and the money is out again | Started ahead of steps 1 and 2, not closed: [contracts and a first loan](mainnet-run.md), not paid back; a small second one was |
| [4 · Closed pilot](#closed-pilot-with-the-first-local-ramp) | Step 3 is closed | Invited holders in one country opened and closed loans, with local money in and out, for a period fixed in advance | Not open. Cash in and out in Bolivia [was tried](mainnet-run.md#bolivianos-in-and-out) by the author |
| [5 · Open](#open-country-by-country) | Step 4 is closed, once per country | — | Not started |

## The name

The silver of the Cerro Rico of Potosí, in what is now Bolivia, was struck into the Spanish dollar, the coin that crossed the world and that the first dollar of the United States was modelled on. A dollar that exists because something of value sits in a vault is an old idea from that hill. Here the vault is a contract, and what sits in it is a Treasury bond that keeps earning for its owner.

## Where it starts: Latin America

**Who it is for there.** Somebody who keeps savings in dollars, in a tokenized Treasury bond, and needs money for a while: a payment, a month, an opportunity. Today that person sells the bond, and buys it back later ([what a holder can do today, with its cost](market.md#what-a-holder-who-needs-dollars-can-do)). With Potosí the bond stays theirs and keeps earning, and they pay back when they can, with no interest.

**The candidates** are Mexico, Brazil, Argentina, Colombia and Bolivia. The order among them is not chosen here. It comes out of two things that this roadmap has to find out, country by country:

1. **Where a holder is allowed.** The bond the vault can hold as it is today, USTRY, has an issuer whose terms exclude some people and some countries ([what its papers say](mainnet.md#the-bond)). A country enters only where its residents may hold the bond and where a lawyer of that country has said what the dollars are in its law ([step 2](#law-and-the-issuer)).
2. **Where local money can go in and out.** A dollar that cannot become pesos, reais or bolivianos in a bank account is of little use to the person above. A country enters only where a regulated service does that ([step 4](#closed-pilot-with-the-first-local-ramp)).

Mexico is the first one to study, for the company and for the first pilot. That is a starting point for the lawyer's work, not a decision. The [trial of cash in and out](mainnet-run.md#bolivianos-in-and-out) was made in Bolivia, and does not choose it either: no lawyer has been asked there.

**Why this is the difference.** Lending against tokenized bonds exists ([the market there is](market.md#the-lending-market-that-exists)), for people who already live in dollars on a chain. The step that is missing for a saver in Latin America is the last one: from the bond to money they can spend, and back, without selling the bond. That is why local ramps are part of the product here and not an extra.

## Testnet

**State: done.** What it left, each with where to check it:

- The contracts of the vault, the price, the dollar and the bond, deployed ([addresses](running.md#what-is-deployed-on-testnet)), and the same code reproduced from source ([how](security.md#reproducible-builds)).
- A whole loan from two taps, with its transactions on [the proof page](https://potosi-lemon.vercel.app/proof), and people outside the project who made one ([who](https://potosi-lemon.vercel.app/accounts)).
- Attacks against the vault, run on a schedule with real transactions ([Break It](break-it.md)), and the attack on a lending pool of February replayed against it ([february.md](february.md)).
- A review from outside, with every finding and its state in public ([review-status.md](review-status.md)).
- The dollars used: paid to somebody, swapped, lent and spent on an API ([markets.md](markets.md), [x402.md](x402.md)).
- The plan of the first run on mainnet, rehearsed step by step on testnet ([mainnet.md](mainnet.md#the-rehearsal)).

**How to check all of it at once:** `pnpm install && pnpm judge` ([what a PASS means](../JUDGE.md)).

## Security

**Opens:** now. **State:** not started. No auditor is chosen; choosing one is the first task.

**What is done in it**

1. **An outside audit** of `contracts/vault`, `contracts/price` and `contracts/ptsi` by a firm that audits Soroban contracts. Its scope is the part where a mistake loses money: how much may be taken out, the rounding, what happens when the price gets old or the sources disagree, the freeze and the clawback of the bond, the delays on what the admin can change, and closing a loan over the line ([what the contracts do not defend against today](security.md#not-defended-and-accepted)).
2. **Every open finding gets a written decision:** fixed, or accepted with the reason ([the open ones](security.md#open-findings), and those of the [review from outside](review-status.md)).
3. **The price has two sources today, and only one is independent** ([why that matters](mainnet.md#prices)). A third reading, or a rule for when the two are all there is, was to be decided before real money depended on it. The author's own does since [the run on mainnet](mainnet-run.md), and it is not decided.
4. **The build is reproduced on a second system.** Today the vault gives another hash on Linux ([reproducible builds](security.md#reproducible-builds)).
5. **The keys of the admin** stay with three people, two of whom must sign ([who can do what](security.md#who-can-do-what)), and move to hardware keys for mainnet. Neither is done there: on mainnet one key signs.

**Closes when** the audit report is in this repository with every finding fixed or accepted in writing, no finding that can lose bonds is open, and the hashes are reproduced on two systems.

**What can stop it.** A finding that needs a redesign sends the contracts back to testnet as a new release ([how a release goes](release.md)), and this step starts again for what changed.

**What it costs.** An audit is the largest cost of the whole roadmap before real money, and it is not funded today.

## Law and the issuer

**Opens:** now, beside the audit. **State:** not started. There is no company, and no lawyer is engaged. We can reach the bond's issuer directly, and this conversation has not begun.

**The questions, in the order in which each one depends on the one before**

1. **May a contract hold the bond for other people?** This is for the issuer, Etherfuse, and a lawyer. The bond can be frozen and taken back by its issuer, and its terms say who may hold it ([the bond](mainnet.md#the-bond)). If the answer is no for USTRY, the next candidates are the other bonds on Stellar and what each one needs ([the list](market.md#ring-2-the-same-network)).
2. **What are the dollars, in the law of the first country?** PTSI is a token issued against a bond held in a contract, with no interest. What that is called, and what it requires of whoever runs it, is a lawyer's answer and not ours.
3. **Which company, and where.** None exists. Mexico is the first country to study. The answer to question 2 decides it.
4. **Who may use it, and who checks that.** The issuer's exclusions have to hold for every user, and the service that moves local money identifies its customers ([step 4](#closed-pilot-with-the-first-local-ramp)). What the app itself must check on top of that is part of the answer.
5. **Terms of use that say the risks in plain words:** what the issuer can do to the bond, what the admin can change and after how long, what happens to a loan over the line, and that nobody insures any of it ([the technical version](security.md)).

**Closes when** the issuer has answered question 1 in writing, a lawyer of the first country has answered questions 2 to 4 in writing, the company exists, and the terms are published.

**What can stop it.** If the issuer says no, the plan goes on with another bond, or stops there. If a country needs a licence that is out of reach, that country waits and the next candidate is studied. Neither is hidden: this page is changed to say it.

## Mainnet, small

**Opens:** when steps 1 and 2 are closed. **State:** started before they were, and not closed.

**What is done in it.** One whole loan on mainnet with our own money and nobody else's: buy a little of the real bond, lock it, take out dollars, try the brakes, pay back, and leave with everything ([the steps, their cost and what each one signs](mainnet.md)). The amounts are small on purpose, two of three people sign for the admin, and no script in this repository can send a transaction to mainnet: a person does each step.

**What exists** ([the run](mainnet-run.md)): the contracts, capped; a first loan from bonds bought with our own USDC; a PTSI/USDC pool with our own liquidity; and [one wallet's path from the app](mainnet-run.md#the-path-with-one-wallet), from bolivianos to a small loan swapped for USDC, which it then paid back to unlock its bond.

| Condition | Met |
|---|---|
| Steps 1 and 2 closed before it | No |
| A loan opened on mainnet and recorded | Yes |
| Two of three signatures for the admin | No: one key signs |
| The brakes tried | No |
| The loan paid back | No: the first one is open. The small second one, from the app, is paid back |
| The money out of the vault | No: only the bond of the second loan is out |

**Closes when** one whole loan is recorded with its transactions, as the testnet one is, and the money is out of the vault again.

**What can stop it.** Anything in [what to do if something goes wrong](mainnet.md#if-something-goes-wrong) that does not go as written.

## Closed pilot, with the first local ramp

**Opens:** when step 3 is closed, in the first country that step 2 allows. **State:** not open. There are no invited holders and no fixed period. The app has cash in and out in Bolivia on mainnet, through Pollar, which operates the ramp and chooses the payment partner; the author works with Pollar. [Three orders](mainnet-run.md#bolivianos-in-and-out) were made with the author's own money, from another account than the first loan's. That account then [took a small loan and swapped it](mainnet-run.md#the-path-with-one-wallet); one cash-out after it failed and the next one completed, and later it paid the loan back and unlocked its bond. Whether the partner is a regulated service for this has not been checked.

**What is done in it**

1. **A few invited holders**, each with a limit, under a limit for everybody together.
2. **Local money in and out, inside the app.** The dollars are swapped for USDC ([the market that exists on testnet](markets.md)) and a regulated service of that country turns USDC into local money in a bank account, and back to pay the loan. On Stellar these services are anchors, and the app talks to them through the network's own standard for deposits and withdrawals, SEP-24. Which anchor, in which country, is chosen in this step and named here when it is.
3. **Somebody keeps the price of the dollar near one.** Today the liquidity of the testnet pool is ours ([what holds PTSI near a dollar](markets.md#why-the-price-returns-to-1)). For the pilot it has a size, an owner and a rule fixed in advance.
4. **Watching, with somebody on call:** the issuer's actions on the bond ([issuer-monitor.md](issuer-monitor.md)), the age of the price, the loans near the line, and Auto-protect for those who turned it on ([agent.md](agent.md)).

**Closes when** the pilot has run for a period fixed before it starts, every loan opened in it could be closed, the price of the dollar stayed inside the line that `pnpm peg:check` uses, and what went wrong is written down.

**What can stop it.** A freeze or a clawback by the issuer ([what the vault does then](freeze.md)), a price that stops, or a loss. Each one ends the pilot until its cause is understood.

## Open, country by country

**Opens:** when step 4 is closed, and then once for each country: a lawyer's answer and a ramp there.

**What is done in it**

- **The limits rise** with liquidity and with time without a loss, never at once.
- **Bonds in local money.** A saver in Mexico or Brazil may hold their own government's bond and not the Treasury's. One dollar for several bonds is designed and not built ([several-bonds.md](several-bonds.md)).
- **Wallets offer it.** The client that the app itself uses is packaged for other apps, with one button as the example ([the wallet's side](market.md#who-adopts-it)). It goes to the public registry in this step.
- **What it earns** is a fee on selling bonds to the vault and on exchanging dollars for bonds, and nothing on a loan that is opened and paid back ([what it earns, with its assumptions](market.md#what-it-earns)).

## What this page is not

It is not a calendar, a fundraising document or a promise from the issuer, an auditor, a lawyer or an anchor: none of them has agreed to anything. It is the order in which the work has to happen, and what would have to be true at each step. When a step opens or closes, this page changes, with the evidence beside it.
