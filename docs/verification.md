# Verification

Merge a change only when every check below is green.

## Run it locally

```bash
pnpm install --frozen-lockfile
pnpm exec playwright install chromium   # once per machine
pnpm verify                             # app: lint, typecheck, tests, build, end-to-end
pnpm check:contracts                    # every contract check
pnpm check:secrets                      # secret scan
```

The contract checks need Rust with the `wasm32v1-none` target, `rustfmt`, `clippy` and the `stellar` CLI. CI uses Rust 1.99.1 and stellar CLI 26.1.0.

## One-command demo

```bash
pnpm demo                  # preflight, build, testnet path, then serve the app until Ctrl+C
pnpm demo --check          # the same, but check the home page, stop the server and exit
pnpm demo --no-testnet     # only the app
pnpm demo --mode testnet   # build with NEXT_PUBLIC_POTOSI_MODE=testnet (default mock)
```

1. **Preflight.** Node 24 or later and pnpm are required. The `stellar` CLI, the testnet RPC, Friendbot and Horizon are needed only for the testnet path; each network probe waits 10 seconds.
2. **Build.** `pnpm install --frozen-lockfile` if `node_modules` is missing, then `pnpm build`.
3. **Testnet path.** [`scripts/run-path.ts`](../scripts/run-path.ts) against the contracts in `deployments/testnet.json`, with an explorer link per transaction. The CLI gets an empty temporary config directory: the three accounts are new, funded by Friendbot and deleted with the directory, and your own identities are not used.
4. **App.** The production server, on port 3000 or the next free one.

The testnet path is skipped, with the reason, when something it needs is missing. The test oracle readings expire after 2 hours and only the project's price reporter (`scripts/report-nav.ts`) can refresh them, so the path runs only while that reporter has run recently.

The exit status is 0 when the app answered and the testnet path ran or was skipped, 1 when a testnet step or the app failed, and 2 for wrong arguments. `--fresh` is not implemented: new contracts need the admin identities and the deploy scripts. `POTOSI_RPC_URL` replaces the RPC address the preflight probes, to rehearse an outage; the transactions always use the CLI's testnet network.

## Proof against testnet

```bash
pnpm proof                               # every claim
pnpm proof --only price-wasm             # one claim
pnpm proof --json                        # results as JSON
node scripts/proof.ts --claims <file>    # another claims file
```

`pnpm proof` reads [claims.json](claims.json), checks each claim and prints a table with an explorer link per claim. It exits 0 only if every claim passes, 1 if any fails and 2 if the arguments or the file are wrong. It needs the `stellar` CLI and a network. It needs no key and no funded account.

| Kind | Passes when |
|---|---|
| `tx` | Horizon (`GET /transactions/{hash}`) has the transaction and its `successful` value is the expected one. Recorded failed attempts expect `false`. |
| `wasm` | `stellar contract info hash` for the contract gives the expected SHA-256. |
| `view` | A simulated call returns a value that meets `equals`, `atLeast`, `atMost` or `oneOf`. `field` picks one field of the result. |
| `command` | The local command exits 0 within `timeoutSecs`. It is run without a shell. |

Nothing is signed or sent. Calls use `--send=no`, the source account is a public key, and the CLI gets an empty temporary config directory, so it has no identity to sign with. A `command` claim runs a local program, so only run a claims file you trust.

Each network call has 10 seconds and one retry. If testnet does not answer, the claim fails and says so. `POTOSI_HORIZON_URL` and `POTOSI_RPC_URL` replace the endpoints, to rehearse an outage.

Claims are added only after they have been seen to pass. A testnet reset removes the transactions and contracts, so after one `pnpm proof` fails until the contracts are redeployed and the file is updated. The same applies after a new run of a deploy script if the claims are moved to the new instances.

## What each check covers

| Command | Covers |
|---|---|
| `pnpm lint` | ESLint rules for the web app and TypeScript files |
| `pnpm typecheck` | Next.js route types and `tsc` |
| `pnpm test` | Pricing and vault rules of the mock data layer, and component tests |
| `pnpm build` | The production build |
| `pnpm test:e2e` | The browser smoke test at phone and desktop widths, in mock mode |
| `scripts/check-contracts.sh` | For `bond`, `price`, `ptsi`, `test-oracle` and `vault`: `stellar contract build`, `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test` |
| `scripts/check-contracts.sh --long` | The same, plus `cargo test -- --ignored` where there are ignored tests, including the 10,000-sequence invariant run of the vault |
| `scripts/secret-scan.sh` | Tracked files: Stellar secret keys, private key blocks, and common token formats |
| `scripts/secret-scan.sh --self-test` | That each secret pattern matches a fabricated example |

The contract script stops at the first failure and names the crate and the step. The order of the crates matters: the vault's tests load the compiled bond, price and PTSI contracts. `--quick` is accepted and reserved; it skips nothing.

## What CI runs

The workflow is `.github/workflows/ci.yml`.

| Job | When | Runs |
|---|---|---|
| App | push, pull request | install with the lockfile, lint, typecheck, test, build |
| End-to-end | push, pull request | Chromium install, `pnpm test:e2e` |
| Contracts | push, pull request | `scripts/check-contracts.sh` |
| Secret scan | push, pull request | the self-test, then the scan |
| Contracts, long tests | nightly, 03:17 UTC | `scripts/check-contracts.sh --long` |

GitHub runs scheduled workflows only from the default branch.

A red job does not block a merge by itself. To enforce it, the jobs have to be set as required status checks in the repository settings.

## Not covered yet

- CI has not run on GitHub yet.
- There is no fuzzing across the whole system. Property tests run inside single crates.
- CI checks nothing against testnet or a deployed contract; `pnpm proof` is run by hand.
- The secret scan reads the current tracked files, not the git history, and only knows the formats listed above.
