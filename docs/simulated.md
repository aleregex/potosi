# What is simulated

Everything that is a stand-in or a simulation is listed here. If you find one that is not, this page is wrong.

## Mock mode (`NEXT_PUBLIC_POTOSI_MODE=mock`, the default)

The whole app runs on `MockWorld` (`lib/potosi/mock/world.ts`), an in-memory model of the bond, price and vault contracts. Nothing is on a network. The tab keeps it in `sessionStorage`: a reload does not lose it, closing the tab does.

| Thing | What it really is |
|---|---|
| The bond (`TBOND`) | A balance in memory. Not USTRY, not any real security. |
| PTSI | A balance in memory. |
| Accounts (`demo-XXXX`) | Random labels, not Stellar addresses. No keys exist. |
| Transaction hashes (`sim-…`) | Generated locally. They are not on any ledger. |
| Official price | Starts at 1.0850000 and grows 0.0001150 per day; "published" on business days at 21:00 UTC. The 45 days before the demo opens, which the chart on the account screen draws, are **invented**: the same rate and calendar worked backwards from the first value. |
| Oracles (Reflector, RedStone, Chainlink) | Three simulated feeds that repeat the official price with spreads of -0.02%, 0 and +0.03%. No real oracle is read. |
| Time | The demo clock. It starts on Friday 18 December 2026, 22:00 UTC and only moves when the visitor moves it. The dates on receipts are of that clock. |
| The swap pool on the Overview page (`/vault`) | **Simulated.** Two numbers in memory, 500 PTSI and 500 USDC, so it reads 1.0000. It is not on Soroswap or any network, nothing can be swapped in it and no action in the demo moves it. |
| The lending pool on the Lending screen | **Simulated.** Numbers in memory: the testnet pool's factors, prices of 1, 200 PTSI and 500 USDC supplied at the start, and no interest. It is not on Blend or any network. Its USDC exists only there. |
| The balances on Dollars from Ethereum | Simulated: zero, apart from what was borrowed from the simulated pool. The recorded transfer shown beside them is the real testnet one. |
| Other positions (`desk-alpha`, `desk-beta`, `market-maker`) | Created at start so redemption and isolation have something to act on. |
| The desk that sells bonds on `/buy`, and its USDC | **Simulated.** 100,000 bonds and each account's USDC are numbers in memory. The rule is the one of `contracts/desk` (`lib/potosi/desk.ts`). |
| Bond issuer actions (freeze, clawback, returning bonds) | Function calls on the mock. |
| Vault admin actions (writing off a loss, releasing a position, exit-only mode) | Function calls on the mock, with no signature. |
| The agent ("helper") and its bond allowance | A label (`helper-XXXX`) and a number in memory, with no key behind them. The rule runs in the page, only when the visitor presses **Check now**. Nothing watches the position in the background, and the list of checks lives only in the open page. |
| Break It's February attack | **A replay of recorded data on a copy of our rules, not the original pool.** The numbers are the public record of 22 February 2026 ([february.md](february.md)). The lender it is compared with is a model in one line, not anybody's code. |
| The refused request at the end of the first screens | The mock's own copy of the vault's rule answers. No contract is asked. |
| The fingerprint and wallet buttons | Off in this mode, and the screen says so. |
| Figure in the headline of How it works | **Recorded**, not fetched live: our own reading of Stellar mainnet (`docs/evidence/market-figure.json`, `pnpm market:figure --update`), shown with its date ([market.md](market.md)). |

## Testnet

| Thing | What it really is |
|---|---|
| The bond (`TBOND`, `contracts/bond`) | A test token that stands in for a real tokenized bond. It is not USTRY or any security, nothing backs it, and it has no value. Its issuer is our test admin account, which can mint, freeze and claw back with two signatures, and its faucet hands out bonds for free. |
| The three oracles (`contracts/test-oracle`) | Stand-ins written by us, labelled Reflector, RedStone and Chainlink. They are not those services and have no link to them. One test key writes their price, which is returned for any asset. |
| The bond with one price feed | **A rehearsal on contracts of its own**, not on those of the app: a test bond, one stand-in source of ours labelled Reflector, and one of our throwaway accounts that writes both the official value and that source. So the two numbers agree because we wrote both, and it shows the contract's rules, not a real feed. No real bond with one feed, USDY for example, was used. The code is the one the app's contracts run ([evidence/one-feed-rehearsal.txt](evidence/one-feed-rehearsal.txt), [release.md](release.md#the-second-deployment)). In the same run, a loan that goes over the close line does so because we lower the official value by 0.9%, in a vault whose line is 90% instead of 92%. |
| Oracle prices | Set by our script, or by the app itself when a visitor finds them over an hour old ([running.md](running.md#prices-that-refresh-themselves)), to USTRY's official value as read from mainnet, with spreads of -0.02%, 0 and +0.03%. The contract never reads a real oracle. When that value cannot be read, they are left to get old. With the bond's two real sources and the 12 hours the contracts accept, dollars would have been available 99.791% of the time; with the 2 hours of [the contracts before](release.md), about 18% ([freshness.md](freshness.md)). |
| Official values | **Copied from a real bond.** Our script (`scripts/report-nav.ts`), or the app with the same code, reads the newest official value of USTRY from RedStone's feed on Stellar mainnet, read-only, and reports it on testnet with the feed's own time ([price.md](price.md#the-reporter)). The copying is ours: one test key signs it, and neither Etherfuse nor RedStone takes part. TBOND is not USTRY; it only borrows its value. The values before the first copy were invented: 1.0850000 at deployment, then 0.0001150 more per day. `node scripts/report-nav.ts --check` tells which kind testnet holds now. `--simulated` still does that, for demos without mainnet. |
| PTSI and the vault (`contracts/ptsi`, `contracts/vault`) | Our contracts, running for real on testnet, over test money: the bond and oracles above. One test account is the admin of both. It needs 2 of 3 signatures since 2026-12-31, **and three different people hold one key each**, by the owner's word, which the network cannot show: two of them have to agree ([S-18](security.md#s-18)). |
| USDC brought with CCTP | Circle's test USDC, moved by Circle's testnet contracts and sandbox attestations ([cctp.md](cctp.md)). Nothing of it is simulated. One transfer of ours has run; the app shows it on `/bridge` and does not use it. It is not the USDC of either pool. |
| USDC in the pool | Soroswap's test token, free from their faucet. It is not Circle's USDC and has no value. |
| The PTSI/USDC pool | Real Soroswap testnet contracts, not ours. All its liquidity is our market-maker account's, 500 of each at the start. |
| The rate on the Overview page | Read live from that pool. It is a price in the test USDC, not in dollars anybody can receive. |
| The arbitrage | Done by `pnpm markets:demo` itself. No bot or third party watches the price. |
| The PTSI and USDC lending pool | Real Blend v2 testnet contracts, not ours; the pool was created by Blend's factory with our market-maker account as admin. Its backstop and all its starting liquidity are that account's ([markets.md](markets.md#lending-on-blend)). |
| The lending pool's prices | **Assumed, not measured:** our own stand-in oracle says PTSI and USDC are each worth 1. It goes stale for the pool after a day unless `pnpm markets:setup` renews it. |
| USDC, BLND and the backstop's tokens in the lending pool | Blend's test tokens, free from their faucet, claimed from 135 accounts in all, over five pools, with the project owner's authorization. No value. |
| The visitor's test accounts | One, or two after setting up Break It. A real testnet account, created in the browser and funded by Friendbot with test XLM. Its secret key lives only in that browser's `localStorage` (the second one's in the tab): it is not logged or sent anywhere, only signatures leave the browser. **Leave this account** deletes it. It is not a wallet and must never hold anything of value. |
| The desk that sells bonds (`contracts/desk`) | **A stand-in for the bond's issuer.** On a real network a person buys the bond from whoever issues it, who checks who they are, takes the dollars and keeps them invested. Ours is a contract that gives test bonds for test USDC at the official value, to anybody, without a fee; its bonds were created by our test admin account, and nobody invests the USDC. The admin can take out its bonds and its USDC. It is deployed on testnet and named in `deployments/testnet.json` (`desk`), which is what makes the app offer it. Its rehearsal on throwaway contracts is recorded ([evidence/desk-rehearsal.txt](evidence/desk-rehearsal.txt)). |
| The USDC of that desk (`TUSDC`) | **Our own test token, not Circle's USDC**, and none of the other three on this page. It is the code of `contracts/bond` under another name: its faucet gives any account up to 10,000 in all, and the same account that issues the bond can create, freeze and take it back. We made one because the faucets of the others are not ours. It has no value. |
| The fifteen screens ([app.md](app.md#the-fifteen-screens)) | Real: `deposit`, `mint`, `repay` and `withdraw` are transactions of the visitor's own account, over test bonds. An account arrives without any; the first step asks the bond's faucet for 1,000, which is one more transaction, up to 10,000 per account. On a real network bonds are bought with dollars, which `/buy` stands in for. The refused request is run by the deployed contract as a simulation; a refused call is never sent. |
| The loan on `/proof` | Real transactions, read from testnet. When they cannot be read, and always in the simulated app, it is a **recorded** loan (`docs/evidence/last-loan.json`), marked as recorded with its date: also real testnet transactions. It can be a loan of our own tests or of a visitor: the network does not say. |
| The loan `pnpm judge` decodes | **Recorded** (`docs/evidence/judge-loan.json`, 2026-12-31): six real testnet transactions of a throwaway account, one of them a request over the limit that testnet kept as failed. To have it sent, our script skipped the refusal of the dry run ([how](verification.md#the-recorded-loan)). `pnpm judge --live` compares them with the network. |
| The answers `pnpm judge` reads for the claims | **Recorded** by `pnpm proof --record` (`docs/evidence/claims-observed.json`), each with its date. Without a network they say what was seen then, not what holds now. |
| The compiled contracts in `deployments/wasm` | **Copies** of the code testnet runs, downloaded from it. `pnpm wasm:hashes` checks that our source gives the same files. |
| The figures on `/accounts` | Read from the vault's events on testnet, joined with the **recorded** ones (`docs/evidence/accounts.json`, `pnpm record:accounts`): the public RPC forgets an event after about a week. When testnet cannot be read, and always in the simulated app, they are the recorded ones alone, marked as recorded with their date. The list of our own addresses (`docs/evidence/our-accounts.json`) is kept by hand and is not complete. Accounts that a transaction ties to us are added to it ([how](evidence.md#accounts-that-used-the-vault)); our other test runs that did not write their address down are counted as "cannot tell". Only the account of somebody in `docs/evidence/testers.json` is "confirmed not ours", and that rests on what they said ([what it proves](evidence.md#named-testers)). |
| The two refused attempts on `/proof` | **Recorded**, with their dates: real transactions that testnet kept as failed. One is from our own `pnpm break-it` run. The other is the request over the limit of the loan `pnpm judge` decodes, sent by our script although the dry run had already refused it. |
| The recorded run on Break It | **Recorded** (`docs/evidence/break-it.json`), from our own `pnpm break-it` run, with its date. It is in the page before any script runs; the attacks under it are live. |
| The chart on the account screen | The official values the price contract reported, as far back as the public RPC remembers (seven days) or the contract exists, joined with the contract's own accrual rule. The caption says how long that is. |
| A connected wallet | The visitor's own testnet account in the Varial (formerly Freighter) extension. The automated test answers in the extension's place with the same messages and a throwaway key; its transactions are real. **No run with the extension itself is recorded**, neither the app's own way in nor through Pollar. |
| The app's own passkey account | Only where there is no key of Pollar's, so not on the published site. A real smart account contract (OpenZeppelin's, deployed by Smart Account Kit), signed for by a passkey on the visitor's device. It holds test tokens only, has one signer and no recovery: losing the passkey loses it. The kit and our sponsor are unaudited. |
| A wallet that Pollar creates | With Google or a passkey, on testnet: a real account, **managed by Pollar's service, not held by the visitor**. An own wallet signs for itself. One whole loan through Pollar's passkey is recorded, made by the author, not by a tester, on the published site ([the record](evidence/real-runs.json)); none yet with Google or an own wallet. Pollar pays the network's fees from its account. It is there only when the app has a key of Pollar's ([entry.md](entry.md#signing-in-through-pollar)). |
| Who pays a passkey account's fees | For the app's own passkey accounts, our sponsor service (`services/sponsor`), with a test key and daily limits. It runs only when somebody starts it. See [entry.md](entry.md). |
| The tests of signing in through Pollar | A stand-in answers in Pollar's place. No automated test signs in with Google. The tests of the records of such runs wrap recorded transactions of ours in fee bumps that were never sent, and read one real call made at `localhost`. |
| The passkey tests | Chromium's virtual authenticator stands in for a fingerprint reader. No physical authenticator was tested with the app's own passkey accounts. |
| The supplier paid by the demo | The project's admin test account. |
| Break It | Real: each visitor's browser creates its own copy of the contracts and attacks it ([break-it.md](break-it.md#live-on-testnet)). The visitor's account plays the bond issuer, the admin and the price sources of that copy, and one more throwaway account plays every attacker. Calls a contract refuses are simulated on testnet, not sent. |
| Break It's weekend | **Not live.** The attack uses the age the price has at that moment. The 42 hours themselves are covered by contract tests, which the screen names. |
| Break It's February attack | **A replay of recorded data on our contracts, not the original pool.** The price, bonds and amounts are the public record of 22 February 2026 ([february.md](february.md)); on testnet the official price and the clock are today's, and the bonds are test bonds. The three stand-in sources report the recorded price because the visitor's account writes it. The lender it is compared with is **a model in one line**, computed in the page: not anybody's code and not on any network. |
| The scheduled attack run | **Scheduled**, not continuous: [`attack-run.yml`](../.github/workflows/attack-run.yml) is set to run every six hours, and by hand. It sends real testnet transactions for the attacks that need no admin signature (over-mint, thieving agent, weekend) and the helper's demo. The lying price source and the frozen bonds are run by hand with two signatures. Its accounts are throwaway ones of ours: one account of the project, whose key is a repository secret, creates each and gets what is left back, so a transaction ties each to us. Until that secret is set, a run does nothing ([break-it.md](break-it.md#the-scheduled-run)). |
| Break It when testnet fails | A recorded run of `pnpm break-it`, labelled "not live", and the in-memory simulation under it, labelled as one. |
| The two charts on Price | A simulated week, not testnet history. The numbers above them are live. |

The median and deviation checks therefore show that the contract's rules work.
They say nothing about independent price sources: the three readings are made
from the one official value they are compared with.

Contract IDs and transactions: [evidence.md](evidence.md).

## The helper on testnet

The permission, the allowance and what the helper sends are real transactions. The helper can be a second throwaway key made in the tab: it runs [the rule](agent.md#the-helpers-rule) only when the visitor presses **Let the helper act now**, so it is not a program watching on its own, and the key is gone when the tab is closed. With another address as the helper the screen cannot act for it. [`pnpm keeper`](agent.md#running-the-helper-on-testnet) runs the same rule from the command line, while somebody keeps it running.

**The hosted helper** ([how it works](agent.md#the-hosted-helper)) is run by us, not by a third party: one scheduled job of this repository on GitHub's computers, which signs with one testnet key of the project's. Nothing about its transactions is simulated: they are real, over test bonds and test dollars. It works once its address is in `deployments/testnet.json` (`helper.address`) and its key is a secret of the repository; until then the job does nothing. No action sent on a schedule is recorded yet. The test data of its record are two real transactions of throwaway accounts, sent by a script and not by the schedule (`tests/unit/helper.fixture.json`).

## The market page

[market.md](market.md) and the market figures of the README show recorded figures, with the day each was read. Nothing there is live.

- **Measured** from Stellar mainnet, read only: the dollars, the share of the largest accounts of ring 1, flags, feeds and pools of rings 1 and 2, in `docs/evidence/market-assets.json`. The price of USTBL and JTRSY comes from their companies' public services, and that of WisdomTree's funds from RWA.xyz.
- **Measured** in the same way: who sold one of these bonds for dollars and bought it back, in `docs/evidence/market-round-trips.json` ([how](market.md#sold-and-bought-back)). Why they did it is not on the chain.
- **Not measured by us:** ring 3 is one sentence of RWA.xyz, and its figure for Stellar is one row of a table on the same page. Both are stored as they were read.
- **Quoted:** the sentences in `docs/evidence/market-sources.json`.
- **Assumed:** how much is borrowed, how often the dollars turn over and how many holders take part, in the example of what the vault earns. The fees in it are read from the vault on testnet.
- **Designed and not built:** [several bonds behind one dollar](several-bonds.md).

## The mainnet rehearsal

`pnpm mainnet:rehearse` sends real transactions, on testnet only, with throwaway accounts and contracts of its own ([mainnet.md](mainnet.md)). Three things in it are ours that on mainnet would be somebody else's:

- **The price feeds** are our stand-in contracts, set to the values and times that mainnet's feeds had.
- **The bond and the USDC** are test tokens that the rehearsal issues itself.
- **The offers** that the bonds are bought from and sold to are made by the issuer of those tokens. No market takes part.

`pnpm mainnet:plan` only reads and simulates on mainnet. Its costs are the network's own estimates, not fees anybody paid.

## The paid price API

`pnpm x402:demo` pays for a call with real PTSI transactions on testnet ([x402.md](x402.md)). The three parties are ours: the client, the API and **the facilitator**, which in x402 is usually a third party that checks and sends the payment. No hosted facilitator and no official client was tried against it. The payer and the PTSI it spends are a throwaway account and test money.

## Invented numbers in tests

A yield of 0.0001150 a day appears in the tests of `price` and `vault`, in [price-week.md](price-week.md) and in the tests of `lib/potosi`. It is **assumed**, and it is faster than both the accrual rate and the real bond. A test that finds the accrual price under a value growing at that yield finds it because of the assumption. What a real bond did, 82 of 643 official values below the accrual price, is in [accrual.md](accrual.md), and `accrual_against_the_real_history` in `contracts/price` checks it with the recorded values.

## The security demo

On 2026-12-27 a script ran real testnet transactions on contracts of its own, built
before [the release](release.md), with two things that the shared ones do not have: a close delay of 60 seconds instead
of 24 hours, and, for the close, an admin that widens `max_deviation_bps` to 500
so that its stand-in oracles could fall 4%. The official value did not fall. The
script needs functions that the present contracts do not have, and was removed. What
it showed is in [security.md](security.md#shown-on-testnet).

## Closing a loan over the line

The vault contract lets anyone close an account whose debt is above the close line, 92% of its locked bonds' value, 24 hours or more after somebody reported it: they repay the debt and take locked bonds worth that amount plus 2% (`close`). The age of the official price does not move that line, so a weekend closes nobody.

[The case on Break It](break-it.md#closing-a-loan-over-the-line) is **simulated**, in the app on testnet too. **The fall is set for the case**: the value of the bond goes down 1% a day until the loan is over the line. **The delay is not shortened, the clock is moved forward.** Both accounts and all the amounts are in the memory of the page. No contract is asked and nothing is sent.

Nowhere else does the simulated app close a loan: a position above the borrowing limit cannot mint or withdraw until it repays or the limit rises, and one over the close line only gets a notice. The screens describe the contract's rule in words, and the Loan place says if the account was reported. The simulation forgets a report when the vault on testnet does: with nothing owed, or after dollars are taken or bonds withdrawn within the limit.
