# Clean clone rehearsal

Written by [`scripts/clean-clone.sh`](../../scripts/clean-clone.sh) (`pnpm rehearse`). Do not edit.

**Result: all 18 steps that ran passed.**

Run on the host in a fresh clone, not in a container (no Docker daemon was running).

| | |
|---|---|
| Date | 2026-12-24 18:53 UTC |
| Commit | `b0ae552afae52eed7ca9d03d145d66e0aaa31d22` Add a fresh clone rehearsal script |
| Cloned from | a local repository |
| OS | macOS 26.5.2, Darwin 25.5.0 arm64 |
| git | git version 2.50.1 (Apple Git-155) |
| stellar CLI | stellar 26.1.0 (1228cff8022b804659750b94b315932b0e0f3f6a) |
| cargo | cargo 1.99.1 (5f94df478 2026-08-27) |
| Total time | 3 min 29 s |

## Skipped

- Node 22.22.2: `pnpm test:contracts` was not run: package.json has no such script at this commit.
- Node 24.23.0: `pnpm test:contracts` was not run: package.json has no such script at this commit.

Never part of this rehearsal: commands that send testnet transactions (`pnpm demo` with
testnet, `pnpm break-it`, `pnpm test:e2e:testnet` and the other scripts that sign).

Reused from the machine: Playwright's browser cache and Cargo's downloaded crates. The clone,
`node_modules`, the pnpm store and all build output were new for each Node version.

## Node 22.22.2

pnpm 10.23.0

| Command | Result | Exit | Time |
|---|---|---:|---:|
| `pnpm install --frozen-lockfile` | pass | 0 | 23 s |
| `pnpm lint` | pass | 0 | 6 s |
| `pnpm typecheck` | pass | 0 | 8 s |
| `pnpm test` | pass | 0 | 10 s |
| `pnpm build` | pass | 0 | 12 s |
| `pnpm exec playwright install chromium` | pass | 0 | 1 s |
| `pnpm test:e2e` | pass | 0 | 17 s |
| `pnpm demo --check --no-testnet` | pass | 0 | 9 s |
| `pnpm proof` | pass | 0 | 6 s |
| `pnpm test:contracts` | skipped | | |

<details><summary>Last lines of each step</summary>

`pnpm install --frozen-lockfile` (exit 0)

```text
+ tailwindcss 4.3.3
+ typescript 5.9.3
+ vitest 5.1.2
. preinstall$ node scripts/check-node.mjs
. preinstall: Done
Done in 23s using pnpm v10.23.0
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
      Tests  844 passed (844)
   Start at  14:50:20
   Duration  8.56s (environment 47%, tests 19%, import 15%, setup 12%, transform 7%)
Environment  jsdom was created 47 times · 38.89s total, 47% of tracked time
             create it once per worker with pool: 'vmThreads' (keeps per-file isolation) or isolate: false (shares it across files)
             learn more: https://vitest.dev/guide/improving-performance#test-environments
```

`pnpm build` (exit 0)

```text
├ ○ /price
├ ○ /redeem
├ ○ /sell
└ ○ /vault
○  (Static)  prerendered as static content
bundle secret check: 451 built files, no secret keys
```

`pnpm exec playwright install chromium` (exit 0)

```text
```

`pnpm test:e2e` (exit 0)

```text
  ✓  21 [phone] › tests/e2e/guided-demo.spec.ts:182:1 › Back shows the earlier step's result and repeats nothing (2.2s)
  ✓  25 [phone] › tests/e2e/guided-demo.spec.ts:134:1 › the guided demo: five steps, each with its before and after (3.3s)
  ✓  18 [phone] › tests/e2e/demo-path.spec.ts:31:1 › the full demo path: enter, deposit, mint, Sunday, pay, redeem, repay, withdraw (5.4s)
  ✓  26 [phone] › tests/e2e/guided-demo.spec.ts:205:1 › reloading mid-story stays on the same step with the same numbers (3.4s)
  4 skipped
  22 passed (16.3s)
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
ptsi-decimals                   PTSI has 7 decimals.                      PASS    decimals = 7                              https://stellar.expert/explorer/testnet/contract/CDBAWJLVW4XGDXLWWXHE7QKU643
secret-scan                     No tracked file contains something that   PASS    exit 0                                    -
                                looks like a secret.
secret-scan-self-test           Every secret pattern matches a            PASS    exit 0                                    -
                                fabricated example.
94 of 94 claims passed
```

</details>

## Node 24.23.0

pnpm 10.23.0

| Command | Result | Exit | Time |
|---|---|---:|---:|
| `pnpm install --frozen-lockfile` | pass | 0 | 25 s |
| `pnpm lint` | pass | 0 | 7 s |
| `pnpm typecheck` | pass | 0 | 6 s |
| `pnpm test` | pass | 0 | 9 s |
| `pnpm build` | pass | 0 | 9 s |
| `pnpm exec playwright install chromium` | pass | 0 | 1 s |
| `pnpm test:e2e` | pass | 0 | 32 s |
| `pnpm demo --check --no-testnet` | pass | 0 | 12 s |
| `pnpm proof` | pass | 0 | 9 s |
| `pnpm test:contracts` | skipped | | |

<details><summary>Last lines of each step</summary>

`pnpm install --frozen-lockfile` (exit 0)

```text
+ tailwindcss 4.3.3
+ typescript 5.9.3
+ vitest 5.1.2
. preinstall$ node scripts/check-node.mjs
. preinstall: Done
Done in 24.5s using pnpm v10.23.0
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
      Tests  844 passed (844)
   Start at  14:51:57
   Duration  6.69s (environment 42%, tests 20%, import 15%, setup 12%, transform 11%, worker 1%)
Environment  jsdom was created 47 times · 25.19s total, 42% of tracked time
             create it once per worker with pool: 'vmThreads' (keeps per-file isolation) or isolate: false (shares it across files)
             learn more: https://vitest.dev/guide/improving-performance#test-environments
```

`pnpm build` (exit 0)

```text
├ ○ /price
├ ○ /redeem
├ ○ /sell
└ ○ /vault
○  (Static)  prerendered as static content
bundle secret check: 451 built files, no secret keys
```

`pnpm exec playwright install chromium` (exit 0)

```text
```

`pnpm test:e2e` (exit 0)

```text
  ✓  20 [phone] › tests/e2e/guided-demo.spec.ts:182:1 › Back shows the earlier step's result and repeats nothing (3.3s)
  ✓  18 [phone] › tests/e2e/guided-demo.spec.ts:134:1 › the guided demo: five steps, each with its before and after (4.3s)
  ✓  24 [phone] › tests/e2e/guided-demo.spec.ts:205:1 › reloading mid-story stays on the same step with the same numbers (4.7s)
  ✓  23 [phone] › tests/e2e/demo-path.spec.ts:31:1 › the full demo path: enter, deposit, mint, Sunday, pay, redeem, repay, withdraw (5.9s)
  4 skipped
  22 passed (30.4s)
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
ptsi-decimals                   PTSI has 7 decimals.                      PASS    decimals = 7                              https://stellar.expert/explorer/testnet/contract/CDBAWJLVW4XGDXLWWXHE7QKU643
secret-scan                     No tracked file contains something that   PASS    exit 0                                    -
                                looks like a secret.
secret-scan-self-test           Every secret pattern matches a            PASS    exit 0                                    -
                                fabricated example.
94 of 94 claims passed
```

</details>

