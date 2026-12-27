# Clean clone rehearsal

Written by [`scripts/clean-clone.sh`](../../scripts/clean-clone.sh) (`pnpm rehearse`). Do not edit.

**Result: all 20 steps that ran passed.**

Run on the host in a fresh clone, not in a container (no Docker daemon was running).

| | |
|---|---|
| Date | 2026-12-27 21:06 UTC |
| Commit | `3426cae12da576a8e11d1d26539593ba7c385993` Record what the live site serves after the redeploy |
| Cloned from | a local repository |
| OS | macOS 26.5.2, Darwin 25.5.0 arm64 |
| git | git version 2.50.1 (Apple Git-155) |
| stellar CLI | stellar 26.1.0 (1228cff8022b804659750b94b315932b0e0f3f6a) |
| cargo | cargo 1.99.1 (5f94df478 2026-08-27) |
| Total time | 22 min 6 s |

## Skipped

Nothing.

Never part of this rehearsal: commands that send testnet transactions (`pnpm demo` with
testnet, `pnpm break-it`, `pnpm test:e2e:testnet` and the other scripts that sign).

Reused from the machine: Playwright's browser cache and Cargo's downloaded crates. The clone,
`node_modules`, the pnpm store and all build output were new for each Node version.

## Node 22.22.2

pnpm 10.23.0

| Command | Result | Exit | Time |
|---|---|---:|---:|
| `pnpm install --frozen-lockfile` | pass | 0 | 20 s |
| `pnpm lint` | pass | 0 | 9 s |
| `pnpm typecheck` | pass | 0 | 11 s |
| `pnpm test` | pass | 0 | 1 min 17 s |
| `pnpm build` | pass | 0 | 18 s |
| `pnpm exec playwright install chromium` | pass | 0 | 1 s |
| `pnpm test:e2e` | pass | 0 | 37 s |
| `pnpm demo --check --no-testnet` | pass | 0 | 9 s |
| `pnpm proof` | pass | 0 | 29 s |
| `pnpm test:contracts` | pass | 0 | 6 min 58 s |

<details><summary>Last lines of each step</summary>

`pnpm install --frozen-lockfile` (exit 0)

```text
+ tailwindcss 4.3.3
+ typescript 5.9.3
+ vitest 5.1.2
. preinstall$ node scripts/check-node.mjs
. preinstall: Done
Done in 20.3s using pnpm v10.23.0
```

`pnpm lint` (exit 0)

```text
> potosi@0.1.0 lint <tmp>/run1/potosi
> eslint
```

`pnpm typecheck` (exit 0)

```text
> potosi@0.1.0 typecheck <tmp>/run1/potosi
> next typegen && tsc --noEmit
Generating route types...
✓ Types generated successfully
```

`pnpm test` (exit 0)

```text
      Tests  1689 passed (1689)
   Start at  16:45:12
   Duration  75.18s (tests 45%, environment 26%, import 15%, setup 8%, transform 6%)
Environment  jsdom was created 104 times · 65.72s total, 26% of tracked time
             create it once per worker with pool: 'vmThreads' (keeps per-file isolation) or isolate: false (shares it across files)
             learn more: https://vitest.dev/guide/improving-performance#test-environments
```

`pnpm build` (exit 0)

```text
└ ○ /robots.txt
ƒ Proxy (Middleware)
○  (Static)             prerendered as static content
◐  (Partial Prerender)  prerendered as static HTML with dynamic server-streamed content
ƒ  (Dynamic)            server-rendered on demand
bundle secret check: 1481 built files, no secret keys
```

`pnpm exec playwright install chromium` (exit 0)

```text
```

`pnpm test:e2e` (exit 0)

```text
  ✓   96 [phone] › tests/e2e/one-tap.spec.ts:39:5 › es › one tap to the refused attempt in es (1.5s)
one tap en phone: 1.3 s (account 0.1, bonds 0.1, dollars 1.0, free 1.2, refused 1.3); first answer in 1 ms
  ✓   98 [phone] › tests/e2e/one-tap.spec.ts:39:5 › en › one tap to the refused attempt in en (1.5s)
  ✓  119 [phone] › tests/e2e/usage.spec.ts:24:1 › what was done shows up on the How it works page and on the usage page (965ms)
  43 skipped
  77 passed (35.5s)
```

`pnpm demo --check --no-testnet` (exit 0)

```text
The home page answers with HTTP 200 at http://localhost:3001
### Summary
build       ran (mock mode)
testnet     skipped: --no-testnet
web app     started, checked and stopped
total time  9 s
```

`pnpm proof` (exit 0)

```text
                                resolves.
secret-scan                     No tracked file contains something that   PASS    exit 0                                    -
                                looks like a secret.
secret-scan-self-test           Every secret pattern matches a            PASS    exit 0                                    -
                                fabricated example.
119 of 119 claims passed
```

`pnpm test:contracts` (exit 0)

```text
All contract tests passed.
bond: ok, 28 tests passed, 0 ignored
price: ok, 119 tests passed, 0 ignored
ptsi: ok, 12 tests passed, 0 ignored
test-oracle: ok, 3 tests passed, 0 ignored
vault: ok, 351 tests passed, 2 ignored
```

</details>

## Node 24.23.0

pnpm 10.23.0

| Command | Result | Exit | Time |
|---|---|---:|---:|
| `pnpm install --frozen-lockfile` | pass | 0 | 22 s |
| `pnpm lint` | pass | 0 | 14 s |
| `pnpm typecheck` | pass | 0 | 11 s |
| `pnpm test` | pass | 0 | 1 min 14 s |
| `pnpm build` | pass | 0 | 16 s |
| `pnpm exec playwright install chromium` | pass | 0 | 1 s |
| `pnpm test:e2e` | pass | 0 | 35 s |
| `pnpm demo --check --no-testnet` | pass | 0 | 10 s |
| `pnpm proof` | pass | 0 | 26 s |
| `pnpm test:contracts` | pass | 0 | 7 min 27 s |

<details><summary>Last lines of each step</summary>

`pnpm install --frozen-lockfile` (exit 0)

```text
+ tailwindcss 4.3.3
+ typescript 5.9.3
+ vitest 5.1.2
. preinstall$ node scripts/check-node.mjs
. preinstall: Done
Done in 21.6s using pnpm v10.23.0
```

`pnpm lint` (exit 0)

```text
> potosi@0.1.0 lint <tmp>/run2/potosi
> eslint
```

`pnpm typecheck` (exit 0)

```text
> potosi@0.1.0 typecheck <tmp>/run2/potosi
> next typegen && tsc --noEmit
Generating route types...
✓ Types generated successfully
```

`pnpm test` (exit 0)

```text
 Test Files  104 passed (104)
      Tests  1689 passed (1689)
   Start at  16:55:51
   Duration  71.94s (tests 49%, environment 22%, import 15%, transform 7%, setup 7%)
    Isolate  104 workers spawned · ~555ms startup each (spawn + environment, per file)
             at least ~4.69s faster with isolate: false — reuses workers across files instead of one per file
```

`pnpm build` (exit 0)

```text
└ ○ /robots.txt
ƒ Proxy (Middleware)
○  (Static)             prerendered as static content
◐  (Partial Prerender)  prerendered as static HTML with dynamic server-streamed content
ƒ  (Dynamic)            server-rendered on demand
bundle secret check: 1481 built files, no secret keys
```

`pnpm exec playwright install chromium` (exit 0)

```text
```

`pnpm test:e2e` (exit 0)

```text
  ✓   98 [phone] › tests/e2e/one-tap.spec.ts:39:5 › en › one tap to the refused attempt in en (1.1s)
  ✓   91 [phone] › tests/e2e/guided-demo.spec.ts:205:1 › reloading mid-story stays on the same step with the same numbers (3.5s)
  ✓   92 [phone] › tests/e2e/first-path.spec.ts:247:5 › one action at a time in es › deposit, withdraw a part, and take dollars against the rest in es (3.1s)
  ✓  119 [phone] › tests/e2e/usage.spec.ts:24:1 › what was done shows up on the How it works page and on the usage page (1.1s)
  43 skipped
  77 passed (33.9s)
```

`pnpm demo --check --no-testnet` (exit 0)

```text
The home page answers with HTTP 200 at http://localhost:3001
### Summary
build       ran (mock mode)
testnet     skipped: --no-testnet
web app     started, checked and stopped
total time  10 s
```

`pnpm proof` (exit 0)

```text
                                resolves.
secret-scan                     No tracked file contains something that   PASS    exit 0                                    -
                                looks like a secret.
secret-scan-self-test           Every secret pattern matches a            PASS    exit 0                                    -
                                fabricated example.
119 of 119 claims passed
```

`pnpm test:contracts` (exit 0)

```text
All contract tests passed.
bond: ok, 28 tests passed, 0 ignored
price: ok, 119 tests passed, 0 ignored
ptsi: ok, 12 tests passed, 0 ignored
test-oracle: ok, 3 tests passed, 0 ignored
vault: ok, 351 tests passed, 2 ignored
```

</details>

