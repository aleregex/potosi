# Break It

The `/break-it` screen runs six attacks against the protocol rules.

- **On testnet** every attack runs for real, from the visitor's browser, on contracts that visitor just created. See
  [Live on testnet](#live-on-testnet).
- **In mock mode** the attacks are [simulated](#simulated) in the page, with no network.
- A [recorded run](#the-recorded-testnet-run) of `pnpm break-it` is shown only when testnet does not let the live one
  finish, labelled "Recorded run from (date), not live".

## Live on testnet

Three of the attacks need the powers of the bond issuer and of a price source. No key with those powers over the shared
contracts may be in a browser or on a server of ours. So each visitor gets **their own scenario**: the browser creates
new instances of the contracts, and the visitor's throwaway account is their admin, bond issuer and price reporter. The
shared vault, PTSI, bond and price contracts are never written to. The app only reads the ledger's time from the shared
price contract.

**Set up my contracts** sends 11 transactions and takes about a minute (65 to 70 s in three runs on 24 December 2026,
Friendbot included). Each step is listed with its hash.

| Steps | What they do |
|---|---|
| Accounts | Two accounts at most, funded by Friendbot: the owner, which is the tab's test account if it has one, and the attacker |
| Code | Checks that the Wasm hashes in `deployments/testnet.json` are still on testnet. Nothing is uploaded |
| 3 x 2 transactions | Creates three `test-oracle` contracts and publishes a price in each |
| 4 transactions | Creates `price`, `bond`, `ptsi` and `vault` |
| 1 transaction | `ptsi.set_vault` |
| Verify | Reads the wiring back |

The constructor arguments, parameters and caps are those of `scripts/deploy-*.sh`; `scenario/plan.test.ts` compares them
with the scripts. A contract is created with the SDK's `Operation.createCustomContract`, an ordinary transaction
([Stellar docs](https://developers.stellar.org/docs/build/guides/transactions/install-deploy-contract-with-code)).

| Attack | What is attempted | Must end in | What must still work |
|---|---|---|---|
| Take too many dollars | Mint one unit above the limit worked out from the contract's price and limit | `AboveLimit` (4) | Mint 0.1 PTSI under the limit |
| Lying price source | The Reflector stand-in reports 5% above the others, dated now (a real transaction), then a mint of what that price would allow | `PriceDeviation` (6). The reading is dropped and the median does not move, but the newest reading has to agree with the official value, so there is no mint price until it does | Mint 1 PTSI once the source is honest again, at a price that did not move |
| Frozen bonds | The issuer freezes the attacker (real transactions), who then mints and withdraws | `PositionFrozen` (8), twice | Repay 10 PTSI while frozen |
| Thieving agent | The agent mints, withdraws and pays for the owner without their signature; tops up above its limit; acts for a stranger | `Error(Auth, InvalidAction)` three times, `AgentLimitExceeded` (15), `NotAuthorized` (1). Balances, debts, allowance and counters are the same afterwards | Top up 10 bonds, as allowed |
| Weekend | Mint one unit above the limit that the price's age leaves; the limit is compared with the documented schedule | `AboveLimit` (4) | Mint 1 PTSI within the limit |
| The February attack | All three stand-ins report the market price recorded on 22 February 2026 (real transactions), then the three loans of that day are asked for over the same bonds | `NotEnoughOracles` (7), three times | Mint 1 PTSI once the prices are back |

**Simulated or sent.** The network does not take a transaction that fails its simulation, so a call the contract refuses
is shown as "Rejected in simulation, not sent", with the contract's error. The simulation runs on testnet, against the
visitor's contracts. The agent's three thefts lack a signature, which a simulation does not check: they are sent, and
the network records them as failed. Everything else is a successful transaction with a link.

**Expected and observed.** Each rejection shows both. The verdict is "Rejected as expected" only if every check held.
"Got through" goes up if any did not. An attack that testnet did not let finish has no verdict and is not counted.

**Not live: the 42-hour weekend.** Nobody can move the network's clock, so the attack uses the age the price has at that
moment, usually minutes. The contract tests `the_age_of_the_data_drives_the_limit` and `limit_at_42_h` cover the weekend
itself, and the screen says so.

**The February attack** uses the recorded price, bonds and amounts, with today's official price and clock. The issuer, which here
is the visitor, creates the bonds, and they are taken out again at the end. Next to the refusals the screen shows what a
lender that believes the market price would have lent, which is computed in the page. See [february.md](february.md).

The addresses, the results and both secret keys are in the tab's `sessionStorage`. Closing the tab forgets them; the
contracts stay on testnet with nobody able to administer them. An attack that was cut short is undone at the start of
the next one, and prices older than 90 minutes are published again.

The setup and the attacks are in `lib/potosi/soroban/scenario/`, the types and verdicts in `lib/potosi/break-it-live.ts`.
The rules by which an attack is judged are in `lib/potosi/break-it-rules.ts`, shared with `pnpm break-it`.

## Simulated

In mock mode, and under the recorded run when the live setup fails, each attack builds its own fresh in-memory world (no
network, no keys), sets the scene with ordinary operations, sends the attack, and then runs the legitimate version of
the same action in the same world. Runs do not share anything. The logic is in `lib/potosi/break-it.ts`; its tests are
in `lib/potosi/__tests__/break-it.test.ts`.

| Attack | What it tries | Rejection (code) | Control that must succeed |
|---|---|---|---|
| Take too many dollars | Mint the smallest unit (0.0000001 PTSI) above the limit | `AboveLimit` (4) | Mint exactly the limit |
| Lying oracle | One oracle reports double the price, then mint what that price would allow | `AboveLimit` (4) | Mint the true limit |
| Frozen bonds | Mint from a position whose bond the issuer froze | `PositionFrozen` (8) | Another, unfrozen account mints |
| Thieving agent | The agent key withdraws the owner's collateral | `NotAuthorized` (1) | The agent tops up within its limit (`agent_topup`) |
| Weekend | Mint to the maximum when the official price is 100 hours old | `StalePrice` (5) | Repay the debt on the same old data |
| The February attack | The largest loan of 22 February 2026, with the recorded price in all three sources | `NotEnoughOracles` (7) | Mint the whole limit five minutes later |

In the lying oracle run the false reading is out of range, so the median drops it and the mint price does not rise. It is
dated like the honest ones, and of several readings of one moment the contract takes the nearest to the official value as
the newest. On testnet the lie is the last reading written, so there the contract gives no price at all.

The counter "Got through" goes up if an attack succeeds, or is rejected for a different reason than the one in the table.

## Closing a loan over the line

Under the attacks there is one more case, which is not an attack and is not counted with them: a loan passes the close
line and somebody else closes it. **It is always simulated**, on testnet too, and the page says so.

1. An account deposits 1,000 bonds and takes out all that the limit allows.
2. The official value falls 1% a day, the most one report may, until the loan is over the
   [close line](vault.md#closing-a-position). That takes three reports.
3. Somebody reports the loan with `close`. A second call at once is refused: `NotClosable` (306).
4. A day later on the simulated clock, the same call pays the whole debt and gives bonds of that value plus 2%.

The page shows who paid what, who got which bonds, and what each side is left with. The balances are the ones of the
simulated ledger before and after (`lib/potosi/closing.ts`). The parameters are the deployed ones: only the clock moves
faster.

**Why it is not live.** The constructor of the vault that testnet runs refuses a `close_delay_secs` under a day, and the
price contract refuses a band over 1%, a fall of more than 2% in a report, and two reports within an hour
([the bounds](parameters.md#bounds-no-key-can-pass)). They bind the visitor's own copy too, whoever its admin is. So
nobody can take a new loan over the line and close it in one visit. The one run on testnet, with a delay of a minute, was
on [an earlier version of the contracts](security.md#shown-on-testnet), which had no such bounds.

## The scheduled run

The GitHub workflow [`Attack run`](../.github/workflows/attack-run.yml) is set to run every six hours, and by hand from
the Actions tab, against the shared vault on testnet ([the runs](https://github.com/aleregex/potosi/actions/workflows/attack-run.yml)).
GitHub may start a scheduled run late. It covers the attacks that need no admin signature: **over-mint, thieving agent
and weekend** (`pnpm break-it --no-admin`), and the helper's rule (`pnpm keeper --demo`,
[agent.md](agent.md#what-the-demo-shows)). **The lying price source and the frozen bonds are run by hand**, with the
admin's two signatures undone first ([what stops working](running.md#what-stops-working)).

Each run's summary gives the time, the vault, each attack's verdict, the contract error that refused it and a link per
transaction, and the same is kept as a JSON artifact. The run fails when an attack goes through, when an attack or the
demo does not end as it has to, or when it cannot run for a reason of ours, such as expired prices. It does not fail
when testnet does not answer: the summary says so.

It does nothing until the repository has the secret `POTOSI_ATTACK_FUNDER_SECRET`, the key of a testnet account of the
project that creates each run's throwaway accounts.

## The recorded testnet run

`pnpm break-it --record` writes [`docs/evidence/break-it.json`](evidence/break-it.json): when it ran, the vault it
attacked, and each attack's verdict and steps, with transaction hashes and contract errors. The February attack is not in
it: it moves all three price sources, and those of the shared contracts serve everybody. It is written only when all
five attacks were rejected; any other run leaves the file as it was. Record again and rebuild the app after the contracts
are redeployed. Since 2026-12-31 a full run needs the admin's 2 of 3 signatures undone first, because the script signs
with one key ([what stops working](running.md#what-stops-working)); `--no-admin` still runs three of the attacks.

The page reads the file when the app is built. A summary of it stands above the attacks, in the HTML itself, so it can be
read without scripts: the date, that it is a recording, each verdict and a link per transaction. Each attack's recorded
steps are also shown in its place when the live setup or a live attack did not finish.
If it is missing, cannot be read or names another vault than `deployments/testnet.json`, the screen says so. When the
setup fails, the simulation is offered under it.

The testnet attacks are not identical to the simulated ones: see [verification.md](verification.md#break-it-on-testnet).
