# Verification

What can go wrong, the open findings and the tests behind each invariant are in [security.md](security.md).

Merge a change only when every check below is green.

## Run it locally

```bash
pnpm install --frozen-lockfile
pnpm exec playwright install chromium   # once per machine
pnpm verify                             # app: lint, typecheck, tests, build, end-to-end
pnpm test:contracts                     # every contract test; needs only rustup
pnpm check:contracts                    # every contract check
pnpm check:secrets                      # secret scan
```

The contract tests need only [rustup](https://rustup.rs): `contracts/rust-toolchain.toml` makes it install Rust 1.99.1, the `wasm32v1-none` target, `rustfmt` and `clippy` on first use. `pnpm check:contracts` also needs the `stellar` CLI; CI uses 26.1.0.

`cargo test` works in any crate folder of a fresh clone, in any order. The tests of `vault` and `price` that run compiled contracts get them from `contracts/test-wasm`, a test-only crate whose build script compiles them.

- **Why Wasm.** The bond and PTSI use `soroban-sdk` 28, because `stellar-tokens` does, and the vault uses 29. The types of one version cannot be registered in the test environment of the other, so the vault's tests load all three contracts compiled.
- **Where.** In `contracts/test-wasm/target/contracts`, apart from every other build: the outer `cargo test` holds the lock of its own target directory, and the files `stellar contract build` leaves are not touched.
- **How it differs from the deployed Wasm.** Same sources, lock file, release profile and cargo command. Like the `stellar` CLI, the build script then removes the unused entries of the interface description. Unlike it, it does not add the CLI version to the metadata or run `wasm-opt`. The hashes therefore differ; those in [claims.json](claims.json) are of files made by `stellar contract build`. `scripts/check-contracts.sh` sets `POTOSI_TEST_WASM=stellar`, which runs the same tests on the files it has just built with the CLI.

## Fresh machine rehearsal

```bash
pnpm rehearse                          # this repository at HEAD, on the newest Node 22 and 24 under nvm
pnpm rehearse --ref <ref> --repo <url> # another commit, or the public repository
pnpm rehearse --node-bin <dir>         # a given Node; repeat for one run per version
pnpm rehearse --docker <image>         # inside a new container; needs a running Docker daemon
pnpm rehearse --keep                   # leave the temporary clone in place
```

[`scripts/clean-clone.sh`](../scripts/clean-clone.sh) makes a real `git clone` in a temporary directory, so only committed files are there: no `node_modules`, `.next` or `.env`, and a new pnpm store. It runs install, lint, typecheck, test, build, the Chromium install, `pnpm test:e2e` and `pnpm demo --check --no-testnet`, then `pnpm proof` when the `stellar` CLI and testnet are there, and `pnpm test:contracts` when `cargo` is installed and the script exists. No step sends a transaction.

The report is [evidence/clean-clone.md](evidence/clean-clone.md): the date and the commit, each command with its exit code, time and last lines, and what was skipped and why. It speaks for that commit only: a command the commit did not have yet is listed as skipped, and nothing fails when the report gets old. The script exits 1 if a step failed. Playwright's browsers and Cargo's downloaded crates are reused from the machine.

The `--docker` path has not been run yet.

## One-command demo

```bash
pnpm demo                  # preflight, build, testnet path, then serve the app until Ctrl+C
pnpm demo --check          # the same, but check the home page, stop the server and exit
pnpm demo --no-testnet     # only the app
pnpm demo --mode testnet   # build with NEXT_PUBLIC_POTOSI_MODE=testnet (default mock)
```

1. **Preflight.** Node 24, or 22.22.2 or later of Node 22, and pnpm are required. The `stellar` CLI, the testnet RPC, Friendbot and Horizon are needed only for the testnet path; each network probe waits 10 seconds.
2. **Build.** `pnpm install --frozen-lockfile` if `node_modules` is missing, then `pnpm build`.
3. **Testnet path.** [`scripts/run-path.ts`](../scripts/run-path.ts) against the contracts in `deployments/testnet.json`, with an explorer link per transaction. The CLI gets an empty temporary config directory: its accounts are new, funded by Friendbot and deleted with the directory, and your own identities are not used.
4. **App.** The production server, on port 3000 or the next free one.

The testnet path is skipped, with the reason, when something it needs is missing. The test oracle readings expire after 12 hours and only two keys of the project can refresh them, from a job or from the site ([running.md](running.md#what-keeps-testnet-alive)), so the path runs only while one of them has done so.

The exit status is 0 when the app answered and the testnet path ran, or was left out with `--no-testnet`. It is 1 when a testnet step or the app failed, and also when the testnet path was skipped for a reason nobody asked for, such as Friendbot not funding an account. It is 2 for wrong arguments. `--fresh` is not implemented: new contracts need the admin identities and the deploy scripts. `POTOSI_RPC_URL` replaces the RPC address the preflight probes, to rehearse an outage; the transactions always use the CLI's testnet network.

## Proof against testnet

```bash
pnpm proof                               # every claim
pnpm proof --only price-wasm             # one claim
pnpm proof --json                        # results as JSON
pnpm proof --record                      # also save each answer, with its date, for pnpm judge
node scripts/proof.ts --claims <file>    # another claims file
```

`pnpm proof` reads [claims.json](claims.json), checks each claim and prints a table with an explorer link per claim. It exits 0 only if every claim passes, 1 if any fails and 2 if the arguments or the file are wrong. It needs the `stellar` CLI and a network. It needs no key and no funded account.

| Kind | Passes when |
|---|---|
| `tx` | Horizon (`GET /transactions/{hash}`) has the transaction and its `successful` value is the expected one. Recorded failed attempts expect `false`. |
| `wasm` | `stellar contract info hash` for the contract gives the expected SHA-256. |
| `view` | A simulated call returns a value that meets `equals`, `atLeast`, `atMost` or `oneOf`. `field` picks one field of the result. |
| `command` | The local command exits 0 within `timeoutSecs`. It is run without a shell. |

Nothing is signed or sent. Calls use `--send=no`, the source account is a public key, and the CLI gets an empty temporary config directory, so it has no identity to sign with. The `accrual-archive` and `accrual-feed` claims read Stellar mainnet the same way, through public ledger files and simulated calls ([accrual.md](accrual.md)). A `command` claim runs a local program, so only run a claims file you trust.

Each network call has 10 seconds and one retry. If testnet does not answer, the claim fails and says so. `POTOSI_HORIZON_URL` and `POTOSI_RPC_URL` replace the endpoints, to rehearse an outage.

**Deployed hashes and source.** The `wasm` claims compare the deployed hash with the recorded one, not with a new build. `pnpm wasm:hashes` does the other half.

**Fresh builds.** `pnpm wasm:hashes` builds the five contracts and compares them with the recorded hashes. It exits 0 when every recorded hash was reproduced, 1 when one was not and 2 when a build failed. On Linux the vault may give another hash ([security.md](security.md#reproducible-builds)).

**The copied official value.** `node scripts/report-nav.ts --check` exits 0 when testnet's official value and its time are ones USTRY's feed stored, in the committed history or on mainnet now. The first copy landed on 2026-12-24 at 23:44 UTC: 1.0846780, the value the feed stored at that time (transaction `0e1f274aa341fea31aad03f7208e6bb23b5ed41ea2eb2a2d8080de11e9794eed`). It is not a `pnpm proof` claim, because it would fail now and then for a reason that is not a fault: when the feed stores two values less than an hour apart the price contract refuses the second, and until the next copy testnet holds a value that is neither the feed's current one nor in the committed history.

**What selling the bond costs.** `market-figure` also asks what a sale of USTRY would pay and compares each size with [the recorded quotes](market.md#selling-instead): it fails when one is more than 1 percentage point away, and says to run `pnpm market:figure --selling` again. Until 2026-12-31 it failed when selling 100,000 bonds cost over a fixed 1%, because the pages called that sale cheap. On that day it cost 99.79% on Stellar's exchange, the pages were corrected, and a fixed limit no longer checked what they say ([the tolerances](market.md#tolerance)).

**The front page.** `readme-figures` runs `pnpm readme:figures --check`: it fails when `README.md` is not, byte for byte, what [its template](templates/README.template.md) and the records give, so also after a number or a word is typed into it; when a number or table between markers in `JUDGE.md`, `docs/market.md`, `docs/february.md`, `docs/running.md` or this page is not what its source says; when a relative link in any of them, in `docs/vault.md` or in `docs/several-bonds.md` is broken; or when tests were added or removed since they were last counted. `pnpm readme:figures` writes `README.md` and fills the numbers of the others in; `pnpm readme:figures --update` runs the app's and the contracts' tests first and records how many passed. `--site` looks at the published site and records what it lacks compared with this repository: run it after each deployment. `--time-contracts` times the contracts' tests in a copy with nothing compiled. `market-figure` measures the USTRY figure again ([market.md](market.md)). The `live-*` and `issuer-*` claims open a public web page and look for the words quoted from it, with `scripts/check-page.ts`.

Claims are added only after they have been seen to pass. A testnet reset removes the transactions and contracts, so after one `pnpm proof` fails until the contracts are redeployed and the file is updated. The same applies after a new run of a deploy script if the claims are moved to the new instances.

## The offline check

```bash
pnpm judge          # no network: one line per check, then what was checked for each criterion
pnpm judge --live   # the same, then the evidence against testnet over HTTPS
pnpm judge --tests  # the same as the first, then the app's tests (about 20 s more)
pnpm judge --json   # results as JSON; works with the others too
```

[`scripts/judge.ts`](../scripts/judge.ts) needs Node and the installed packages: no Rust, no `stellar` CLI, no wallet, no key. It exits 0 only if every check passes. Without `--live` it makes no request: a test runs it with every way out of the process replaced by one that ends it.

| Check | Reads | Passes when |
|---|---|---|
| Recorded loan decodes and adds up | `docs/evidence/judge-loan.json` | The six signed transactions decode to the loan the README describes, on the contracts of `deployments/testnet.json` ([below](#the-recorded-loan)) |
| Price rule replayed on real history | `docs/evidence/accrual-history.json` | The rule, run again over every value, gives the gaps of `README.md`, `docs/accrual.md` and its chart |
| Age limit replayed on real sources | `docs/evidence/market-readings.json`, `docs/evidence/accrual-history.json` | The table of `docs/freshness.md`, computed again from 65,121 readings, is the one shown, and the limit testnet uses is the shortest that reaches 99% |
| February replay refuses the three loans | `docs/evidence/february-2026.json` | `replayFebruary()`, the code the app runs, gives the recorded figures, and the file is the one whose numbers `pnpm february` last found at their sources, by its SHA-256. It does not ask the sources again: `pnpm february` does, and any edit of the file fails until then |
| Compiled files equal recorded hashes | `deployments/wasm/*.wasm` | Each file has the SHA-256 of `deployments/testnet.json` (for the stand-in oracles, of `docs/claims.json`). It says nothing about the source: `pnpm wasm:hashes` does |
| Market figures and README figures equal their records | The files each figure comes from, `docs/evidence/coverage.json`, `docs/evidence/test-counts.json` and every test file | `README.md` is what `docs/templates/README.template.md` gives with the figures of the records, and every figure between markers in `JUDGE.md`, `docs/market.md`, `docs/february.md`, `docs/running.md`, `docs/security.md`, `docs/review-status.md` and this page is what its source gives. For the README's, also that the counts of tests are true: no test file of the app and no file of `lib/potosi` changed since the app's tests last passed, each file has as many passed tests as it has written, and the count shown is the sum of those; for the contracts, it is that of the tests written in their sources. It runs no test |
| Bonds sold and bought back add up | `docs/evidence/market-round-trips.json`, `docs/evidence/market-assets.json` | The accounts, times, dollars and costs, worked out again from the recorded orders by the rules of today's code, are the ones recorded and shown in `docs/market.md` and `README.md`; the assets are those the vault could hold; every operation is of the period read. It does not look them up: `pnpm market:round-trips --check` does. The counts of accounts that were read and left out are as recorded: only a whole read gives them again |
| README local links resolve | The files linked | Each file and heading exists. Also in `JUDGE.md`, `docs/market.md`, `docs/february.md`, `docs/running.md`, `docs/security.md`, `docs/review-status.md`, `docs/vault.md`, `docs/several-bonds.md` and this page |
| Recorded accounts add up | `docs/evidence/accounts.json`, `docs/evidence/testers.json`, `docs/evidence/our-accounts.json` | Its totals are those of its own events, counted again. Each named tester is there once, with where they agreed, their relation as stated and an account that is not ours and made a complete loan by the record, in the three transactions named |
| Mutant and coverage records are current | `docs/evidence/mutation.json`, `docs/evidence/coverage.json` | The counts add up, the contracts, `lib/potosi/pricing.ts`, `lib/potosi/mock/world.ts` and the tests that ran over them are byte for byte the ones measured, and every mutant that was not caught has a written reason. It does not run the tools |
| Claims have a supporting answer | `docs/claims.json`, `docs/evidence/claims-observed.json` | Every claim has a kind `pnpm proof` knows and a recorded answer to that same claim, and the answer supports it |
| Admin signers record | `docs/evidence/admin-signers.json`, if it exists | The recorded transaction, signed by the admin's key, adds the two other recorded keys and sets the thresholds to 2 ([running.md](running.md#two-of-three-signatures-for-the-admin)) |
| PTSI paid as a dollar record | `docs/evidence/paid-as-a-dollar.json`, if it exists | Its transactions decode to PTSI taken from the vault, paid to the payee and then swapped by them, with the amounts it states ([markets.md](markets.md#ptsi-used-as-a-dollar-by-two-people)) |
| Real wallet, passkey and Pollar records | `docs/evidence/real-runs.json`, if it exists | Each run decodes to a whole loan of that account that fits its kind. For a run through Pollar, also who paid each fee, apart from what is only stated ([running.md](running.md#records-of-runs-with-a-wallet-extension-and-a-passkey)) |
| Hosted helper's scheduled action record | `docs/evidence/helper-runs.json`, if it exists | Its transaction decodes to a top-up or a repayment signed by the helper that `deployments/testnet.json` names, on the deployed vault, with the amounts it states, and was applied while the recorded run was going. That the schedule started the run is what GitHub said when it was recorded; whose account it was is as stated ([running.md](running.md#the-hosted-helper)) |
| Who builds on the client | `docs/evidence/builders.json` | Each entry has its fields and is not of this repository's owner ([evidence.md](evidence.md#builders)) |
| Reviews from outside record | `docs/evidence/reviews.json`, and the pages written from it | Each entry is whole and by somebody else than the owner, each fixed finding names a commit and a test whose file is here and has that name, and `README.md`, `docs/security.md` and `docs/review-status.md` say what the record says ([evidence.md](evidence.md#reviews-from-outside)) |

The last six are of what only the owner or other people can do. While a record is missing its line passes, says **not recorded yet** and counts for no criterion, and `--live` has no line for it.

**What it does not run.** Any test, the build, the contracts or the mutants: a passing `pnpm judge` says that the records are whole and are about these files, not that the tests pass now. The output says so at the end. `--tests` runs the app's tests and compares how many pass with the record. The contracts' are `pnpm test:contracts`. After a change to a test of the app or to `lib/potosi`, the check of the README's figures fails until `pnpm coverage --only app` has run them all again.

With `--live`, over HTTPS and still without the `stellar` CLI:

| Check | Passes when |
|---|---|
| Recorded loan equals the network's | Horizon returns the recorded envelopes, results and ledgers. While the RPC has the transactions, about 7 days, the metadata agrees too, apart from the order of the ledger entries changed and the time each node took, which differ between nodes |
| A loan is possible now | The price contract gives a price and a limit above zero, and the vault is not paused, exit-only, frozen, short of bonds or full. All of it by simulation. It fails when fewer than two of the price sources were refreshed in the last 12 hours, and names their ages |
| Deployed code equals the files | Each deployed contract runs the recorded hash, and the code under it is the committed file, byte for byte |
| Network claims hold now | Every `tx`, `wasm` and `view` claim holds now. `command` claims start local programs, so only `pnpm proof` runs them |
| Accounts agree with the network | The vault's events the RPC still has agree with the record, and two separate counts of them agree |
| README links and live proof page links exist | Every address and transaction that the README and `docs/running.md` link to the explorer exists on testnet. The page is fetched from the site that the `live-site` claim names |
| Reviews agree with their issues | Only with a review recorded. GitHub still serves each issue, by the same author and with the same words. A finding that its author confirmed and the record does not have is named, and does not fail |
| Admin signers agree with testnet, PTSI payment is on testnet, real runs are on testnet | Only for a record that exists. The account's signers and thresholds are the recorded ones; Horizon returns the recorded envelopes and results; a passkey account runs the recorded code |

If testnet does not answer, `--live` fails and says that the network is the problem. `POTOSI_HORIZON_URL`, `POTOSI_RPC_URL` and `POTOSI_SITE_URL` replace the addresses.

**What the fingerprints show.** Without Rust nothing can be built, so the compiled code testnet runs is committed (95 KB in five files) and hashed. That shows which code is deployed, not that the source gives it: `pnpm wasm:hashes` builds the source and compares. `pnpm record:wasm` saves the files again after a redeploy, and only if their hash is the recorded one.

**Renewing the answers.** `pnpm proof --record` saves what it saw for each claim, with the date; `--only <id>` replaces one answer. A claim that is added or edited needs it, or `pnpm judge` fails and names the claim.

### The recorded loan

`pnpm record:judge-loan` made it on 2026-12-31 with a new account whose key was never written down: 1,000 test bonds from the faucet, set aside, 500 PTSI out, 500 more refused, 500 back, bonds out.

**The refused request is a real transaction**, kept by testnet as failed: [`7f2d21a2…`](https://stellar.expert/explorer/testnet/tx/7f2d21a23af068a99748d07bbf6dfc8b3a4be7a893b03f1dd15146bdb61f9da5). A client normally stops when the dry run refuses, so nothing is sent. The script makes the dry run of a request for 1 PTSI, which is allowed, and sends the request for 500 with that footprint and fee. The vault refused it with `AboveLimit` (4), and the ledger keeps the transaction as failed.

What ties the file to the network, without asking it:

- Each hash is computed again from the envelope, and the signature is checked with the account's key.
- A successful result holds the SHA-256 of the return value and the contract events, so the amounts moved are the ones the network hashed.
- The error code, and the price and limit used, are in the node's diagnostic events. Those are under no hash: the failed result itself only says that the call was trapped. `--live` compares them while the RPC has them.
- The file's own SHA-256 shows an accidental change. It proves nothing about who wrote the file.

## Break It on testnet

```bash
pnpm break-it --no-admin   # the three that need no identity
pnpm break-it              # five of Break It's six attacks (not February), signed by the potosi-issuer identity alone
pnpm break-it --record     # all five, then save the run that the app shows when testnet fails
```

**The last two fail since 2026-12-31**, because the admin and issuer needs two signatures and the script gives one ([what to do](running.md#what-stops-working)). The recorded run is from before that, the same morning.

These are the attacks against the shared contracts. The app runs them live too, on [contracts each visitor creates](break-it.md#live-on-testnet).

[`scripts/break-it.ts`](../scripts/break-it.ts) runs the attacks of the app's Break It screen against the contracts in `deployments/testnet.json`. Each attack creates its own accounts, funded by Friendbot and kept in a temporary CLI config directory that is deleted on exit. It needs the `stellar` CLI, a network and a price: if the test oracle readings are older than 12 hours it stops and says to run `node scripts/report-nav.ts --once`.

| Attack | What is tried | Passes when | How it is seen |
|---|---|---|---|
| `over-mint` | Mint one unit above the limit computed from `mint_price` and `max_ltv_bps` | `AboveLimit` (4), and a mint just under the limit succeeds | Simulation, then one real mint |
| `lying-oracle` | The Reflector stand-in reports 5% above the others, dated now, then a mint of what that price would allow | The reading is outside the 5% range, `oracle_median` is the same, `mint_price` and the mint are refused with `PriceDeviation` (6), and once the source is honest again `mint_price` has moved by no more than the accrual of the seconds elapsed | Real `set_price` transactions, then simulation |
| `frozen-collateral` | The bond issuer freezes a holder, who then mints and withdraws | `PositionFrozen` (8) for both, and `repay` works | Real freeze and repay, rejections in simulation |
| `thieving-agent` | The agent mints, withdraws and pays for the owner, exceeds its limit, acts on another user | Three transactions fail on chain with an authorization error, then `AgentLimitExceeded` (15) and `NotAuthorized` (1); balances, positions, allowance and counters are unchanged | Real failed transactions, then simulation |
| `weekend` | Mint above the limit left by the age of the official value | The contract's limit follows the schedule of [price.md](price.md), `AboveLimit` (4) | Simulation |

A rejection with a contract error is seen in simulation: the CLI does not submit a call that fails, so it has no transaction hash.

The exit status is 0 only if every attack that ran was rejected for the expected reason and, afterwards, the vault has no shortfall, is not frozen or in exit-only mode, and the three stand-in oracles are counted again. Without the `potosi-issuer` identity, `lying-oracle` and `frozen-collateral` are reported as skipped and the exit status is 1, unless `--no-admin` was passed.

What it does not show:

- **The weekend itself.** A network's clock cannot be moved, so the run uses the age the official value really has. The 42-hour case is covered by the contract tests `the_age_of_the_data_drives_the_limit` (vault) and `limit_at_42_h` (price), and by the simulated screen. That a weekend closes nobody is covered by `a_weekend_closes_nobody` and `nobody_becomes_closable_while_the_price_does_not_change` (vault).
- **Other lies.** Only the lowest stand-in lies. Dropping it leaves the median where it was; if the middle or highest one lied, the median would step down by the stand-ins' own spread.
- **Who counted.** The price contract does not report which readings it used. The table applies its documented rule; the unchanged `oracle_median` is what the contract itself answers.

The lying oracle writes to the shared stand-in for the seconds the reads take, and writes the honest reading back, also when the attack fails. **Meanwhile nobody can get dollars from the shared vault.** If the process is killed meanwhile, `node scripts/report-nav.ts --once` restores it.

## What is built, and what checks it

| Built | How much | See it |
|---|---|---|
| The app | <!-- figure:built-screens -->15<!-- /figure --> screens from the first tap to the refused request, in English and Spanish, and <!-- figure:built-advanced -->16<!-- /figure --> pages behind them | [The screens](app.md#the-fifteen-screens), `pnpm dev` |
| The first tap to dollars | A test makes the whole walk with real testnet transactions, checks that each one succeeded and that the bonds came back, and fails above <!-- figure:one-tap-limit -->90 seconds<!-- /figure --> | [The test](../tests/e2e/one-tap.spec.ts), `pnpm test:e2e:testnet` |
| Contracts on testnet | <!-- figure:built-contracts -->4<!-- /figure --> of ours: vault, PTSI, price and test bond. Also <!-- figure:built-price-sources -->3<!-- /figure --> stand-in price sources, and a desk that sells the test bond for test USDC | [Addresses](running.md#what-is-deployed-on-testnet) |
| Attacks | <!-- figure:attacks-recorded -->5<!-- /figure --> recorded on testnet, all refused, and the replay of February. Anybody can run them on their own copy of the contracts | [Break It](https://potosi-lemon.vercel.app/break-it), `pnpm break-it --no-admin` for three of them |
| Evidence that checks itself | <!-- figure:judge-checks -->18<!-- /figure --> checks without a network, and <!-- figure:claims -->130<!-- /figure --> claims, most of them against testnet | `pnpm judge`, `pnpm proof` |
| Tests | <!-- figure:tests-app -->3,038<!-- /figure --> of the app and <!-- figure:tests-contracts -->627<!-- /figure --> of the contracts passed at the last count. <!-- figure:property-tests-count -->29<!-- /figure --> tests state a rule and try it on random cases | `pnpm test`, `pnpm test:contracts` |
| Mutation testing | Small faults put in the code on purpose, and caught by the tests: price contract <!-- figure:mutants-price -->316 of 318<!-- /figure -->, vault <!-- figure:mutants-vault -->388 of 393<!-- /figure -->, the app's copy of the price rules <!-- figure:mutants-pricing -->223 of 237<!-- /figure --> | [Each one left](#mutation-testing), `pnpm mutants` |
| Coverage | Tests run <!-- figure:coverage-lines -->98.6%<!-- /figure --> of the lines of the price and vault contracts, and <!-- figure:coverage-app -->88.0%<!-- /figure --> of the app's data layer | [By file](#coverage), `pnpm coverage` |
| Reproducible builds | The source gives the <!-- figure:built-compiled -->5<!-- /figure --> compiled contracts that testnet runs, byte for byte, on a Mac with Apple silicon. On Linux the vault may differ | [How](security.md#reproducible-builds), `pnpm wasm:hashes` |
| A price rule tried on a real bond | Replayed over <!-- figure:accrual-updates -->643<!-- /figure --> official values of USTRY, a tokenized Treasury bond | [Method](accrual.md), `pnpm accrual --offline` |
| A market that is measured | One bond and one network read from mainnet, every network from a public page | [Three rings](market.md), `pnpm market:assets --check` |
| PTSI in other protocols | A swap pool on Soroswap and a lending pool on Blend, on testnet, with our own liquidity | [Markets](markets.md), `pnpm markets:demo`, `pnpm blend:demo` |
| An API paid per call | The price, paid in PTSI with the `x402` protocol. Tried only with our own client | [How](x402.md), `pnpm x402:demo` |
| Entry without a seed phrase | Signing in through Pollar, whose passkey is the one the published site offers. Where there is no key of Pollar's, an account of the app's own opened with a passkey, whose network fees our sponsor pays | [Entry](entry.md), `pnpm sponsor` |
| Dollars from Ethereum | One transfer of test USDC into Stellar with Circle's CCTP. The app does not use it yet | [The transfer](cctp.md#what-is-proven-and-what-is-not), `pnpm cctp status` |
| A helper with a narrow key | It can add your bonds or pay back for you, and nothing else | [The permission](agent.md), `pnpm keeper --demo` |
| A plan for mainnet | What a small run would cost, read only. Its <!-- figure:mainnet-steps -->27<!-- /figure --> steps were rehearsed on testnet on <!-- figure:mainnet-rehearsed -->27 December 2026<!-- /figure --> | [The plan](mainnet.md), `pnpm mainnet:plan` |

## What each check covers

| Command | Covers |
|---|---|
| `pnpm lint` | ESLint rules for the web app and TypeScript files |
| `pnpm typecheck` | Next.js route types and `tsc` |
| `pnpm test` | Pricing and vault rules of the mock data layer, component tests, and the arithmetic of the scripts (among it Blend's threshold and health factor, and that faucet claims stop at a refusal) |
| `pnpm build` | The production build |
| `pnpm judge` | The recorded evidence against itself, without a network ([above](#the-offline-check)) |
| `pnpm path:testnet` | The user path on the deployed vault and the rejections that must happen; that `config()` has `close_ltv_bps` 9200, and that `close` on a new position at the largest debt starts no clock; with `potosi-issuer`, also the agent permission, a freeze with a clawback and the exit-only mode, a part that fails since the admin needs [two signatures](running.md#what-stops-working). Run by hand |
| `pnpm keeper --demo` | The helper's rule with real testnet transactions: a top-up, a check that sends nothing and a capped top-up. Run by hand; [what it does not show](agent.md#what-the-demo-shows) |
| `pnpm x402:demo` | The paid price API on testnet: a 402, a paid call, balances, and each refusal against the running server. Run by hand; [what it does not show](x402.md#proven-and-not-proven) |
| `pnpm peg:check` | The price of PTSI in the testnet pool: exit 1 above 100 bps from 1. Run by hand |
| `pnpm markets:demo` | With real testnet transactions: swaps at the quote, a sale that breaks the peg and an arbitrage through `redeem` that restores it. Run by hand; [what it does not show](markets.md#what-this-shows-and-what-it-does-not) |
| `pnpm blend:demo` | With real testnet transactions on the Blend pool: PTSI supplied as collateral, USDC borrowed, a borrow over the limit refused (in simulation), repayment and withdrawal. Run by hand; [what it does not show](markets.md#what-this-shows-and-what-it-does-not-1) |
| `pnpm cctp` | USDC from Ethereum Sepolia to Stellar testnet with Circle's CCTP. Run by hand, needs a funded test wallet; [one transfer has run](cctp.md#what-is-proven-and-what-is-not) |
| `pnpm one-feed:rehearse` | On testnet, with contracts and accounts of its own: a bond with one price feed, the rules its price contract refuses, a loan up to 70%, and a close clock that a part of the debt stops. It uploads what this tree built, and says whether that is the code recorded for testnet. `--record` saves [the run](evidence/one-feed-rehearsal.txt). Run by hand |
| `pnpm mainnet:plan` | Reads mainnet and simulates the uploads of a small run there; signs and sends nothing. [What it cannot simulate](mainnet.md#what-was-simulated-and-what-was-estimated) |
| `pnpm mainnet:rehearse` | The list of that run on testnet, with its caps and a 2-of-3 admin, on contracts of its own. Run by hand |
| `pnpm test:e2e` | The browser smoke test at phone and desktop widths, in mock mode. It enters with a test account: **no automated test can sign in with Google**, whose page wants a person, so [signing in through Pollar](entry.md#signing-in-through-pollar) is tested with a stand-in in `pnpm test` and tried by hand |
| `pnpm test:contracts` | `cargo test` in `bond`, `price`, `ptsi`, `test-oracle`, `vault` and `desk`, with cargo alone (`scripts/check-contracts.sh --tests-only`) |
| `scripts/check-contracts.sh` | For the same six crates: `stellar contract build`, `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`. For `test-wasm`: format and clippy |
| `scripts/check-contracts.sh --long` | The same, plus `cargo test -- --ignored` where there are ignored tests, including two long runs of the vault: the invariants in 10,000 random sequences, and 3,000 without a price move in which nobody may become closable |
| `pnpm mutants` | That the tests of `price`, `vault`, `lib/potosi/pricing.ts` and `lib/potosi/mock/world.ts` fail when the code is changed. Run by hand; [what it does not show](#mutation-testing) |
| `pnpm coverage` | Which code of the contracts and of `lib/potosi` the tests run. Run by hand ([below](#coverage)) |
| `pnpm wasm:hashes` | That fresh builds of the contracts have the hashes recorded for testnet. Run by hand |
| `scripts/secret-scan.sh` | Tracked files: Stellar secret keys, private key blocks, and common token formats |
| `scripts/secret-scan.sh --self-test` | That each secret pattern matches a fabricated example |

The contract script stops at the first failure and names the crate and the step. The vault and the desk go last, because here their tests load the CLI builds of the other contracts. `--quick` is accepted and reserved; it skips nothing.

| Crate | Tests | Ignored, run by `--long` |
|---|---:|---:|
| `bond` | 28 | |
| `price` | 119 | |
| `ptsi` | 12 | |
| `test-oracle` | 3 | |
| `vault` | 351 | 2 |
| `desk` | 14 | |

## Mutation testing

A test that passes shows that the code does what the test asks. It does not show that the test would notice a mistake. Mutation testing asks that: a program makes one small change in the code, like `<` into `<=` or a function that does nothing, and runs the tests. If one fails, the change (the mutant) is caught. If all pass, either a test is missing or the change makes no difference.

```bash
pnpm mutants                  # all four, one after the other
pnpm mutants --only price     # or vault, or pricing, or world
pnpm mutants --jobs 2         # 4 at once if not given
pnpm mutants --only vault --shard 0/8   # one part of eight, for one machine; writes mutation-parts/
pnpm mutants --merge <folder>           # joins the parts into the record; runs nothing
```

<!-- figure:mutants-table -->

| Changed | With | Mutants | Do not compile | Caught | Missed | Timed out | Took | Run on |
|---|---|---:|---:|---:|---:|---:|---:|---|
| `price` contract | cargo-mutants 27.1.0 | 347 | 29 | 316 | 2 | 0 | 65 min | 2026-12-31 |
| `vault` contract | cargo-mutants 27.1.0 | 413 | 20 | 388 | 5 | 0 | 42 min, the longest of 8 parts | 2026-12-31 |
| `lib/potosi/pricing.ts` | mutation-ts.ts v24.23.0 | 237 | 0 | 223 | 14 | 0 | 2 min | 2026-12-31 |
| `lib/potosi/mock/world.ts` | mutation-ts.ts v24.23.0 | 702 | 0 | 662 | 33 | 7 | 30 min | 2026-12-31 |

<!-- /figure -->

The time of `price` is from one of GitHub's machines (Ubuntu 24.04), that of `vault` from eight of them, and the others are from an Apple silicon laptop, all with 4 mutants at a time on each. It needs several GB of disk for as long as it runs, and keeps none. Nothing in the working tree is changed except the record, [evidence/mutation.json](evidence/mutation.json): the contracts are changed in a temporary copy, and TypeScript in the memory of the test runner.

- **Contracts.** [cargo-mutants](https://mutants.rs) (`cargo install --locked cargo-mutants`), with its default changes, on every source file of `price` and `vault`. Their tests run the changed crate natively; the tests that load the compiled contract load the unchanged one, so those catch nothing here.
- **`lib/potosi/pricing.ts` and `lib/potosi/mock/world.ts`**, the app's copy of the money rules and the simulation. Our own [`scripts/lib/mutation-ts.ts`](../scripts/lib/mutation-ts.ts), about 100 lines on the TypeScript compiler that is already installed, with the same kinds of change plus rounding turned around. StrykerJS, the usual tool, would have added 27 packages, and what those need, for two files.
- **Two passes for the vault.** The first leaves out the two slowest property tests. The second runs every test on what the first did not catch. What some of the tests catch, all of them catch.
- **Parts.** A contract's mutants can be dealt out to several machines (`--shard`, of cargo-mutants). `--merge` writes the record only if every part is there, each mutant of `cargo mutants --list` has one result, and all parts ran the same source, tests and version of the tool. The record then says how many parts there were and on what machines.

What is left, each with its reason. The reasons are written by hand, and `pnpm judge` fails if one is missing or if a changed file, or a test that ran over it, is no longer the one that ran:

<!-- figure:mutants-survivors -->

| Place | Change | Why no test can see it, or why none does |
|---|---|---|
| `contracts/price/src/oracle.rs:88` | `` replace < with <= in insert_sorted `` | It only changes on which side of an equal price a price goes in. The list is the same. |
| `contracts/price/src/pricing.rs:212` | `` replace < with <= in nearer `` | Two readings at the same distance are both inside the band or both outside it, so either one gives the same answer. |
| `contracts/vault/src/agent.rs:86` | `` replace > with >= in spend `` | An amount of zero passes this check and is refused by the next one with the same error: `add_collateral` and `burn_debt` ask for more than zero too, and the whole call is undone. |
| `contracts/vault/src/external.rs:34` | `` delete match arm Ok(Ok(authorized)) in is_frozen `` | The last arm asks the bond the same question again and gets the same answer. It costs one more call and changes no result. |
| `contracts/vault/src/external.rs:36` | `` delete ! in is_frozen `` | This arm runs only after the bond failed to answer. The same question fails again and ends the call, so there is no answer to turn around. |
| `contracts/vault/src/freeze.rs:47` | `` replace > with >= in sync `` | With exactly zero bonds missing, `charge_position` takes the smaller of zero and the collateral, sees zero and returns without a change. |
| `contracts/vault/src/lib.rs:836` | `` replace > with >= in require_eligible `` | Without debt a position is never above the lowest share that can be redeemed from: `debt_above` compares zero with a number that is zero or more. It is refused with the same error. |
| `lib/potosi/pricing.ts:19` | `` replace <= with < in maxLtvBps `` | At exactly freshSecs the straight line has fallen by zero, so it gives the same limit. The contract refuses parameters in which the line has no length. |
| `lib/potosi/pricing.ts:21` | `` replace >= with > in maxLtvBps `` | At exactly agedSecs the straight line has fallen by the whole range, so it gives the same limit. |
| `lib/potosi/pricing.ts:61` | `` replace > with >= in tooFarFrom `` | When the two are equal, both ways of taking the distance give zero. |
| `lib/potosi/pricing.ts:79` | `` replace > with >= `` | When the two are equal, either one is the same price. |
| `lib/potosi/pricing.ts:103` | `` replace < with <= in floorPrice `` | When the two are equal, either one is the same value. |
| `lib/potosi/pricing.ts:131` | `` replace > with >= in classifyOracles `` | When the two are equal, both ways of taking the distance give zero. |
| `lib/potosi/pricing.ts:147` | `` replace < with <= in oracleMiddle `` | The engine's sort only asks whether the answer is below zero, and that does not change. Two equal prices can trade places without any effect. |
| `lib/potosi/pricing.ts:147` | `` replace condition a > b with false in oracleMiddle `` | The engine's sort only asks whether the answer is below zero, and that does not change. Two equal prices can trade places without any effect. |
| `lib/potosi/pricing.ts:147` | `` replace condition a > b with true in oracleMiddle `` | The engine's sort only asks whether the answer is below zero, and that does not change. Two equal prices can trade places without any effect. |
| `lib/potosi/pricing.ts:147` | `` replace > with < in oracleMiddle `` | The engine's sort only asks whether the answer is below zero, and that does not change. Two equal prices can trade places without any effect. |
| `lib/potosi/pricing.ts:147` | `` replace > with >= in oracleMiddle `` | The engine's sort only asks whether the answer is below zero, and that does not change. Two equal prices can trade places without any effect. |
| `lib/potosi/pricing.ts:156` | `` replace > with >= in near `` | When the two are equal, both ways of taking the distance give zero. |
| `lib/potosi/pricing.ts:167` | `` replace < with <= in mintPrice `` | When the two are equal, either one is the same price. |
| `lib/potosi/pricing.ts:176` | `` replace > with >= in redeemPrice `` | When the two are equal, either one is the same price. |
| `lib/potosi/mock/world.ts:75` | `` replace / with * `` (timed out) | The simulation starts past the last moment a Date can hold, so it has no weekday and the loop that looks for one does not end. |
| `lib/potosi/mock/world.ts:424` | `` replace condition target === null with false in execute `` | The same: nobody has a position under the name null, so it reads 0 there too, and the figure is only kept when there is a target. |
| `lib/potosi/mock/world.ts:481` | `` replace > with >= in limit `` | The limit is 0 there, so what can still be taken is 0 either way. |
| `lib/potosi/mock/world.ts:488` | `` replace > with >= in limit `` | When both are equal the difference is 0, which is also the other answer. |
| `lib/potosi/mock/world.ts:552` | `` replace condition kind === "interest" with true in lentState `` | The third argument is what a swap of XLM received, and only the swap reads it. |
| `lib/potosi/mock/world.ts:565` | `` replace condition amount < held.owed with true in lentState `` | An account's pool USDC is what it borrowed and has not given back, so it never has more to repay than it owes. Taking the amount as it is gives the same. |
| `lib/potosi/mock/world.ts:565` | `` replace < with <= in lentState `` | When both are equal either one is the same amount. |
| `lib/potosi/mock/world.ts:570` | `` replace < with <= in lentState `` | When both are equal either one is the same amount. |
| `lib/potosi/mock/world.ts:713` | `` replace + with * in advance `` (timed out) | The clock is asked to go to now times the seconds, and the loop over the days until then does not end in time. |
| `lib/potosi/mock/world.ts:716` | `` replace <= with > in advance `` (timed out) | The loop does not end. |
| `lib/potosi/mock/world.ts:722` | `` replace < with <= in advance `` | When both are equal either one is the same growth. |
| `lib/potosi/mock/world.ts:733` | `` replace / with * in advanceToWeekday `` (timed out) | The moment is past the last one a Date can hold, so it has no weekday and the loop that looks for one does not end. |
| `lib/potosi/mock/world.ts:733` | `` replace + with * in advanceToWeekday `` (timed out) | The moment is past the last one a Date can hold, so it has no weekday and the loop that looks for one does not end. |
| `lib/potosi/mock/world.ts:734` | `` replace <= with > in advanceToWeekday `` (timed out) | The loop does not end. |
| `lib/potosi/mock/world.ts:734` | `` replace * with / in advanceToWeekday `` (timed out) | The date moves a million times slower than the loop's days, so the loop needs millions of steps to reach the weekday and does not end in time. |
| `lib/potosi/mock/world.ts:845` | `` replace condition missing < draft.reserve with false in adminWriteOffLoss `` | coverShortfall runs right after and moves between the reserve and the shortfall until one of them is 0, so how the loss was split first does not matter. |
| `lib/potosi/mock/world.ts:845` | `` replace condition missing < draft.reserve with true in adminWriteOffLoss `` | coverShortfall runs right after and moves between the reserve and the shortfall until one of them is 0, so how the loss was split first does not matter. |
| `lib/potosi/mock/world.ts:845` | `` replace < with <= in adminWriteOffLoss `` | coverShortfall runs right after and moves between the reserve and the shortfall until one of them is 0, so how the loss was split first does not matter. |
| `lib/potosi/mock/world.ts:845` | `` replace < with > in adminWriteOffLoss `` | coverShortfall runs right after and moves between the reserve and the shortfall until one of them is 0, so how the loss was split first does not matter. |
| `lib/potosi/mock/world.ts:911` | `` replace > with >= in unbookedLoss `` | With nothing missing both sides give 0. |
| `lib/potosi/mock/world.ts:932` | `` replace < with <= in coverShortfall `` | When both are equal either one is the same amount. |
| `lib/potosi/mock/world.ts:971` | `` replace condition !isPotosiError(error) with false in readPrice `` | A guard for errors that are not the protocol's own. Nothing that this reads throws one. |
| `lib/potosi/mock/world.ts:983` | `` replace condition !isPotosiError(error) with false in priceOrError `` | A guard for errors that are not the protocol's own. Nothing that this reads throws one. |
| `lib/potosi/mock/world.ts:1044` | `` replace > with >= in upToDebt `` | When the two are equal, either one is the same amount. |
| `lib/potosi/mock/world.ts:1154` | `` replace < with <= in doRedeem `` | When both are equal either one is the same amount. |
| `lib/potosi/mock/world.ts:1163` | `` replace > with >= in doRedeem `` | A position without debt fails the comparisons after this one, so it is left out all the same. |
| `lib/potosi/mock/world.ts:1175` | `` replace condition position.debt === 0n with false in doRedeem `` | No test brings a reported loan to exactly zero with a swap. The report would stay on a loan that owes nothing, which no screen tells, and the next loan clears it. |
| `lib/potosi/mock/world.ts:1175` | `` replace condition position.debt === 0n with true in doRedeem `` | No test swaps against a loan that was reported. The simulation would then forget the report after a swap that takes only a part of the debt, and show more time than there is. The vault has its own tests. |
| `lib/potosi/mock/world.ts:1175` | `` replace === with !== in doRedeem `` | No test swaps against a loan that was reported. The simulation would then forget the report after a swap that takes only a part of the debt, and show more time than there is. The vault has its own tests. |
| `lib/potosi/mock/world.ts:1197` | `` replace > with >= in doSyncFreeze `` | With nothing missing the loss is 0, and a loss of 0 changes nothing. |
| `lib/potosi/mock/world.ts:1198` | `` replace < with <= in doSyncFreeze `` | When both are equal either one is the same loss. |
| `lib/potosi/mock/world.ts:1203` | `` replace < with <= in doSyncFreeze `` | With nothing in excess the amounts moved are 0. |
| `lib/potosi/mock/world.ts:1206` | `` replace condition excess < state.shortfall with false in doSyncFreeze `` | coverShortfall runs right after and moves between the reserve and the shortfall until one of them is 0, so how the excess was split first does not matter. |
| `lib/potosi/mock/world.ts:1206` | `` replace condition excess < state.shortfall with true in doSyncFreeze `` | coverShortfall runs right after and moves between the reserve and the shortfall until one of them is 0, so how the excess was split first does not matter. |
| `lib/potosi/mock/world.ts:1206` | `` replace < with <= in doSyncFreeze `` | coverShortfall runs right after and moves between the reserve and the shortfall until one of them is 0, so how the excess was split first does not matter. |
| `lib/potosi/mock/world.ts:1206` | `` replace < with > in doSyncFreeze `` | coverShortfall runs right after and moves between the reserve and the shortfall until one of them is 0, so how the excess was split first does not matter. |
| `lib/potosi/mock/world.ts:1213` | `` replace condition position.state === "frozen" with true in doSyncFreeze `` | A position is either active or frozen, and making an active one active changes nothing. |
| `lib/potosi/mock/world.ts:1350` | `` replace floor with ceil in applyOperation `` | The counter starts at 0, and a counter of 0 reads the same whatever day it is dated. |
| `lib/potosi/mock/world.ts:1350` | `` replace / with * in applyOperation `` | The counter starts at 0, and a counter of 0 reads the same whatever day it is dated. |
| `lib/potosi/mock/world.ts:1350` | `` replace / with % in applyOperation `` | The counter starts at 0, and a counter of 0 reads the same whatever day it is dated. |

<!-- /figure -->

What it does not show:

- **That the rules are right.** Tests and code can agree on a wrong rule.
- **Mistakes of other kinds.** Only small changes in one place are tried: not a check that was never written, two mistakes at once, or the wrong order of two calls.
- **`bond`, `ptsi`, `test-oracle` and what `lib/potosi` has besides `pricing.ts` and `mock/world.ts`**, which were not mutated.
- **The compiled contract.** The changes are tried natively, not in the Wasm that is deployed.
- **The same result every time, to the last mutant.** The property tests draw new random cases on each run, so one that only they catch could be missed in another run. A mutant that makes a loop endless counts as timed out, not as caught.
- **Why a mutant was caught.** Any failed test counts, also one that fails for a reason nobody foresaw. In TypeScript, a test that only ran out of time does not count, nor does a run that ended without a failed test: the mutant is timed out, runs again at the end with no other beside it, and that second outcome is the one recorded (`rerun` in the record). A slow machine once made changes that no test can see look caught. A run stops at its first failed test, and Vitest can then end without writing down which one failed; those tests run again to the end before the outcome is decided. For the contracts, cargo-mutants tells a run that took too long from one that failed, and `pnpm mutants` repeats those in the same way.

## Coverage

Which code the tests run at least once. Lower than 100% says that something is never tried; 100% says nothing about whether the result was checked, which is what the section above is for.

```bash
pnpm coverage                    # everything
pnpm coverage --only contracts   # needs cargo-llvm-cov and the component llvm-tools
pnpm coverage --only app         # lib/potosi, with Vitest's V8 provider
```

<!-- figure:coverage-table -->

| Measured | Lines | Functions | Regions | Branches | Run on |
|---|---:|---:|---:|---:|---|
| `price` contract | 97.9% (431 of 440) | 89.0% (73 of 82) | 98.5% (944 of 958) | not measured | 2026-12-31 |
| `vault` contract | 98.9% (1,108 of 1,120) | 92.4% (134 of 145) | 95.8% (2,342 of 2,443) | not measured | 2026-12-31 |
| `bond` contract | 99.3% (150 of 151) | 95.6% (22 of 23) | 99.6% (290 of 291) | not measured | 2026-12-31 |
| `ptsi` contract | 97.8% (45 of 46) | 87.5% (7 of 8) | 99.0% (104 of 105) | not measured | 2026-12-31 |
| `test-oracle` contract | 86.9% (20 of 23) | 57.1% (4 of 7) | 94.1% (48 of 51) | not measured | 2026-12-31 |
| `lib/potosi` | 88.0% (3,277 of 3,723) | 86.2% (1,003 of 1,163) | not measured | 86.3% (2,597 of 3,008) | 2026-12-31 |

<!-- /figure -->

- The contracts are measured with [cargo-llvm-cov](https://github.com/taiki-e/cargo-llvm-cov): `cargo install --locked cargo-llvm-cov`, then `rustup component add llvm-tools` in `contracts/`. A region is a piece of code without a jump inside. Branches of Rust need a nightly compiler, so they are not measured.
- `contracts/desk`, the stand-in that sells test bonds, is not measured: it is no part of the vault.
- In `price` and `vault` the lines that no test runs are the `#[contracttype]` marks above data types, which stand for code the SDK writes, and one line of the vault: `health()` when the sum of the books does not fit in 128 bits.
- `lib/potosi` is measured while the whole suite of `pnpm test` runs, screens included. What it leaves out is mostly code that talks to a network: `pnpm test:e2e:testnet`, `pnpm break-it` and `pnpm path:testnet` run parts of it, and are not counted.
- Test code is never counted. [evidence/coverage.json](evidence/coverage.json) has the counts of each file and the lines that no test runs.
- It takes about 4 minutes on the same laptop. The figures are of the date shown. `pnpm judge` fails if a file that was measured, or a test, has changed since.

## Property tests

Tests that check a statement on many random cases, instead of on examples. The table is made from the sources by `pnpm readme:figures`, and a test fails when it is out of date (`tests/unit/property-tests.test.ts`). A case of the sequence tests is a whole sequence of calls.

<!-- figure:property-tests -->

| File | Test | What it states | Cases |
|---|---|---|---:|
| `contracts/bond/src/test.rs` | `balances_match_supply` | Balances always add up to minted - burned - clawed back, and every operation succeeds exactly when a simple model says it should. | 64 |
| `contracts/desk/src/test.rs` | `no_purchase_gives_more_than_was_paid` | The desk never gives more bonds than the USDC it was paid is worth, and keeps less than the smallest part of a bond. | 300 |
| `contracts/price/src/test/accrual.rs` | `accrual_against_the_real_history` | Over the recorded history of USTRY, a real bond, the accrual price was above the next official value in 82 of 643 updates, by at most 1.816 basis points. | 643 |
| `contracts/price/src/test/bounds.rs` | `no_value_outside_a_bound_is_ever_in_force` | A set outside any bound is refused and never comes into force. | 512 |
| `contracts/price/src/test/delay.rs` | `no_sequence_of_calls_changes_a_rule_before_the_delay` | Whatever the admin and the reporter sign, in any order and at any time, the rules in force are the first ones or a set that was proposed at least five days before and neither cancelled nor replaced while it waited. | 256 |
| `contracts/price/src/test/memory.rs` | `a_bond_never_costs_less_than_it_was_worth_in_thirty_days` | Whatever the reporter signs and the oracles say: a bond never costs less than it was lent at, bought at or officially worth at any moment of the thirty days before, and is never settled for more than its lowest value. | 256 |
| `contracts/price/src/test/newest.rs` | `no_price_is_further_than_the_band_from_the_newest_reading` | Whatever the ages of the readings and however far the bond really moved between them, bonds are never bought for more than the newest reading plus the band, nor given for less than it minus the band. | 512 |
| `contracts/price/src/test/one_feed.rs` | `whatever_the_source_says_the_prices_stay_on_the_vaults_side` | Whatever the source answers, at any age of both numbers: a price comes only from a recent reading within 0.50%, lends at most the official value, charges at least it, and the limit is never above 70%. | 512 |
| `contracts/price/src/test/property.rs` | `mint_price_fails_cleanly_or_is_at_most_the_accrual_price` | Whatever the oracles answer, the mint price is above zero and at most the accrual price, or the call fails with a known error. | 512 |
| `contracts/price/src/test/property.rs` | `no_age_of_the_readings_lets_a_price_out_of_the_band` | Closeness to the official value is what protects, not freshness: with any age limit the bounds allow, and readings of any age, a price the contract gives is within the deviation limit of the accrual price, and so is the median behind it. | 512 |
| `contracts/price/src/test/property.rs` | `accrual_grows_with_time_and_stays_under_an_assumed_yield` | The accrual price never falls as time passes, and stays under a value that grows at an assumed 0.0001150 a day, faster than the contract's 0.0000800. | 512 |
| `contracts/price/src/test/property.rs` | `limit_stays_in_bounds_and_never_rises` | The mint limit never rises as the official value ages, and is either zero or between 80% and 90%. | 512 |
| `contracts/price/src/test/property.rs` | `normalizing_cuts_or_refuses_and_never_panics` | Whatever price and number of decimals an oracle reports, the price in 7 decimals is the reported one with the rest cut, or is refused because it does not fit. | 512 |
| `contracts/price/src/test/report_limits.rs` | `no_sequence_of_reports_moves_more_than_the_limit_in_24_hours` | Whatever a reporter tries, at any two moments up to 24 hours apart the values in force are within 1% of the earlier one. | 256 |
| `contracts/vault/src/test/agent.rs` | `no_sequence_of_agent_calls_harms_the_user` | Whatever the agent calls, the user's bonds only move into the user's own position, their PTSI only cancels their own debt, and no limit is passed. | 200 |
| `contracts/vault/src/test/close.rs` | `a_cleared_clock_is_never_one_that_close_would_start` | Repaying a part never takes away a clock that `close` would still need: whatever the market then says, inside the widest band there is, a position whose clock was cleared is not over the line. | 128 |
| `contracts/vault/src/test/february.rs` | `a_market_price_too_far_above_the_official_value_issues_nothing` | For any market price above the official value by more than the allowed distance, no new dollars are issued, whatever the amount and the way. | 128 |
| `contracts/vault/src/test/property.rs` | `nobody_becomes_closable_while_the_price_does_not_change` | While the price stays the same, no sequence of calls and no passing of time puts a position over the close line. | 200 |
| `contracts/vault/src/test/property.rs` | `nobody_becomes_closable_in_three_thousand_sequences_without_a_price_change` | The same as `nobody_becomes_closable_while_the_price_does_not_change`, for longer. | 3,000 (`--long`) |
| `contracts/vault/src/test/property.rs` | `invariants_hold_in_random_sequences` | After every call by users, issuer, admin and oracles, the six invariants of the vault hold and each result is the one an independent model predicts. | 500 |
| `contracts/vault/src/test/property.rs` | `invariants_hold_in_ten_thousand_random_sequences` | The same as `invariants_hold_in_random_sequences`, for longer. | 10,000 (`--long`) |
| `contracts/vault/src/test/report_limits.rs` | `no_sequence_of_reports_and_trades_takes_anything` | The reporter's key signs any values at any times, and its holder sells and redeems in between, also from a borrower. | 256 |
| `contracts/vault/src/test/report_limits.rs` | `no_sequence_takes_anything_in_thirty_days_even_with_every_source` | The same thief, with every source under control as well: for thirty days, nothing they sell and redeem in any order brings a bond more than they had. | 256 |
| `lib/potosi/__tests__/one-feed.test.ts` | take the vault's side of the two numbers, or no price | Whatever the only feed answers, a price needs it within 0.50%, and is then on the vault's side of both numbers. | 2,000 |
| `lib/potosi/__tests__/pricing.test.ts` | is never above a value that grows at the simulated yield, whatever the sources say | The mint price stays under a value that grows at the yield the simulation assumes, or the call fails with a known error. | 2,000 |
| `lib/potosi/__tests__/pricing.test.ts` | never pays out more value than came in, for any amount | Selling and redeeming never pay out more value than they take, and no fee is negative. | 2,000 |
| `lib/potosi/__tests__/world.test.ts` | holds after every step of 150 sequences of 60 random operations | After every operation the bonds held match the books, no bond or PTSI appears or is lost, and no loan passes its limit. | 150 |
| `lib/potosi/__tests__/world.test.ts` | keeps collateral + reserve == bonds held + shortfall + unbooked in 100 sequences | Whatever the issuer freezes, takes or returns, the books explain every bond that is held or missing. | 100 |
| `lib/potosi/exiting.test.ts` | is never cheaper than the normal way, whatever is reported and however long nobody reports | Whatever is reported, and however long nobody reports, a bond never costs less at the exit than at the normal redemption. | 300 |

<!-- /figure -->

The app's cases come from fixed seeds and are the same on each run. The contracts' are new each time.

## What CI runs

**GitHub runs it.** The repository is public, and the workflows are `ci.yml`, on a push to `main`, on pull requests, nightly and by hand, and [`reporter.yml`](../.github/workflows/reporter.yml), which refreshes testnet's prices, every hour and by hand. [`helper.yml`](../.github/workflows/helper.yml), the [hosted helper](agent.md#the-hosted-helper), was added later, twice an hour and by hand. What the [list of runs](https://github.com/aleregex/potosi/actions) showed on 2026-12-30:

- `CI` on a push to `main` [passed](https://github.com/aleregex/potosi/actions/runs/52806242997) with every job: the secret scan, the app on Node 22 and 24, the end-to-end tests, and the Contracts job, which ran the contract tests in a clean clone and then `scripts/check-contracts.sh`. That push changed the workflow file, which is one of the things that make the Contracts job run; on a push that changes no contract it says "contracts did not change: skipping".
- The long contract tests, started by hand, [passed](https://github.com/aleregex/potosi/actions/runs/52801621046). No nightly run of them had happened yet.
- `Price reporter`, started by hand, [passed](https://github.com/aleregex/potosi/actions/runs/52789846685). No scheduled run of it had passed.

Before that day the repository was private with no Actions minutes left, and jobs ended in seconds without starting: a red mark from then says nothing about the code. The results in the tables of this page and in [evidence/](evidence/) are from runs on a developer's computer, each with its date.

The workflow is `.github/workflows/ci.yml`. Pushes are run on `main` only, and a newer push replaces a run in progress. Branches are checked on the author's machine before they are merged.

| Job | When | Runs |
|---|---|---|
| App | push to `main`, pull request | on Node 22 and 24: install with the lockfile, lint, typecheck, test, build |
| End-to-end | push to `main`, pull request | on Node 24: Chromium install, `pnpm test:e2e` |
| Contracts | push to `main`, pull request, when `contracts/`, `scripts/check-contracts.sh` or the workflow changed | In a new clone, before the build cache and the `stellar` CLI: `cargo test` in `contracts/vault`, then every contract test. Then `scripts/check-contracts.sh` |
| Secret scan | push to `main`, pull request | the self-test, then the scan |
| Contracts, long tests | nightly, 03:17 UTC, or by hand | `scripts/check-contracts.sh --long`, then a summary on the run's page: random sequences passed and tests failed (`scripts/long-tests-summary.mjs`) |

GitHub runs scheduled workflows only from the default branch, sometimes late, and turns them off in a public repository after 60 days without activity. To start the long tests by hand: `gh workflow run ci.yml` or the **Run workflow** button, which runs only that job. The file has to be on the default branch first.

A red job does not block a merge by itself. To enforce it, the jobs have to be set as required status checks in the repository settings.

## Not covered yet

- The contract checks and the long tests have each passed once on GitHub on the current contracts, on 2026-12-30 ([above](#what-ci-runs)). No nightly run of the long tests has happened yet, so nothing says they pass night after night.
- There is no fuzzing across the whole system. Property tests run inside single crates.
- CI checks nothing against testnet or a deployed contract; `pnpm proof`, `pnpm break-it`, `pnpm keeper --demo`, `pnpm x402:demo`, `pnpm peg:check`, `pnpm markets:demo`, `pnpm blend:demo` and `pnpm cctp` are run by hand.
- The secret scan reads the current tracked files, not the git history, and only knows the formats listed above.
