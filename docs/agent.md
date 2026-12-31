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

The screen at `/agent` turns the permission on with two transactions, `set_agent` and an allowance of `max_per_day` for every UTC day until `expires_at`, and off with `revoke_agent` followed by an allowance of zero. In the simulation **Check now** runs the rule once, and nothing runs it on a schedule there. On testnet the screen can do the same with real transactions. Left without an address, it makes a second throwaway key in the tab, funds it with Friendbot and names it. **Let the helper act now** runs the rule once and sends what it decides, signed and paid for by that key; each transaction is listed with its hash. **Remove the helper** revokes. For an address typed in, the screen only turns the permission on and off; the rule then runs from the command line, described next.

## Running the helper on testnet

`pnpm keeper` runs `decide` against the vault in `deployments/testnet.json` with real transactions. It needs Node 22 or 24, the `stellar` CLI and a network, and the price contract must give a mint price for the demo. No language model is involved.

```bash
pnpm keeper --demo                                   # proof run with two throwaway accounts
pnpm keeper --user G... --helper my-helper           # one check for a real grant (--once)
pnpm keeper --user G... --helper my-helper --every 300   # a check every 300 seconds, until Ctrl+C
```

For a real grant, `--helper` is the name of an identity in your own CLI config (`stellar keys generate my-helper --fund --network testnet`), never a secret key or a seed phrase. The user names its address as their helper, on `/agent` or with `set_agent` and an allowance at the bond.

Each check reads the grant, the position, the balances, the allowance, the price and the vault's health, decides, and sends at most one `agent_topup` or `agent_repay` signed by the helper. It writes one JSON line to stdout: time, user, helper, the rule's inputs, decision, amount, reason, and the transaction hash or the error. Progress goes to stderr. When a read or a submission fails it does nothing more. Nothing is remembered between checks, so a transaction whose outcome is unknown is never sent again as it was: the next check reads the position and decides anew. `--once` exits 1 when the check failed.

**With no price the rule pays back.** When the price contract refuses to give a mint price, for example because the oracle readings expired, the limit is 0 and the rule repays the debt with the user's PTSI, as far as the limits allow (step 4 above). A keeper left running through such an outage does that. A failure to reach the network is not read this way: it is an error, and nothing is sent.

### What the demo shows

[evidence/keeper-demo.txt](evidence/keeper-demo.txt) is one run, with every transaction hash:

- a debt at 97% of the limit is brought to 85% by one `agent_topup` that the helper alone signs;
- the check right after it sends nothing;
- with 10 bonds as the most per action, the top-up is exactly 10, and the debt stays above the target.

It exits 0 only if all three happen, then repays, withdraws and revokes so that no debt or permission is left.

It does not show:

- **A price falling.** The position is opened close to its limit; nothing moves the price or waits for the official value to age.
- **Repayment.** The demo only tops up. When the rule repays is covered by the unit tests of `decide` and by the simulation.
- **Being in time.** The vault can be called by others between two checks. A longer `--every` leaves a position unattended for longer.

## The hosted helper

`pnpm keeper` looks at one user while somebody keeps it running. The hosted helper is one testnet account of the project's that looks after everybody who names it, from a job on GitHub, [`helper.yml`](../.github/workflows/helper.yml). **It works once the project has set two things**: the account's address, as `helper.address` in `deployments/testnet.json`, and its key, as a secret of the repository ([how](running.md#the-hosted-helper)). While either is missing, a run does nothing and says so. No action sent on a schedule is recorded yet: one is when `docs/evidence/helper-runs.json` exists.

A user names it as any other helper: `set_agent` with that address and the limits they choose, and an allowance at the bond for top-ups.

**One round** is `pnpm helper`:

1. It takes every account that used the vault, the same list that `/accounts` counts: the recorded events and those testnet still has.
2. It reads `agent_of` for each, and keeps those who named this helper and whose `expires_at` has not passed. A frozen position stays in: paying back still works there.
3. For each it makes one check, the same as `pnpm keeper`: it reads, runs `decide` and sends at most one `agent_topup` or `agent_repay`. So it acts when the debt is above 95% of the limit and brings it to 85%, inside the user's limits.

What fails for one user is written down and the next one follows. The round then ends with exit status 1, so GitHub shows it as failed. Each check is one JSON line in the log. All of them are kept as a file of the run for 90 days, and the page of the run has a table that says when it ran.

**How often.** GitHub is asked for a round at 22 and 52 minutes past each hour, may start it late, and may skip one. Closing a loan takes 24 hours from the report that it is over the line, so there are normally many rounds before that.

**When it last looked** is public, in GitHub's API and without a key: the latest run of `helper.yml`, and in its job the step **One round**. `completed_at` is when it ended; `success` means that everybody who had named the helper was checked, `failure` that something failed for at least one, and `skipped` that nothing was looked at because the helper is not set up. A run that did nothing also ends as `success`, so the run alone does not say it.

**What it does not promise:**

- **To be in time.** Between two rounds nobody looks. A cap can also need several rounds, one operation each.
- **To be there.** If the job stops, nothing watches, and no other system says so. GitHub turns off the schedule of a public repository after 60 days without activity, and the helper's account needs test XLM for its fees.
- **To be enough.** Without free bonds, allowance or PTSI, or with the day's limit used up, it can do nothing, and says why.
- **To see everybody for ever.** Testnet forgets an event after about a week. An account that named the helper in days that nobody recorded is not in the list. The round says when that can have happened, and `pnpm record:accounts`, run more often than weekly and committed, prevents it.
- **To serve any number of people.** In a rehearsal a check that sent something took about ten seconds, and a round starts none after eight minutes: room for about fifty users. Those who used the vault first go first, and the ones left out are listed as failed.

**When there is no price**, it pays back with the user's PTSI, [as the keeper does](#running-the-helper-on-testnet).

**Its key** is worth what any agent's key is, [below](#what-risk-remains), for everybody who named it at once. It is the project's, kept by GitHub as a secret, and the job loads it after installing packages. Whoever can change the workflows of the repository can use it. No user can check who else holds it; `revoke_agent` works at any time, whatever the helper does.

## What risk remains

A stolen agent key cannot take anything, but within the limits it can:

- turn the user's free bonds into collateral. The user gets them back with `withdraw`, which has rules: with debt it needs valid prices, and it stops during a freeze. Collateral can also be lost in a clawback or used by `redeem_from`;
- spend the PTSI the user was keeping for a payment on repaying debt.

The user can revoke at any time. Choose limits and an allowance that cover what the agent really needs.
