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
- There is no `demo` or `proof` command.
- There is no fuzzing across the whole system. Property tests run inside single crates.
- Nothing is checked against testnet or a deployed contract.
- The secret scan reads the current tracked files, not the git history, and only knows the formats listed above.
