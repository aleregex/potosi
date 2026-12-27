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

The report is [evidence/clean-clone.md](evidence/clean-clone.md): each command with its exit code, time and last lines, and what was skipped and why. The script exits 1 if a step failed. Playwright's browsers and Cargo's downloaded crates are reused from the machine.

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

The testnet path is skipped, with the reason, when something it needs is missing. The test oracle readings expire after 2 hours and only the project's price reporter (`scripts/report-nav.ts`) can refresh them, so the path runs only while that reporter has run recently.

The exit status is 0 when the app answered and the testnet path ran or was skipped, 1 when a testnet step or the app failed, and 2 for wrong arguments. `--fresh` is not implemented: new contracts need the admin identities and the deploy scripts. `POTOSI_RPC_URL` replaces the RPC address the preflight probes, to rehearse an outage; the transactions always use the CLI's testnet network.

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

**The front page.** `readme-figures` runs `pnpm readme:figures --check`: it fails when a number between markers in `README.md` or `docs/market.md` is not what its source says, when a relative link there or in `docs/running.md` is broken, or when tests were added or removed since they were last counted. `pnpm readme:figures` fills the numbers in; `pnpm readme:figures --update` runs the app's and the contracts' tests first and records how many passed. `market-figure` measures the USTRY figure again ([market.md](market.md)). The `live-*` and `issuer-*` claims open a public web page and look for the words quoted from it, with `scripts/check-page.ts`.

Claims are added only after they have been seen to pass. A testnet reset removes the transactions and contracts, so after one `pnpm proof` fails until the contracts are redeployed and the file is updated. The same applies after a new run of a deploy script if the claims are moved to the new instances.

## The offline check

```bash
pnpm judge          # no network: one line per check, then a table
pnpm judge --live   # the same, then the evidence against testnet over HTTPS
pnpm judge --json   # results as JSON; works with --live too
```

[`scripts/judge.ts`](../scripts/judge.ts) needs Node and the installed packages: no Rust, no `stellar` CLI, no wallet, no key. It exits 0 only if every check passes. Without `--live` it makes no request: a test runs it with every way out of the process replaced by one that ends it.

| Check | Reads | Passes when |
|---|---|---|
| Recorded loan | `docs/evidence/judge-loan.json` | The six signed transactions decode to the loan the README describes, on the contracts of `deployments/testnet.json` ([below](#the-recorded-loan)) |
| Price rule on real history | `docs/evidence/accrual-history.json` | The rule, run again over every value, gives the gaps of `README.md`, `docs/accrual.md` and its chart |
| February replay | `docs/evidence/february-2026.json` | `replayFebruary()`, the code the app runs, gives the recorded figures |
| Contract fingerprints | `deployments/wasm/*.wasm` | Each file has the SHA-256 of `deployments/testnet.json` (for the stand-in oracles, of `docs/claims.json`) |
| Market figures, README figures | The files each figure comes from | Every figure between markers in `README.md` and `docs/market.md` is what its source gives. For the README's, also: no test was added since the last count |
| README local links | The files linked | Each file and heading exists. Also in `JUDGE.md`, `docs/market.md`, `docs/running.md` and `docs/several-bonds.md` |
| Claims and their answers | `docs/claims.json`, `docs/evidence/claims-observed.json` | Every claim has a kind `pnpm proof` knows and a recorded answer to that same claim, and the answer supports it |

With `--live`, over HTTPS and still without the `stellar` CLI:

| Check | Passes when |
|---|---|
| Loan on the network | Horizon returns the recorded envelopes, results and ledgers. While the RPC has the transactions, about 7 days, the metadata agrees too, apart from the order of the ledger entries changed and the time each node took, which differ between nodes |
| Code on the network | Each deployed contract runs the recorded hash, and the code under it is the committed file, byte for byte |
| Claims on the network | Every `tx`, `wasm` and `view` claim holds now. `command` claims start local programs, so only `pnpm proof` runs them |
| README links, live proof page | Every address and transaction linked to the explorer exists on testnet. The page is fetched from the site that the `live-site` claim names |

If testnet does not answer, `--live` fails and says that the network is the problem. `POTOSI_HORIZON_URL`, `POTOSI_RPC_URL` and `POTOSI_SITE_URL` replace the addresses.

**What the fingerprints show.** Without Rust nothing can be built, so the compiled code testnet runs is committed (95 KB in five files) and hashed. That shows which code is deployed, not that the source gives it: `pnpm wasm:hashes` builds the source and compares. `pnpm record:wasm` saves the files again after a redeploy, and only if their hash is the recorded one.

**Renewing the answers.** `pnpm proof --record` saves what it saw for each claim, with the date; `--only <id>` replaces one answer. A claim that is added or edited needs it, or `pnpm judge` fails and names the claim.

### The recorded loan

`pnpm record:judge-loan` made it on 2026-12-27 with a new account whose key was never written down: 1,000 test bonds from the faucet, set aside, 500 PTSI out, 500 more refused, 500 back, bonds out.

**The refused request is a real transaction**, kept by testnet as failed: [`09b1d3d3…`](https://stellar.expert/explorer/testnet/tx/09b1d3d37b1d671a23e94470c0621f7e3ed15f5411eaf565a55d60bab80962ef). A client normally stops when the dry run refuses, so nothing is sent. The script makes the dry run of a request for 1 PTSI, which is allowed, and sends the request for 500 with that footprint and fee. The vault refused it with `AboveLimit` (4), and the ledger keeps the transaction as failed.

What ties the file to the network, without asking it:

- Each hash is computed again from the envelope, and the signature is checked with the account's key.
- A successful result holds the SHA-256 of the return value and the contract events, so the amounts moved are the ones the network hashed.
- The error code, and the price and limit used, are in the node's diagnostic events. Those are under no hash: the failed result itself only says that the call was trapped. `--live` compares them while the RPC has them.
- The file's own SHA-256 shows an accidental change. It proves nothing about who wrote the file.

## Break It on testnet

```bash
pnpm break-it              # the five attacks, needs the potosi-issuer identity
pnpm break-it --no-admin   # the three that need no identity
pnpm break-it --record     # all five, then save the run that the app shows when testnet fails
```

These are the attacks against the shared contracts. The app runs them live too, on [contracts each visitor creates](break-it.md#live-on-testnet).

[`scripts/break-it.ts`](../scripts/break-it.ts) runs the attacks of the app's Break It screen against the contracts in `deployments/testnet.json`. Each attack creates its own accounts, funded by Friendbot and kept in a temporary CLI config directory that is deleted on exit. It needs the `stellar` CLI, a network and a price: if the test oracle readings are older than 2 hours it stops and says to run `node scripts/report-nav.ts --once`.

| Attack | What is tried | Passes when | How it is seen |
|---|---|---|---|
| `over-mint` | Mint one unit above the limit computed from `mint_price` and `max_ltv_bps` | `AboveLimit` (4), and a mint just under the limit succeeds | Simulation, then one real mint |
| `lying-oracle` | The Reflector stand-in reports 5% above the others, then a mint of what that price would allow | The reading is outside the 5% range, `oracle_median` is the same, `mint_price` moves by no more than the accrual of the seconds elapsed, `AboveLimit` (4) | Real `set_price` transactions, then simulation |
| `frozen-collateral` | The bond issuer freezes a holder, who then mints and withdraws | `PositionFrozen` (8) for both, and `repay` works | Real freeze and repay, rejections in simulation |
| `thieving-agent` | The agent mints, withdraws and pays for the owner, exceeds its limit, acts on another user | Three transactions fail on chain with an authorization error, then `AgentLimitExceeded` (15) and `NotAuthorized` (1); balances, positions, allowance and counters are unchanged | Real failed transactions, then simulation |
| `weekend` | Mint above the limit left by the age of the official value | The contract's limit follows the schedule of [price.md](price.md), `AboveLimit` (4) | Simulation |

A rejection with a contract error is seen in simulation: the CLI does not submit a call that fails, so it has no transaction hash.

The exit status is 0 only if every attack that ran was rejected for the expected reason and, afterwards, the vault has no shortfall, is not frozen or in exit-only mode, and the three stand-in oracles are counted again. Without the `potosi-issuer` identity, `lying-oracle` and `frozen-collateral` are reported as skipped and the exit status is 1, unless `--no-admin` was passed.

What it does not show:

- **The weekend itself.** A network's clock cannot be moved, so the run uses the age the official value really has. The 42-hour case is covered by the contract tests `the_age_of_the_data_drives_the_limit` (vault) and `limit_at_42_h` (price), and by the simulated screen. That a weekend closes nobody is covered by `a_weekend_closes_nobody` and `nobody_becomes_closable_while_the_price_does_not_change` (vault).
- **Other lies.** Only the lowest stand-in lies. Dropping it leaves the median where it was; if the middle or highest one lied, the median would step down by the stand-ins' own spread.
- **Who counted.** The price contract does not report which readings it used. The table applies its documented rule; the unchanged `oracle_median` is what the contract itself answers.

The lying oracle writes to the shared stand-in for the few seconds the reads take, and writes the honest reading back, also when the attack fails. If the process is killed meanwhile, `node scripts/report-nav.ts --once` restores it.

## What each check covers

| Command | Covers |
|---|---|
| `pnpm lint` | ESLint rules for the web app and TypeScript files |
| `pnpm typecheck` | Next.js route types and `tsc` |
| `pnpm test` | Pricing and vault rules of the mock data layer, component tests, and the arithmetic of the scripts (among it Blend's threshold and health factor, and that faucet claims stop at a refusal) |
| `pnpm build` | The production build |
| `pnpm judge` | The recorded evidence against itself, without a network ([above](#the-offline-check)) |
| `pnpm path:testnet` | The user path on the deployed vault and the rejections that must happen; that `config()` has `close_ltv_bps` 9200, and that `close` on a new position at the largest debt starts no clock; with `potosi-issuer`, also the agent permission, a freeze with a clawback and the exit-only mode. Run by hand |
| `pnpm keeper --demo` | The helper's rule with real testnet transactions: a top-up, a check that sends nothing and a capped top-up. Run by hand; [what it does not show](agent.md#what-the-demo-shows) |
| `pnpm x402:demo` | The paid price API on testnet: a 402, a paid call, balances, and each refusal against the running server. Run by hand; [what it does not show](x402.md#proven-and-not-proven) |
| `pnpm peg:check` | The price of PTSI in the testnet pool: exit 1 above 100 bps from 1. Run by hand |
| `pnpm markets:demo` | With real testnet transactions: swaps at the quote, a sale that breaks the peg and an arbitrage through `redeem` that restores it. Run by hand; [what it does not show](markets.md#what-this-shows-and-what-it-does-not) |
| `pnpm blend:demo` | With real testnet transactions on the Blend pool: PTSI supplied as collateral, USDC borrowed, a borrow over the limit refused (in simulation), repayment and withdrawal. Run by hand; [what it does not show](markets.md#what-this-shows-and-what-it-does-not-1) |
| `pnpm cctp` | USDC from Ethereum Sepolia to Stellar testnet with Circle's CCTP. Run by hand, needs a funded test wallet; [one transfer has run](cctp.md#what-is-proven-and-what-is-not) |
| `pnpm mainnet:plan` | Reads mainnet and simulates the uploads of a small run there; signs and sends nothing. [What it cannot simulate](mainnet.md#what-was-simulated-and-what-was-estimated) |
| `pnpm mainnet:rehearse` | The list of that run on testnet, with its caps and a 2-of-3 admin, on contracts of its own. Run by hand |
| `pnpm test:e2e` | The browser smoke test at phone and desktop widths, in mock mode |
| `pnpm test:contracts` | `cargo test` in `bond`, `price`, `ptsi`, `test-oracle` and `vault`, with cargo alone (`scripts/check-contracts.sh --tests-only`) |
| `scripts/check-contracts.sh` | For the same five crates: `stellar contract build`, `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`. For `test-wasm`: format and clippy |
| `scripts/check-contracts.sh --long` | The same, plus `cargo test -- --ignored` where there are ignored tests, including two long runs of the vault: the invariants in 10,000 random sequences, and 3,000 without a price move in which nobody may become closable |
| `pnpm wasm:hashes` | That fresh builds of the contracts have the hashes recorded for testnet. Run by hand |
| `scripts/secret-scan.sh` | Tracked files: Stellar secret keys, private key blocks, and common token formats |
| `scripts/secret-scan.sh --self-test` | That each secret pattern matches a fabricated example |

The contract script stops at the first failure and names the crate and the step. The vault goes last, because here its tests load the CLI builds of the other contracts. `--quick` is accepted and reserved; it skips nothing.

| Crate | Tests | Ignored, run by `--long` |
|---|---:|---:|
| `bond` | 28 | |
| `price` | 116 | |
| `ptsi` | 12 | |
| `test-oracle` | 3 | |
| `vault` | 339 | 2 |

## What CI runs

The workflow is `.github/workflows/ci.yml`. It runs on `main` only, and a newer push replaces a run in progress: a private repository pays for each minute. Branches are checked on the author's machine before they are merged.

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

- The nightly job had not run on GitHub by 2026-12-24: the workflow was first pushed after that day's 03:17 UTC.
- There is no fuzzing across the whole system. Property tests run inside single crates.
- CI checks nothing against testnet or a deployed contract; `pnpm proof`, `pnpm break-it`, `pnpm keeper --demo`, `pnpm x402:demo`, `pnpm peg:check`, `pnpm markets:demo`, `pnpm blend:demo` and `pnpm cctp` are run by hand.
- The secret scan reads the current tracked files, not the git history, and only knows the formats listed above.
