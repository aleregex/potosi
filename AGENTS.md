<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Potosí

Potosí issues a digital dollar (PTSI) against tokenized Treasury bonds on Stellar. This repository root is the Next.js app; contracts, services and scripts live beside it.

### Layout

| Path | What is there |
|---|---|
| `app/` | Web app (App Router). Shared UI in `app/ui/`, one folder per screen. |
| `lib/potosi/` | Data layer: `PotosiClient` interface, `MockClient`, pricing rules, error codes. |
| `contracts/` | Soroban contracts: `bond`, `price`, `ptsi`, `vault`, and two stand-ins for testnet: `test-oracle` (a price feed) and `desk` (sells test bonds for test USDC). |
| `services/`, `scripts/` | Off-chain services (`services/sponsor`, the fee sponsor; `services/prices`, the app's own price refresh) and command-line tools. |
| `tests/e2e/` | Playwright end-to-end tests. `tests/render.tsx` is the component-test helper. |
| `docs/` | Public documentation. `docs/running.md` is the manual; `README.md` is generated from `docs/templates/README.template.md`: change the template, never `README.md`, and never type a number. |

### Commands (pnpm only)

```bash
pnpm install          # dependencies
pnpm dev              # run the demo at http://localhost:3000 (mock mode, no keys needed)
pnpm demo             # build, run the path on testnet with throwaway accounts, then serve the app (--check, --no-testnet; exits 1 if the testnet part did not run)
pnpm lint             # ESLint
pnpm typecheck        # next typegen + tsc
pnpm test             # Vitest: unit and component tests
pnpm build            # production build, then fails if the output holds a secret key
pnpm test:e2e         # Playwright at phone and desktop widths (builds and starts the app itself)
pnpm test:e2e:testnet # the same suite with real transactions on Stellar testnet (slow), plus passkey accounts
pnpm test:e2e:site    # only the one-tap test, against a deployed site: E2E_SITE=https://…; pnpm record:site-run records it (docs/running.md)
pnpm sponsor          # pays the fees of passkey accounts on testnet; needs POTOSI_SPONSOR_SECRET (docs/entry.md)
pnpm verify           # all of the above, in order
pnpm rehearse         # clone into a temporary directory and run the commands of docs/running.md there (docs/verification.md)
pnpm judge            # recheck the recorded evidence with Node and pnpm alone, no network and no test run (--tests runs the app's, --live, --json; JUDGE.md)
pnpm testers:add      # name somebody who tried it and agreed, after checking their loan on testnet (--issue <n>, --name --account, --check; docs/running.md)
pnpm reviews:add      # record a review from outside from its issue, and the state of each finding (--source <issue> --name --relation, --set <id>=<state>, --check, --dry-run; docs/running.md)
pnpm record:judge-loan # make the loan pnpm judge decodes, on testnet with a throwaway account
pnpm record:wasm      # save the code testnet runs in deployments/wasm; after a redeploy
pnpm one-feed:rehearse # testnet: a bond with one price feed and the end of S-2, on contracts of its own built from this tree (--record; docs/release.md)
pnpm release:rehearse # testnet: the deployed release on contracts of its own, a loan and both attacks (--record; docs/release.md)
pnpm proof            # check docs/claims.json against testnet (needs the stellar CLI and a network; --record saves the answers for pnpm judge)
pnpm accrual          # the accrual rule against USTRY's real history, read from mainnet (--offline, --latest; docs/accrual.md)
pnpm freshness        # how often USTRY's real price sources were recent enough, for each age limit (--offline; docs/freshness.md)
pnpm february         # the attack of 22 February 2026 against its public sources, then replayed (--offline; docs/february.md)
pnpm market:figure    # how much USTRY is on Stellar mainnet and in pools, read only (--check, --update, --selling; docs/market.md)
pnpm market:assets    # every tokenized Treasury found on Stellar mainnet, and all networks; read only (--check, --recheck <n>; docs/market.md)
pnpm market:round-trips # who sold a tokenized Treasury for dollars on mainnet and bought it back within days; read only, hours (--offline, --check, --update, --cache <folder>; docs/market.md)
pnpm test:snippet     # the wallet button of docs/market.md, with real testnet transactions
pnpm mainnet:plan     # what a small mainnet run would cost, step by step; read only, cannot sign (docs/mainnet.md)
pnpm mainnet:rehearse # the same list on testnet with throwaway accounts (--record saves it)
pnpm readme:figures   # write README.md from its template in docs/templates, with the numbers of the records (--check; --update runs the tests and counts them; --site after a deployment)
pnpm readme:shots     # take the pictures of README.md again, from the simulated app; needs Chromium and ffmpeg (docs/img)
pnpm prices:rehearse  # testnet: the app refreshes old prices by itself, on throwaway contracts (create, age, run; docs/running.md)
pnpm desk:deploy      # testnet: the desk that sells test bonds for test USDC; only checks without --send, which fails while the admin needs two signatures (docs/running.md)
pnpm desk:rehearse    # the same on throwaway contracts, then a purchase and every refusal (--dir <folder>)
pnpm cctp status      # USDC from Sepolia to Stellar testnet: status, send, resume (needs cast; docs/cctp.md)
pnpm x402:api         # the paid price API and its facilitator on testnet (docs/x402.md)
pnpm x402:call        # pay for one call of it (--identity <name> or --throwaway)
pnpm x402:demo        # self-contained testnet proof of the paid API, with throwaway accounts
pnpm markets:setup    # the PTSI/USDC pool on Soroswap and the Blend lending pool; sends nothing when set up
pnpm peg:check        # price of PTSI in that pool; exit 1 above 100 bps from 1 (--json)
pnpm markets:demo     # testnet: a price drop and the arbitrage that undoes it (docs/markets.md)
pnpm blend:demo       # testnet: supply, borrow, a refused over-borrow, repay, withdraw on Blend
pnpm client:pack      # build the npm tarball of lib/potosi into dist-client/; publishes nothing (docs/running.md)
pnpm client:check     # install that tarball in an empty project and use it (--testnet also reads the vault)
pnpm builders:add --repo <url> --name <n>  # record a public repository that imports the package (--check; docs/running.md)
pnpm break-it         # five of the six Break It attacks as real testnet transactions, all but the February replay. Use --no-admin, which runs three: the admin needs two signatures (docs/running.md)
pnpm record:loan      # save the last complete testnet loan, which /proof shows when testnet does not answer; read only
pnpm keeper --demo    # the helper's rule on testnet (--user, --helper for a real grant)
pnpm helper           # testnet: one round of the hosted helper, for everybody who named it; needs its key in the CLI, and does nothing while no address is recorded (--out <file>; docs/running.md)
pnpm helper:record    # the first action that the hosted helper sent on a schedule; only reads (--run <url>, --whose owner|<who>; docs/running.md)
pnpm admin:signers    # testnet: who signs for the admin, the commands for 2 of 3 and to undo it, --check (exits 0: it needs 2 of 3) and --record; only reads (docs/running.md)
pnpm paid:record      # the record that one person paid another in PTSI, who swapped it; only reads (--payer, --payee; docs/markets.md)
pnpm paid:swap        # the payee's swap of PTSI for test USDC (--identity <name> --amount <ptsi>)
pnpm paid:rehearse    # the same path with two throwaway testnet accounts; needs the stellar CLI and a fresh price
pnpm real-run:record  # the record of a loan made with a real wallet extension or passkey, or through Pollar; only reads (docs/running.md)
```

The first `pnpm test:e2e` on a machine needs `pnpm exec playwright install chromium`.

#### Contracts

```bash
pnpm test:contracts                   # every contract test; several minutes when nothing is compiled; needs only rustup (or `cargo test` in any crate folder)
pnpm check:contracts                  # build, fmt, clippy and tests for every crate
scripts/check-contracts.sh --long     # also the ignored long tests (10,000 sequences)
pnpm wasm:hashes                      # build every contract and compare it with the hash recorded for testnet
pnpm check:secrets                    # secret scan of tracked files
pnpm mutants                          # do the tests notice changes in price, vault, pricing.ts and mock/world.ts? slow; needs cargo-mutants (docs/verification.md)
pnpm coverage                         # which code the tests run; needs cargo-llvm-cov and llvm-tools (--only app does not)
```

`contracts/rust-toolchain.toml` makes rustup install the Rust version, the `wasm32v1-none` target, `rustfmt` and `clippy` on first use. `pnpm check:contracts` also needs the `stellar` CLI. Compiled contracts used in tests come from `contracts/test-wasm`, which builds them by itself. What each check covers is in [docs/verification.md](docs/verification.md).

### Exact commands and what each should print

The last lines on success, copied from runs on 2026-12-24 (macOS arm64, Node 24.23.0, pnpm 10.23.0); `pnpm install`, `pnpm dev`, `pnpm judge` and `pnpm accrual --offline` were run again, with the same versions, on 2026-12-30. `N` stands for a count that changes: the command itself reports the current one. Times change too. Each exits 0.

| Command | Needs | Ends with |
|---|---|---|
| `pnpm install` | network the first time | `Done in 3s using pnpm v10.23.0` |
| `pnpm dev` | | `✓ Ready in 299ms`, after `- Local: http://localhost:3000`. More lines may follow. It runs until Ctrl+C |
| `pnpm test` | | `Test Files  N passed (N)` and `Tests  N passed (N)`, then the duration and a tip about the test environment. No `failed` |
| `pnpm test:contracts` | rustup | `All contract tests passed.`, then one line per crate, like `bond: ok, 28 tests passed, 0 ignored` |
| `pnpm test:e2e` | Chromium, see above | `N skipped` and `N passed`, with no `failed`. The skipped ones need testnet (`pnpm test:e2e:testnet`), or ask for a page without a browser and run once, not at both widths |
| `pnpm judge` | | A table with four rows, `working product` to `code quality`, after `N of N checks passed`, a line saying what was not run and one saying that these are checks and not a verdict. If tests or claims changed since they were recorded it exits 1 and says which command to run |
| `pnpm judge --live` | network | The same table, after more checks |
| `pnpm proof` | `stellar` CLI, network | `N of N claims passed`, with both numbers equal. The claims are in `docs/claims.json` |
| `pnpm demo --check --no-testnet` | | The summary below |
| `pnpm accrual --offline` | | `any length at most 2.254 bps` and `OK` |
| `pnpm break-it --no-admin` | `stellar` CLI, network, oracle readings under 12 hours old | The summary below |
| `pnpm rehearse` | Node 22 and 24 under nvm; optional: rustup, `stellar` CLI, network | `rehearse: N passed, 0 failed; report in …/docs/evidence/clean-clone.md`. It rewrites that file; `--out <file>` writes elsewhere |
| `pnpm wasm:hashes` | rustup, `stellar` CLI 26.1.0, macOS on arm64 | `All 5 recorded Wasm hashes were reproduced.` The hashes are [listed here](docs/security.md#reproducible-builds). On Linux it exits 1 and names `vault` |

`pnpm demo --check --no-testnet`:

```text
### Web app
The home page answers with HTTP 200 at http://localhost:3000

### Summary
build       ran (mock mode)
testnet     skipped: --no-testnet
web app     started, checked and stopped
total time  7 s
```

`pnpm break-it --no-admin`. It sends real testnet transactions, from accounts it creates:

```text
  over-mint          rejected  as expected
  lying-oracle       skipped   needs the issuer identity
  frozen-collateral  skipped   needs the issuer identity
  thieving-agent     rejected  as expected
  weekend            rejected  as expected

Every attack run was rejected as expected.
```

What the contracts do not defend against, and the open findings, are in [docs/security.md](docs/security.md).

### Reviewing from outside

| | |
|---|---|
| Where to start | [docs/security.md](docs/security.md): who can do what, what is accepted, and the findings already open. Then `contracts/vault/src` and `contracts/price/src` |
| Commands | `pnpm judge`, `pnpm test`, `pnpm test:contracts`, as above. None needs a key |
| Where a finding is filed | A plain issue titled `Outside review: <name>`, with the parts Scope, About me and Findings, and a `###` heading per finding ([what the issue has to say](docs/running.md#recording-a-review-from-outside)) |
| Where its state is | [docs/review-status.md](docs/review-status.md), with the command that checks each answer |

### Rules

- All code is written from scratch. Official libraries are normal dependencies.
- Code, comments and docs are in English.
- No secrets in tracked files. Configuration goes in `.env` (see `.env.example`).
- Never invent a contract address, package name or SDK function. Look it up in the official docs.
- No script sends a transaction to mainnet or takes a mainnet key. Mainnet is only read and simulated (`docs/mainnet.md`).
- A change is done only when `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` pass.
- Money rules live in `lib/potosi/pricing.ts` and `lib/potosi/mock/world.ts`. Amounts and prices are `bigint` with 7 decimals; rounding always favors the vault. Screens never compute money themselves: they call `PotosiClient`.
- Error codes in `lib/potosi/errors.ts` are shared with the contracts. Do not renumber them.
- `NEXT_PUBLIC_POTOSI_MODE` selects `mock` (default) or `testnet`, where the app opens. `NEXT_PUBLIC_POTOSI_MAINNET=on` lets visitors switch to mainnet and back; what each network is and has lives in `lib/potosi/networks.ts` (`docs/entry.md`).
- `NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY` (testnet) and `NEXT_PUBLIC_POLLAR_MAINNET_PUBLISHABLE_KEY` (mainnet, also bolivianos in Receive and Send) make `/login` offer Google, a wallet and a passkey through Pollar. `lib/potosi/entry.ts` decides whether they count. No page may import Pollar's packages: only `app/pollar-client.ts`, `app/pollar-mainnet-client.ts` and `app/cash/cash-pollar.tsx` do, and they are loaded on demand (`docs/entry.md`).
