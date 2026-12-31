# Test bond

`contracts/bond` is a Soroban token that stands in for a tokenized Treasury
bond, so the rest of Potosí can be tested without depending on any issuer.

## What it simulates

A regulated tokenized bond with issuer controls:

- a SEP-41 token with 7 decimals;
- an allowlist that the issuer can switch on or off (the real bond on mainnet
  does not require authorization today, and that can change);
- freezing of any account or contract;
- clawback from any account or contract, frozen or not.

## What it does not simulate

- It is not a security and holds no value. Nothing backs it.
- No yield accrues inside the token.
- No KYC or identity checks: the allowlist is whatever the issuer says.
- The issuer is one address for ever: it cannot be replaced, and the contract cannot be upgraded. On testnet it is an account that needs 2 of 3 signatures since 2026-12-31, whose three keys three different people hold, by the owner's word ([S-18](security.md#s-18)).

It is meant for local tests and testnet only.

## Constructor

`__constructor(issuer, name, symbol, auth_required, testnet, faucet_cap)`

| Argument | Meaning |
|---|---|
| `issuer` | The only privileged address. It cannot be changed. |
| `name`, `symbol` | Token metadata. Decimals are always 7. |
| `auth_required` | Whether the allowlist is enforced from the start. |
| `testnet` | Enables the faucet. It cannot be changed. |
| `faucet_cap` | Lifetime faucet amount per account. Must not be negative. |

The contract cannot detect which network it is on: `testnet` is whatever the
deployer passes.

## Functions

| Function | Who signs | Notes |
|---|---|---|
| `balance`, `allowance`, `decimals`, `name`, `symbol` | nobody | SEP-41 reads |
| `transfer`, `burn` | sender | SEP-41 |
| `approve` | owner | SEP-41 |
| `transfer_from`, `burn_from` | spender | SEP-41 |
| `mint(to, amount)` | issuer | |
| `set_authorized(addr, authorized)` | issuer | Allowlist |
| `set_auth_required(required)` | issuer | Balances are kept |
| `freeze(addr)`, `unfreeze(addr)` | issuer | |
| `clawback(from, amount)` | issuer | Ignores freeze and allowlist |
| `faucet(to, amount)` | `to` | Testnet contracts only |
| `authorized(id)` | nobody | `false` while `id` is frozen. The function of a Stellar Asset Contract, and what the vault asks |
| `is_frozen(addr)` | nobody | The opposite of `authorized`. Only for our scripts and the app |
| `is_authorized(addr)`, `auth_required()` | nobody | The allowlist |

### Rules

- A frozen address cannot send, receive (including mint and faucet) or burn.
  Allowances it granted cannot be spent, and it cannot spend allowances granted
  to it.
- While authorization is required, an address that is not on the allowlist
  cannot send, receive or burn. A spender does not need to be on the list,
  because it never holds the token.
- `approve` is not blocked by freeze or allowlist. It moves nothing, and the
  restrictions apply when the allowance is spent. An allowance survives a
  freeze and works again after `unfreeze` if it has not expired.
- Zero amounts are accepted and negative amounts are rejected.
- The faucet cap counts everything an account ever took. Spending or burning
  the bonds does not restore it.

- `authorized` does not look at the allowlist. In a Stellar asset too, whoever
  already holds it stays authorized when the issuer starts requiring approval.

## Errors

Contract errors (`BondError`):

| Code | Name | When |
|---|---|---|
| 1 | `NotAuthorized` | Authorization is required and an address lacks it |
| 17 | `FaucetCapReached` | The request would exceed the account's faucet cap |
| 200 | `AccountFrozen` | A frozen address is involved |
| 201 | `FaucetDisabled` | The contract was not constructed with `testnet` |
| 202 | `InvalidFaucetCap` | Negative cap in the constructor |

Codes 1 and 17 match `lib/potosi/errors.ts`.

Token errors from `stellar-tokens` (`FungibleTokenError`):

| Code | Name | When |
|---|---|---|
| 100 | `InsufficientBalance` | Transfer, burn or clawback above the balance |
| 101 | `InsufficientAllowance` | Spending above the allowance, or after it expired |
| 102 | `InvalidLiveUntilLedger` | Bad expiry in `approve` |
| 103 | `LessThanZero` | Negative amount |
| 104 | `MathOverflow` | A balance would overflow |

A missing signature fails with the host's authorization error, not a contract
error.

## Events

| Event (first topic) | Other topics | Data | Emitted by |
|---|---|---|---|
| `transfer` | from, to | amount (a map with `to_muxed_id` for muxed recipients) | `transfer`, `transfer_from` |
| `approve` | owner, spender | amount, live_until_ledger | `approve` |
| `burn` | from | amount | `burn`, `burn_from` |
| `mint` | to | amount | `mint`, `faucet` |
| `clawback` | from | amount | `clawback` |
| `set_authorized` | addr | authorized | `set_authorized` |
| `set_auth_required` | | required | `set_auth_required` |
| `freeze` | addr | (empty) | `freeze` |
| `unfreeze` | addr | (empty) | `unfreeze` |

## Dependencies

| Crate | Version |
|---|---|
| `soroban-sdk` | `=28.0.0` |
| `stellar-tokens` (OpenZeppelin Stellar Contracts) | `=0.8.0` |
| `proptest` (tests only) | `1` |

`soroban-sdk` has newer releases (30.x), but `stellar-tokens` 0.8.0 is built
against 28, so the contract uses 28. The token logic is the library's `Base`
fungible token; the allowlist, freeze, clawback and faucet are written here.

## Build and test

From `contracts/bond`, with rustup (it installs the Rust version and the target
by itself). Only the last command needs the Stellar CLI:

```bash
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
stellar contract build   # target/wasm32v1-none/release/potosi_bond.wasm
```

## Testnet deployment

```bash
scripts/deploy-bond.sh   # builds, funds test identities, deploys, prints the contract ID
```

It signs as `potosi-issuer` alone, which testnet refuses since 2026-12-31 ([what to do](running.md#what-stops-working)).

The deployed instance and a scenario run against it are recorded in
[evidence.md](evidence.md).
