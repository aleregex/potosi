# The agent permission

A user can name one agent: another key, usually a program, that looks after their position. The agent can do two things, within limits the user sets:

- **`agent_topup`**: move bonds from the user's wallet into the user's position;
- **`agent_repay`**: burn the user's PTSI against the user's own debt.

Both only make the position safer. Nothing the agent signs can raise the debt, take collateral out or send anything to anyone.

The code is `contracts/vault/src/agent.rs`.

## What granting an agent means

- **The agent can burn the user's PTSI without asking again**, but only against that user's own debt, and only within the limits. No allowance is needed: the vault is the contract that issues and burns PTSI. `set_agent` is the user's consent.
- **The agent can move the user's bonds without asking again**, but only into that user's own position, only within the limits, and only up to the allowance the user gives the vault.

## What the user signs

A Soroban signature covers one exact call. When the agent calls the vault, the user is not there to sign the bond transfer inside, so the user allows it in advance with a standard SEP-41 allowance. Two transactions, once:

1. `vault.set_agent(user, agent, limits)`
2. `bond.approve(user, vault, amount, live_until_ledger)`: the spender is **the vault**, not the agent. Only needed for top-ups.

Then, in each `agent_topup`, the agent signs the call and the vault calls `bond.transfer_from(vault, user, vault, amount)`. The bond accepts the vault as spender because the vault is its direct caller.

- The allowance goes down with each top-up. When it runs out or expires, the user signs `approve` again.
- `live_until_ledger` is the last ledger in which the allowance is valid. It cannot be further away than the maximum lifetime the network allows for an entry.
- If the allowance is missing, too small or expired, the bond refuses with its code 101 (`InsufficientAllowance`), and nothing changes: neither the books nor the counters.
- The agent cannot spend the allowance on its own. `agent_topup` is the only function of the vault that uses it.

To stop: `vault.revoke_agent(user)`. It takes effect at once. The allowance stays at the bond, but without an agent nobody can use it. `bond.approve(user, vault, 0, 0)` removes it too, and it is worth doing: an agent named later would find it there.

## Limits

`AgentLimits { max_per_op, max_per_day, expires_at }`

| Field | Meaning |
|---|---|
| `max_per_op` | Largest amount of one operation. Zero or more |
| `max_per_day` | Largest sum in one UTC day. At least `max_per_op` |
| `expires_at` | Ledger time, in seconds, of the last second the agent can act |

- The same numbers apply to top-ups, in bonds, and to repayments, in PTSI. Each has its own daily counter, so one does not use up the other.
- A day is `ledger time / 86400`. It starts at 00:00 UTC, not 24 hours after the last operation, so an agent can use one day's limit just before midnight and the next one just after.
- Unused amounts do not add up. A rejected operation does not count.
- `set_agent` replaces the earlier agent and starts both counters from zero, also when it is called again with the same agent.

`agent_of(user)` returns the agent, the limits and both counters, or nothing. A counter whose `day` is not today counts as zero.

## Functions

| Function | Who signs | Checks, in order |
|---|---|---|
| `set_agent(user, agent, limits)` | user | `InvalidRecipient` (the agent is the user or the vault), `InvalidAmount` (the limits make no sense) |
| `revoke_agent(user)` | user | None. Without an agent it does nothing |
| `agent_topup(agent, user, amount)` | agent | `NotAuthorized`, `AgentExpired`, `InvalidAmount`, `AgentLimitExceeded`, then those of `deposit`, then the allowance |
| `agent_repay(agent, user, amount)` | agent | The same four, then those of `repay` |

| Situation | `agent_topup` | `agent_repay` |
|---|---|---|
| User frozen by the issuer, or position frozen | no | yes |
| Vault frozen by the issuer | no | yes |
| Exit-only | no | yes |
| Paused, stale data or no valid price | yes | yes |

Any other function called for the user with only the agent's signature fails with the network's authorization error. Acting for a user who did not name that agent fails with `NotAuthorized`.

## Events

| Event | Topics | Data |
|---|---|---|
| `agent_set` | user, agent | the three limits |
| `agent_revoked` | user, agent | |
| `agent_topped_up` | user, agent | `amount`, `collateral` after |
| `agent_repaid` | user, agent | `amount`, `debt` after |

The agent's operations do not emit `deposited` or `repaid`. Whoever follows a position has to read these too. As in `deposit` and `repay`, `over_limit_cleared` comes before if a clock was stopped.

## The helper's rule

The app calls the agent a helper. Its rule is a pure function, `decide` in `lib/potosi/keeper.ts`, with no model and no memory. The limit below is the borrowing limit right now: locked bonds times the price for getting dollars times the limit in basis points, rounded down.

1. After `expires_at`, or with nothing owed, it does nothing.
2. While the debt is at most 95% of the limit (`TRIGGER_BPS`), it does nothing.
3. Above that, it adds bonds, enough to bring the debt to 85% of the limit (`TARGET_BPS`):
   `min_collateral(ceil(debt x 10000 / 8500)) - collateral`, rounded up both times. The amount is capped by the free bonds in the wallet, the allowance left, `max_per_op` and what is left of today's limit.
4. If it can add no bonds at all (none free, no allowance, a cap at zero, the position or the vault frozen, or a limit of 0 because there is no price), it pays back `debt - floor(limit x 8500 / 10000)` instead, capped by the PTSI in the wallet, `max_per_op` and what is left of today's limit. With a limit of 0 that is the whole debt, as far as the caps allow.

One check is one operation. When a cap leaves the debt above the target, the next check carries on. Every decision comes with a sentence saying why.

The screen at `/agent` turns the permission on with two transactions, `set_agent` and an allowance of `max_per_day` for every UTC day until `expires_at`, and off with `revoke_agent` followed by an allowance of zero. In the simulation **Check now** runs the rule once. Nothing runs it on a schedule. On testnet the screen only turns the permission on and off, for an address typed in: no program that runs the rule there is part of this repository yet.

## What risk remains

A stolen agent key cannot take anything, but within the limits it can:

- turn the user's free bonds into collateral. The user gets them back with `withdraw`, which has rules: with debt it needs valid prices, and it stops during a freeze. Collateral can also be lost in a clawback or used by `redeem_from`;
- spend the PTSI the user was keeping for a payment on repaying debt.

The user can revoke at any time. Choose limits and an allowance that cover what the agent really needs.
