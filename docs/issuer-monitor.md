# Issuer rule monitor

The issuer of a regulated bond can require authorization, revoke it, freeze a
holder and claw balances back, and those rules can change after the vault holds
the bonds. `scripts/watch-issuer.ts` reads the rules on **Stellar testnet** and
warns when they change. It only reads: it sends no transaction and needs no
secret key. It does not act on the vault; a person does.

## Usage

```bash
# A classic asset: the issuer account's flags on Horizon
pnpm watch:issuer --source horizon --issuer <G...>

# The test bond contract, optionally watching one holder (the vault)
pnpm watch:issuer --source contract --id <C...> --watch-address <G... or C...>
```

| Option | Meaning |
|---|---|
| `--state <file>` | Where the last snapshot is kept. The default is a file in the OS temp directory, one per source, ID and watched address. |
| `--every <minutes>` | Check now, then every `<minutes>`, until stopped. |
| `--json` | One JSON object per check: `checkedAt`, `source`, `id`, `watchAddress`, `firstRun`, `rules`, `changes`. |

The contract ID of the test bond is in [evidence.md](evidence.md).
`deployments/testnet.json` does not record it today, so `--id` is required. If
that file gains `bond.contractId`, it becomes the default and `--source` can be
left out.

The contract source needs the `stellar` CLI. It simulates the view functions
with `--send no`, using the admin public key from `deployments/testnet.json` as
the source account.

The OS may empty its temp directory, and the next run is then a first run. Pass
`--state` with a permanent path outside the repository for real monitoring.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | No change that needs action: first run, no change, or only `WARNING` and `INFO` changes. |
| 2 | At least one `ACT NOW` change. |
| 1 | Error: no answer from the network, an unexpected answer, a wrong option or an unusable state file. Nothing is recorded. |

Each network call gives up after 10 seconds. A failed read is never reported as
"No change". A change is reported once: it is then part of the stored snapshot.

With `--every` the process keeps running after a change, so read the output, not
the exit code. It still stops with code 1 on the first error, so run it under
something that restarts it and reports that it stopped.

## What is watched

| Rule | Horizon (classic asset) | Test bond contract |
|---|---|---|
| Authorization required | `flags.auth_required` | `auth_required()` |
| Authorization revocable | `flags.auth_revocable` | not read |
| Flags immutable | `flags.auth_immutable` | not read |
| Clawback enabled | `flags.auth_clawback_enabled` | not read |
| Vault frozen | not read | `is_frozen(address)`, only with `--watch-address` |

A rule that a source does not expose is shown as `not read` and never produces a
change.

## What each warning means

| Change | Severity | For the vault |
|---|---|---|
| Authorization required: on | ACT NOW | It may be unable to receive or return bonds. Turn on exit-only mode. |
| Authorization required: off | INFO | It can hold and move bonds without approval. |
| Revocable: on | WARNING | The issuer can revoke authorization, which would freeze the vault's bonds. |
| Revocable: off | INFO | The issuer can no longer revoke an authorization it has given. |
| Immutable: on | WARNING | The flags can never change again. |
| Immutable: off | WARNING | Stellar does not allow this. Check the account and network being read; testnet resets are one thing to rule out. |
| Clawback: on | ACT NOW | Collateral in holdings opened from now on can be taken back by the issuer. |
| Clawback: off | INFO | New holdings cannot be clawed back; one opened while it was on may still be. |
| Vault frozen: on | ACT NOW | Bonds cannot move. Minting must stop, repaying continues. |
| Vault frozen: off | INFO | Its bonds can move again. |

The meaning of the classic flags follows the Stellar documentation on
[asset access control](https://developers.stellar.org/docs/tokens/control-asset-access)
and the
[account object](https://developers.stellar.org/docs/data/apis/horizon/api-reference/resources/accounts/object).

## What the monitor cannot see

- **The test bond's clawback and freeze powers.** Its issuer can always freeze
  any address and claw back from it. There is no flag to read, so "not read"
  does not mean "not possible".
- **Balances.** A clawback that already happened is not detected.
- **The test bond's allowlist.** It does not read `is_authorized`, so removing
  the vault from the allowlist while authorization is required goes unnoticed.
- **A single holder of a classic asset.** It reads the issuer's flags, not the
  vault's trustline or contract balance, so revoking the vault's authorization
  or enabling clawback on an existing holding is not seen.
- **The issuer account's flags do not govern the test bond.** The test bond is a
  contract with its own rules; its issuer's Horizon flags say nothing about it.
  Use the contract source for it.
- **What the flags cannot express:** the issuer changing its terms, signers or
  off-chain policy.
- **Anything between two checks.** A rule switched on and off again between two
  runs leaves no trace here.
- **The state on the first run.** A vault already frozen when monitoring starts
  is printed as `yes`, but it is not a change and the exit code is 0.
- **Mainnet.** The script only reads testnet.
