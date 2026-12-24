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
| `contracts/` | Soroban contracts: `bond`, `price`, `ptsi`, `vault`, and `test-oracle` (a stand-in price feed for testnet). |
| `services/`, `scripts/` | Off-chain services (`services/sponsor`, the fee sponsor) and command-line tools. |
| `tests/e2e/` | Playwright end-to-end tests. `tests/render.tsx` is the component-test helper. |
| `docs/` | Public documentation. `docs/running.md` is the manual; numbers in `README.md` are generated, never typed. |

### Commands (pnpm only)

```bash
pnpm install          # dependencies
pnpm dev              # run the demo at http://localhost:3000 (mock mode, no keys needed)
pnpm demo             # build, run the path on testnet with throwaway accounts, then serve the app (--check, --no-testnet)
pnpm lint             # ESLint
pnpm typecheck        # next typegen + tsc
pnpm test             # Vitest: unit and component tests
pnpm build            # production build, then fails if the output holds a secret key
pnpm test:e2e         # Playwright at phone and desktop widths (builds and starts the app itself)
pnpm test:e2e:testnet # the same suite with real transactions on Stellar testnet (slow), plus passkey accounts
pnpm sponsor          # pays the fees of passkey accounts on testnet; needs POTOSI_SPONSOR_SECRET (docs/entry.md)
pnpm verify           # all of the above, in order
pnpm rehearse         # clone into a temporary directory and run the commands of docs/running.md there (docs/verification.md)
pnpm proof            # check docs/claims.json against testnet (needs the stellar CLI and a network)
pnpm accrual          # the accrual rule against USTRY's real history, read from mainnet (--offline, --latest; docs/accrual.md)
pnpm market:figure    # how much USTRY is on Stellar mainnet and in pools, read only (--check, --update; docs/market.md)
pnpm readme:figures   # fill in the numbers of README.md from their sources (--check; --update runs the tests and counts them)
pnpm cctp status      # USDC from Sepolia to Stellar testnet: status, send, resume (needs cast; docs/cctp.md)
pnpm x402:api         # the paid price API and its facilitator on testnet (docs/x402.md)
pnpm x402:call        # pay for one call of it (--identity <name> or --throwaway)
pnpm x402:demo        # self-contained testnet proof of the paid API, with throwaway accounts
pnpm markets:setup    # the PTSI/USDC pool on Soroswap and the Blend lending pool; sends nothing when set up
pnpm peg:check        # price of PTSI in that pool; exit 1 above 100 bps from 1 (--json)
pnpm markets:demo     # testnet: a price drop and the arbitrage that undoes it (docs/markets.md)
pnpm blend:demo       # testnet: supply, borrow, a refused over-borrow, repay, withdraw on Blend
pnpm break-it         # the five Break It attacks as real testnet transactions (--no-admin without potosi-issuer)
pnpm keeper --demo    # the helper's rule on testnet (--user, --helper for a real grant)
```

The first `pnpm test:e2e` on a machine needs `pnpm exec playwright install chromium`.

#### Contracts

```bash
pnpm test:contracts                   # every contract test; needs only rustup (or `cargo test` in any crate folder)
pnpm check:contracts                  # build, fmt, clippy and tests for every crate
scripts/check-contracts.sh --long     # also the ignored long tests (10,000 sequences)
pnpm check:secrets                    # secret scan of tracked files
```

`contracts/rust-toolchain.toml` makes rustup install the Rust version, the `wasm32v1-none` target, `rustfmt` and `clippy` on first use. `pnpm check:contracts` also needs the `stellar` CLI. Compiled contracts used in tests come from `contracts/test-wasm`, which builds them by itself. What each check covers is in [docs/verification.md](docs/verification.md).

### Rules

- All code is written from scratch. Official libraries are normal dependencies.
- Code, comments and docs are in English.
- No secrets in tracked files. Configuration goes in `.env` (see `.env.example`).
- Never invent a contract address, package name or SDK function. Look it up in the official docs.
- Nothing touches mainnet.
- A change is done only when `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` pass.
- Money rules live in `lib/potosi/pricing.ts` and `lib/potosi/mock/world.ts`. Amounts and prices are `bigint` with 7 decimals; rounding always favors the vault. Screens never compute money themselves: they call `PotosiClient`.
- Error codes in `lib/potosi/errors.ts` are shared with the contracts. Do not renumber them.
- `NEXT_PUBLIC_POTOSI_MODE` selects `mock` (default) or `testnet`.
