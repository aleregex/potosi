# Checking Potosí

Commands to run in a clone, in this order.

| Command | Needs | How long |
|---|---|---|
| `pnpm install` | Node 22 or 24, pnpm, a network | depends on the network |
| `pnpm judge` | nothing more: no network, wallet or key | <!-- figure:judge-time -->3.7 seconds<!-- /figure --> on <!-- figure:judge-date -->31 December 2026<!-- /figure --> |
| `pnpm judge --live` | a network | seconds more, for the requests |
| `pnpm demo` | a network, and the `stellar` CLI for the testnet part | minutes: it builds the app and waits for the network |
| `pnpm proof` | a network and the `stellar` CLI | minutes when the public services are slow |
| `pnpm test:contracts` | rustup | <!-- figure:contracts-time -->4 minutes<!-- /figure --> with nothing compiled (<!-- figure:contracts-machine -->Apple M4 Pro, 12 cores<!-- /figure -->), downloads apart |

**What a PASS means.** Each line checks a piece of evidence: that a file says what another one gives, or that the network still agrees with it. The table at the end groups those checks by criterion. It is not a verdict on any criterion.

**`pnpm judge`** decodes a loan recorded from testnet, runs the price rule over the bond's real history, replays the attack of 22 February 2026, and compares the README's figures and links, the records of mutation testing and coverage, and the claims with their sources. What it does not show:

- What the network holds today.
- That the source gives the compiled contracts. It compares the committed files in `deployments/wasm` with recorded hashes; `pnpm wasm:hashes` ties them to the source, with Rust.
- That the tests pass, or catch what the record says. It runs no test, no build, no contract and no mutant: it checks the records of their last runs. It fails when a measured source, a test of the app or a file of `lib/potosi` changed since `pnpm mutants` and `pnpm coverage` last ran, until they run again. `pnpm judge --tests` also runs the app's tests.
- That the figures of the market are still true. It compares them with what was recorded; `pnpm market:assets --check` reads them again. Neither says anything about demand: a PASS beside market fit means that figures equal records, and [the evidence against us](docs/market.md#the-evidence-against-us) stands.

**`pnpm judge --live`** then compares the recorded loan and the contracts' code with testnet, byte for byte, and asks the network again for every claim that HTTPS alone can answer. It asks the contracts, by simulation and with no key, whether somebody could get dollars **now**: this fails when the price sources are stale, and names their ages. It counts the accounts again, looks up the three transactions of each named tester and, on GitHub, the issue where they agreed ([what that proves](docs/evidence.md#named-testers)), reads the issue of each recorded review from outside again ([what an entry shows](docs/evidence.md#reviews-from-outside)), and looks up the addresses and transactions linked from the README, from the list of contracts in [docs/running.md](docs/running.md#what-is-deployed-on-testnet) and from the live site's `/proof` page. It does not make a new loan. Its last lines look like this, without the time it took; `N` stands for the number of checks:

```text
N of N checks passed

Criterion        What was checked, and passed
---------------  ----------------------------
working product  recorded loan decodes and adds up, claims have a supporting answer, recorded accounts add up, recorded loan equals the network's, a loan is possible now, network claims hold now, README links exist on testnet, accounts agree with the network, live proof page links exist
innovation       price rule replayed on real history, age limit replayed on real sources, February replay refuses the three loans
market fit       market figures equal their records
code quality     compiled files equal recorded hashes, README figures equal their records, README local links resolve, claims have a supporting answer, mutant and coverage records are current, deployed code equals the files, network claims hold now

Not run: any test, the build, the contracts and the mutants. Of those, only the records of their last runs were checked.
These are checks of recorded evidence. None of them is a verdict on a criterion.
```

`pnpm judge` ends the same way, with the <!-- figure:judge-checks -->18<!-- /figure --> checks that need no network. Six of them are of what only the owner or other people can do, and say that nothing is recorded yet until somebody has done it ([which](docs/verification.md#the-offline-check)). Four things outside this repository can make `--live` fail: a network that does not answer, GitHub when it does not answer about a named tester or a review, a published site that lags behind, and price sources that nobody refreshed.

**`pnpm demo`** builds the app, makes a whole loan on testnet with new accounts and prints a link per transaction, then serves the app. **The app it serves is the simulated one**; `pnpm demo --mode testnet` serves the one that uses testnet. It exits with an error when the testnet part did not run, for example because Friendbot did not fund an account, unless `--no-testnet` left it out. It does not prove anything about mainnet, where Potosí [was run by hand](docs/mainnet-run.md). With `--check` it stops by itself, after lines like these:

```text
testnet     ran: 16 transactions, every step as expected
web app     started, checked and stopped
```

**`pnpm proof`** checks each of the <!-- figure:claims -->130<!-- /figure --> claims of [docs/claims.json](docs/claims.json), also those that read mainnet or a public page. It does not check statements that are not in that file.

## Where to look

| | What is there | What checks its evidence |
|---|---|---|
| Working product | The app and [its contracts on testnet](docs/running.md#what-is-deployed-on-testnet) | `pnpm judge --live`, `pnpm demo` |
| Innovation | [A limit that falls as the price ages](docs/vault.md#when-the-price-gets-old), and a rule that refuses the pushed price of [February](docs/february.md) | `pnpm february --offline`, `pnpm accrual --offline` (the small daily amount added between two official values) |
| Market fit | [Three rings](docs/market.md), two measured on the network and one taken from a public page, what selling costs by size, the alternatives, what it earns and [the evidence against us](docs/market.md#the-evidence-against-us) | `pnpm market:assets --check` reads the network again |
| Code quality | Of <!-- figure:mutants-viable -->711<!-- /figure --> small changes made to the price and vault contracts to break them, the tests caught <!-- figure:mutants-caught -->704<!-- /figure -->; of <!-- figure:mutants-pricing-viable -->237<!-- /figure --> made to the app's copy of the price rules, <!-- figure:mutants-pricing-caught -->223<!-- /figure --> ([each of the others](docs/verification.md#mutation-testing)) | `pnpm test`, `pnpm test:contracts` |

What each check reads and when it passes: [docs/verification.md](docs/verification.md#the-offline-check). What is simulated or recorded: [docs/simulated.md](docs/simulated.md).
