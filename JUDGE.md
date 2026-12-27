# Checking Potosí

Five commands, in order, in a clone. The times are from an Apple silicon laptop on 27 December 2026.

| Command | Needs | Took |
|---|---|---:|
| `pnpm install` | Node 22 or 24, pnpm, a network | 15 s |
| `pnpm judge` | nothing more: no network, wallet or key | 2 s |
| `pnpm judge --live` | a network | 10 s |
| `pnpm demo` | a network; the `stellar` CLI for the testnet part | 2 min 10 s until the app is up |
| `pnpm proof` | a network and the `stellar` CLI | 18 s |

**`pnpm judge`** decodes a loan recorded from testnet, runs the price rule over the bond's real history, replays the attack of 22 February 2026, and compares the compiled contracts, the README's figures and links, the records of mutation testing and coverage, and the claims with their sources. It prints a line per check. It does not show what the network holds today, or that the source gives those compiled contracts (`pnpm wasm:hashes` does that, with Rust).

**`pnpm judge --live`** then compares the recorded loan and the contracts' code with testnet, byte for byte, asks the network again for every claim that HTTPS alone can answer, and looks up the addresses and transactions linked from the README and from the live site's `/proof` page. It does not make a new loan. Its last lines on that day:

```text
14 of 16 checks passed in 10.5 s. Failed: claims and their answers, live proof page

Criterion        Checks that passed
---------------  ------------------
working product  recorded loan, recorded accounts, loan on the network, claims on the network, README links on the network, accounts on the network
innovation       price rule on real history, February replay
market fit       market figures
code quality     contract fingerprints, README figures, README local links, mutants and coverage, code on the network, claims on the network
```

Both failures had one cause: the live site was still an earlier version, without the `/proof` page and the sixth attack. `pnpm judge` ends the same way, with the checks that need no network: 9 of 10 passed, in 1.8 s.

**`pnpm demo`** builds the app, makes a whole loan on testnet with new accounts and prints a link per transaction, then serves the simulated app. It does not prove anything about mainnet: Potosí is not there. With `--check` it stops by itself and ends:

```text
testnet     ran: 16 transactions, every step as expected
web app     started, checked and stopped
total time  2 min 10 s
```

**`pnpm proof`** checks every claim of [docs/claims.json](docs/claims.json), also those that read mainnet or a public page. It ended with `118 of 119 claims passed. Failed: live-break-it`, for the same cause. It does not check statements that are not in that file.

What each check reads and when it passes: [docs/verification.md](docs/verification.md#the-offline-check). What is simulated or recorded: [docs/simulated.md](docs/simulated.md).
