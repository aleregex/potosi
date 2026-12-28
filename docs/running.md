# Running Potosí

The manual: requirements, modes, settings, every command, what is deployed and what to do when something fails. What Potosí is and why is in the [README](../README.md).

Potosí issues a digital dollar (symbol `PTSI`) against tokenized Treasury bonds on Stellar. Someone who holds a tokenized bond locks it in a vault, gets PTSI for up to 90% of its value and spends it at any hour, while the bond keeps earning. Paying the PTSI back unlocks the bond.

Everything here runs on Stellar **testnet** or in a simulation. No script sends anything to mainnet, which is only read, and no token has value.

Published app: https://potosi-lemon.vercel.app

## Contents

1. [Run it in one minute](#run-it-in-one-minute)
2. [What you need installed](#what-you-need-installed)
3. [The two modes](#the-two-modes)
4. [Settings and keys: one file](#settings-and-keys-one-file)
5. [Run it on testnet](#run-it-on-testnet)
6. [Test the published site](#test-the-published-site)
7. [Every command](#every-command)
8. [What is deployed on testnet](#what-is-deployed-on-testnet)
9. [What keeps testnet alive](#what-keeps-testnet-alive)
10. [Two of three signatures for the admin](#two-of-three-signatures-for-the-admin)
11. [Publishing the app](#publishing-the-app)
12. [What works today, and what is simulated](#what-works-today-and-what-is-simulated)
13. [When something does not work](#when-something-does-not-work)
14. [Repository layout and documentation](#repository-layout-and-documentation)

## Run it in one minute

Needs only Node 22 or 24 and pnpm. No keys, no wallet, no account.

```bash
git clone https://github.com/aleregex/potosi.git
cd potosi
pnpm install
pnpm dev
```

Open http://localhost:3000 and press **Try with a test account** (**Probar con una cuenta de prueba** if your browser is in Spanish). This is the simulated mode: an in-memory model of the contracts that follows the real rules. A test account is created for you. It starts with no bonds: press **Get 1,000 test bonds** (**Recibir 1.000 bonos de prueba**) to go on.

To check that a fresh clone works from start to finish, `pnpm rehearse` runs these commands in a temporary clone; the recorded run in [docs/evidence/clean-clone.md](evidence/clean-clone.md) is of one commit and says which: it speaks for that commit and not for later ones.

## What you need installed

| Tool | Version used | Needed for |
|---|---|---|
| [Node.js](https://nodejs.org) | 24 (`.nvmrc`), or 22.22.2 or later of 22 | Everything. The scripts are TypeScript files that Node runs directly |
| [pnpm](https://pnpm.io) | 10.23 (`packageManager` in `package.json`) | Everything. Only pnpm is supported |
| Chromium for Playwright | `pnpm exec playwright install chromium` | `pnpm test:e2e`, once per machine |
| [`stellar` CLI](https://developers.stellar.org/docs/tools/cli) | 26.1.0 | Every command that sends testnet transactions, and `pnpm check:contracts` |
| [rustup](https://rustup.rs) | installs Rust 1.99.1 and the `wasm32v1-none` target by itself (`contracts/rust-toolchain.toml`) | `pnpm test:contracts`, `pnpm check:contracts` and deploying contracts |
| Foundry's `cast` | any recent | `pnpm cctp` only |

The app in simulated mode and the app on testnet in a browser need only the first two rows.

## The two modes

`NEXT_PUBLIC_POTOSI_MODE` selects the mode. It is fixed when the app is built or started, and a small label on every page says which one is on.

| Mode | Value | What happens |
|---|---|---|
| Simulated | `mock` (default) | Nothing leaves the browser. Days can be jumped (Friday to Monday) to see the weekend rules |
| Testnet | `testnet` | Real transactions against the contracts below. The browser creates a test account and asks Friendbot for test tokens; no wallet needed. Each step waits a few seconds for the network |

Mainnet cannot be selected.

## Settings and keys: one file

All settings, addresses and secrets live in **`.env`** at the repository root. Git never tracks it. [`.env.example`](../.env.example) is the template and documents every line.

```bash
cp .env.example .env
```

| What you want to do | What to set in `.env` |
|---|---|
| Run the simulated app | Nothing |
| Run the app on testnet | `NEXT_PUBLIC_POTOSI_MODE=testnet` |
| Passkey accounts on testnet | `POTOSI_SPONSOR_SECRET` (a funded testnet account that pays the fees), in `.env` or at the host |
| [Prices that refresh themselves](#prices-that-refresh-themselves) on testnet | `POTOSI_SOURCES_SECRET` and `POTOSI_REPORTER_SECRET` |
| The paid price API | `X402_PAY_TO` and `X402_FACILITATOR_IDENTITY` (or `X402_FACILITATOR_SECRET`) |
| USDC from Ethereum Sepolia | `POTOSI_EVM_ADDRESS`, `POTOSI_EVM_PRIVATE_KEY` |
| Market setup, helper | `POTOSI_STELLAR_CONFIG_DIR=.potosi/stellar` and the identity names in the template |

Key files that `.env` points to by name (Stellar identities made for the project, a Solana keypair) live in `.potosi/`, also ignored by git.

Two identities are **not** in `.env`: the project admin `potosi-issuer` and the price reporter `potosi-reporter`. They live in the `stellar` CLI of whoever deployed the contracts, and scripts sign with them by name. Only the admin scripts need them: deploying, `scripts/report-nav.ts`, and the two admin attacks of `pnpm break-it` (run it with `--no-admin` without them).

A fresh testnet account for any of the roles above:

```bash
stellar keys generate <name> --fund --network testnet --config-dir .potosi/stellar
```

## Run it on testnet

```bash
# 1. The app, with real transactions. Enter with your own wallet on Testnet, or with a
#    fingerprint or face when POTOSI_SPONSOR_SECRET is in .env (docs/entry.md)
NEXT_PUBLIC_POTOSI_MODE=testnet pnpm dev

# 2. Or everything in one command: build, run the whole path on testnet with a
#    throwaway account printing each transaction, then serve the app
pnpm demo               # --check stops after the checks, --no-testnet leaves out the transactions; the app is the simulated one unless --mode testnet
```

Getting dollars on testnet needs a fresh price: an official value less than 96 hours old and oracle readings less than 2 hours old. [The app or a scheduled job keeps them fresh](#what-keeps-testnet-alive).

## Test the published site

The one-tap test (from **Try with a test account** to the refused attempt, in both languages at phone and desktop widths) can run against a deployed site. Nothing is built or served on your machine: only the browser and the test run there, and the site pays its own fees. It creates throwaway testnet accounts through the site.

```bash
E2E_SITE=https://potosi-lemon.vercel.app pnpm test:e2e:site
```

`E2E_SITE` is the site's https address, with no path. The site must say that it was built in testnet mode, and use the contracts of this checkout's `deployments/testnet.json`, against which the test compares what it shows.

To keep a record, stop whatever you run locally for the site (a dev server, `scripts/report-nav.ts`, a sponsor), then:

```bash
pnpm record:site-run -- --site https://potosi-lemon.vercel.app --local-processes-stopped-at <ISO time with its zone> --times 3
```

It writes `docs/evidence/live-site-run.json`: each run's result and times, and the age of the three stand-in price sources on testnet before and after. It exits 1 if a run fails. Two limits of what it shows: the time the processes stopped is your word, and a newer reading afterwards does not say who wrote it, because the [Price reporter](#what-keeps-testnet-alive) workflow writes the same sources. The site refreshes only readings over 60 minutes old. The record has no commit of the deployment, which the site does not tell.

## Every command

### The app

```bash
pnpm dev                 # the app at http://localhost:3000 (mode from .env)
pnpm build               # production build, then fails if the output holds a secret key
pnpm start               # serve the build
pnpm demo                # build, run the path on testnet, serve (see above)
```

### Checks

```bash
pnpm lint
pnpm typecheck
pnpm test                # unit and component tests (Vitest)
pnpm test:e2e            # end-to-end in the simulation, phone and desktop widths
pnpm test:e2e:testnet    # the same suite with real testnet transactions, plus passkey accounts, whose fees the app pays itself; slow: `one-tap` and `break-it` alone took 24 minutes on 27 December 2026
pnpm verify              # lint, typecheck, test, build, test:e2e
pnpm test:contracts      # every contract test, in a fresh clone too; needs only rustup; several minutes the first time
pnpm check:contracts     # build, fmt, clippy and tests of every contract (scripts/check-contracts.sh --long adds the long ones)
pnpm check:secrets       # secret scan of tracked files
pnpm mutants             # do the tests notice small changes in the money rules? about an hour (docs/verification.md)
pnpm coverage            # which code the tests run, about 4 minutes; needs two Rust tools (docs/verification.md)
pnpm proof               # checks every claim in docs/claims.json against testnet
pnpm market:figure       # how much USTRY is on mainnet and in pools, read only (docs/market.md)
pnpm mainnet:plan        # what a small mainnet run would cost, read only (docs/mainnet.md)
pnpm readme:figures      # fills in the README's numbers; --check only compares; --update counts the tests again; --site after each deployment
```

### Proofs with real testnet transactions

All need the `stellar` CLI and a fresh price. Each uses throwaway accounts and exits 0 only if every expectation held.

```bash
pnpm path:testnet        # the vault path, the helper permission, a freeze, the close line
pnpm security:demo       # the report limits, settle and the close line on contracts of its own; takes over an hour
pnpm break-it            # five attacks on the deployed contracts (--no-admin without potosi-issuer, --record saves the run)
pnpm record:loan         # save the last complete testnet loan for /proof (read only)
pnpm keeper --demo       # the helper's rule (--user and --helper for a real grant)
pnpm x402:demo           # a price API paid per call in PTSI: 402, a paid call, the refusals
pnpm markets:demo        # push PTSI's price down in the pool and bring it back by redeeming
pnpm blend:demo          # supply PTSI, borrow USDC, a refused over-borrow, repay, withdraw
pnpm prices:rehearse     # the app refreshing old prices by itself, on contracts of its own (see below)
pnpm desk:rehearse       # deploys a desk for contracts of its own, buys bonds with test USDC and tries every refusal (--dir <folder>)
pnpm mainnet:rehearse    # the mainnet run's list with its own contracts (docs/mainnet.md)
pnpm peg:check           # price of PTSI in the pool; exit 1 beyond 100 bps from 1 (--json)
```

### Services and tools

```bash
pnpm sponsor             # pays the fees of passkey accounts (docs/entry.md)
pnpm x402:api            # the paid price API and its facilitator (docs/x402.md)
pnpm x402:call           # pay for one call (--identity <name> or --throwaway)
pnpm markets:setup       # set up the Soroswap and Blend pools; sends nothing when they are set up, and refreshes Blend's price
pnpm cctp status         # USDC from Ethereum Sepolia: status, send --amount <usdc>, resume (docs/cctp.md). send spends test USDC
pnpm watch:issuer        # watches the bond issuer's freezes and clawbacks (docs/issuer-monitor.md)
node scripts/report-nav.ts --once   # copy the real bond's value and refresh the oracles by hand (needs potosi-issuer and potosi-reporter)
```

## What is deployed on testnet

The source of truth is [`deployments/testnet.json`](../deployments/testnet.json); `pnpm proof` checks it against the network.

| Contract | ID |
|---|---|
| Bond (test Treasury bond, TBOND) | `CBRAZJWC3OQOLPF32WZXT77VLOSPDPVX5F5GMCAJEPLR3NSFEPNG3BCI` |
| Price | `CAMZWJNXU4IBIOBXMM4PNNDSLVVLGZQH72YQPNQGS6SUC64B5MCXF3NX` |
| PTSI | `CC2PIQ2JL2KIJKLRG2BLWBA66IPSN5OPEDDP4UYWYUDZ6LM6Q53TIHKN` |
| Vault | `CAHKIPKKND3FAHTXVU7YII23ASGWAK5TXG53B35UO4ZMEJT3N2GZFMIT` |
| Stand-in oracle for Reflector | `CBRO3B4VGH255VO5LXZZAX33QLSDGPTTICHKUZSZDQ3MFPLS47FT6LQZ` |
| Stand-in oracle for RedStone | `CAAENWKXXUPEN6NYAQFHYTZNWAW2QEFJU66WRSOVH3MZ2FK23QC6CPTM` |
| Stand-in oracle for Chainlink | `CD5HLHDCNWWIEUCLLSNRMMCZTVWH4YUY74TMWWEEWNQEKCNDPMJK6QP7` |
| PTSI/USDC pair on Soroswap | `CA4N5VGZIKYUHTKQNWIQ53QMPKKMONKX4NINDHGDE2YCAFNX2ZJSKIOO` |
| Lending pool on Blend v2 | `CA7BH4WW6SLWOBQIONR5BL2NZCCAPBYECM3MDFKMRXSOPLLFZUSK73DM` |

Each runs the Wasm that the current source builds (`pnpm wasm:hashes`). The earlier ones are listed under `superseded` in `deployments/testnet.json`.

The rules in short: borrow up to 90% of the bonds' value while the official price is under 12 hours old, falling to 80% at 72 hours and to nothing after 96; an account can be closed by anyone only if its debt stays above 92% of its bonds' value for more than 24 hours after being reported. All parameters and why: [`docs/parameters.md`](parameters.md), [`docs/vault.md`](vault.md).

## What keeps testnet alive

- **The price, from the app.** With its two keys, the app refreshes the prices when a visitor arrives: [below](#prices-that-refresh-themselves).
- **The price, from a job.** The GitHub workflow [`Price reporter`](../.github/workflows/reporter.yml) runs `scripts/report-nav.ts` every hour and by hand from the Actions tab. It copies the newest official value of a real tokenized Treasury bond, USTRY, from Stellar mainnet (read-only, no key) and refreshes the three stand-in oracles around it. It needs two repository secrets, `POTOSI_ISSUER_SECRET` and `POTOSI_REPORTER_SECRET` (the output of `stellar keys secret potosi-issuer` and `stellar keys secret potosi-reporter`); once the sources have an admin of their own, `POTOSI_SOURCES_SECRET` in place of the first. Without them a run does nothing and says so. If neither the job nor the app refreshes the prices for more than 2 hours, nobody can get dollars on testnet until one does; everything else keeps working.
- **Blend's price.** The lending pool uses a price typed in by us (PTSI = USDC = 1) and stops accepting it about a day after the last refresh. `pnpm markets:setup` refreshes it once it is more than 12 hours old. Nothing does this automatically: run it before using `pnpm blend:demo`.

### Prices that refresh themselves

When a visitor opens the first screen, the account or **Take out dollars** and a source's reading is over 60 minutes old, the page asks the app's own `POST /api/prices`. The route does one round of `scripts/report-nav.ts`, with the same code (`mirrorRound` in `scripts/lib/report-nav.ts`): it copies USTRY's newest official value if it is newer, and refreshes the three stand-in sources. The page says "Updating prices" and goes on. If it fails, the page says that prices are being updated and offers another try and the recorded loan. It needs no `stellar` CLI: `services/prices` signs with the SDK.

**Who may write what, on testnet** (read from the contracts on 2026-12-27):

| Question | Answer |
|---|---|
| Who is the admin of the three stand-in sources? | `GCHRG75F…`, for all three. The same key is the admin of the vault, PTSI and the price contract, and the bond's issuer |
| Who may call `report_nav`? | Only the price contract's reporter, `GA6ZN5UF…`. The contracts give that key nothing else to do |
| Can the price contract read other sources without a new deployment? | Yes: `set_oracles`, signed by its admin. In the [next release](release.md), `propose_rules`, in force five days later. A source's own admin is fixed when it is created |

So the web server must not get the sources' present key. `scripts/handover-sources.ts` creates three new sources, whose admin is a new key that can do nothing else, and points the price contract at them. Until that is done, the route cannot refresh the shared sources.

```bash
# 1. A new key that will only refresh the sources, in the stellar CLI that has potosi-issuer
stellar keys generate potosi-sources --fund --network testnet
# 2. Check, then do it. The argument is the PUBLIC address
node scripts/handover-sources.ts --new-admin "$(stellar keys public-key potosi-sources)"
node scripts/handover-sources.ts --new-admin "$(stellar keys public-key potosi-sources)" --send
# 3. Commit the three files it changed, and publish the app again with the two keys below
```

| Setting on the host | Value |
|---|---|
| `POTOSI_SOURCES_SECRET` | The secret key of `potosi-sources`. The app refuses the key of the contracts' admin here |
| `POTOSI_REPORTER_SECRET` | The secret key of `potosi-reporter` |

Both server only, marked as secrets, and with `NEXT_PUBLIC_POTOSI_MODE=testnet`. Without either, the route answers 503 and sends nothing. What a thief could do with each: [security.md](security.md#keys-on-the-hosted-site).

| Limit | Value |
|---|---|
| Starts when | A reading on the chain is over 60 minutes old |
| Refreshes at the same time | 1; whoever asks meanwhile gets its answer |
| Between two refreshes | 30 minutes. A reading younger than that is not written again |
| After a failure | 20 seconds until the next try, which writes only what is missing |
| Refreshes a day (UTC), failed ones included | 48 |
| Cost of a transaction | 0.5 test XLM at most |
| What a request may bring | Nothing. Any body or query is refused, and so is a page of another site |

One refresh, 30 minutes, 20 seconds and 48 are counted in memory, so **they hold per server instance, not for the site**. The guard that holds for all of them is the chain: each transaction is sent only if a read just before it still finds the reading old, and takes the place in the account's sequence that the same read gave. The network accepts one transaction per place, so instances that start together write each source once, and the ones that lose the race find the work done and answer that prices are fresh. A report that comes too soon for the contract counts as fresh enough.

`pnpm prices:rehearse` proves it on contracts of its own, because the shared ones may be refreshed by the job at any moment:

```bash
pnpm prices:rehearse create --dir <folder outside the repository>   # --age 180 dates the readings three hours back
pnpm prices:rehearse run --dir <folder>                             # over two hours later: old prices, one visitor, dollars
pnpm prices:rehearse run --dir <folder> --no-keys                   # what the visitor sees when it is off
```

### The desk that sells test bonds

`/buy` sells test bonds for test USDC at the official value ([what is simulated](simulated.md#testnet)). On testnet it stays hidden until somebody with the identity `potosi-issuer` deploys the desk. That takes the `stellar` CLI, rustup and an official value under 96 hours old:

```bash
pnpm desk:deploy             # checks everything and says what it would do. Sends nothing
pnpm desk:deploy --send      # a test USDC, the desk and its 100,000 test bonds; records them in deployments/testnet.json
```

Then commit `deployments/testnet.json` and publish the app again. The fee sponsor accepts the desk's two calls from the same file. Nothing else that is deployed changes. If the command stops half way, nothing was recorded and it can be run again. When the bonds run out, the page says so: the issuer creates more in the desk's balance with the bond's `mint`. To take the desk away, delete the entry `desk` and publish. A new bond or price contract hides the old desk by itself: deploy another.

`pnpm desk:rehearse --dir <folder outside the repository>` does it all on throwaway contracts, then buys as a visitor and tries every refusal. The recorded run: [evidence/desk-rehearsal.txt](evidence/desk-rehearsal.txt).

## Two of three signatures for the admin

The admin of the testnet contracts is a classic account, `potosi-issuer`, with one key. These commands make it need 2 of 3. **Nobody has run them on it.** They were rehearsed on 2026-12-27 on a throwaway account ([transaction `34732fe1…`](https://stellar.expert/explorer/testnet/tx/34732fe17588f7bce055ca8e45acebfb01ed17e36adb0570841450cabc0fbac6)) with the `stellar` CLI 26.1.0.

> **Before anything else.** While the three stand-in price sources have `potosi-issuer` as their admin, whatever refreshes them signs with that key alone. With 2 of 3 it fails, and 2 hours later nobody can get dollars on testnet. Nothing that runs unattended can collect a second signature. [Hand the sources over](#prices-that-refresh-themselves) to a key of their own first.

```bash
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/admin-two-of-three.ts          # the account now, and the commands in order
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/admin-two-of-three.ts --check  # exits 0 only if it needs 2 of 3
```

The script only reads the account. It prints what to paste: two new keys (signers need no account of their own), one `set-options` transaction with all the changes, the check, a transaction per new key that changes nothing and proves that it signs, and the way back.

A contract call that asks for the admin's `require_auth` is covered by the signatures of the transaction when the admin is its source, at the account's [medium threshold](https://developers.stellar.org/docs/learn/fundamentals/contract-development/authorization). So it takes two steps more: build, simulate, sign, sign, send. Exactly two signatures: with one the network answers `TxBadAuth`, with three `TxBadAuthExtra`. To sign on two computers, save the output of the first `tx sign` to a file and send the file. It stops being valid once the admin has sent anything else.

Three keys on one computer protect very little: whoever gets into it has all three. Keep them in three places, and make the two new ones where they will live: only their public addresses are needed to add them. Lose two and the contracts have no admin for good, because none can replace it.

### What stops working

Every script below signs as `potosi-issuer` alone.

| What | What it signs | With 2 of 3 | What to do |
|---|---|---|---|
| The [Price reporter](../.github/workflows/reporter.yml) workflow and `scripts/report-nav.ts` | `set_price` on the stand-in sources | Fails, until the sources have their own key | Hand them over first. Then remove the `POTOSI_ISSUER_SECRET` repository secret: it is one of the three keys, kept on GitHub |
| `pnpm break-it` | Freeze and release in one attack; before the handover also the lie of the oracle | Exits 1, with nothing left frozen. `--record` cannot record a full run | `pnpm break-it --no-admin`. For a full run, undo, run, set it up again |
| `node scripts/run-path.ts` (`pnpm path:testnet`) | Freeze, clawback, release and exit-only | Exits 1 in the section "agent and freeze" | Without the identity in its CLI config it skips the section, as `pnpm demo` does |
| `scripts/handover-sources.ts --send` | Deploys the sources and calls `set_oracles` | Fails | Run it before. To change the sources' key later, undo first |
| `scripts/set-price-params.sh --send` | `set_params` | Fails | Without `--send` it prints the unsigned envelope: `stellar tx simulate`, two signatures, send |
| `scripts/deploy-bond.sh`, `deploy-price.sh`, `deploy-vault.sh` | Deploys and setup | Fail at the first transaction | Undo first, or deploy with another admin |
| By hand: `pause`, `set_exit_only`, `set_reporter`, `freeze` and the rest | One call | Refused with one signature | The two steps above |

Keeps working, because it uses other keys or none: the app, its sponsor and its price route (which refuses the admin's key anyway), `pnpm demo`, `pnpm test:e2e` and `test:e2e:testnet`, `pnpm proof`, `pnpm judge`, `accrual`, `peg:check`, `markets:setup`, `markets:demo`, `blend:demo`, `security:demo`, `mainnet:rehearse`, `prices:rehearse`, the x402 and CCTP commands, `keeper`, the `record:*` commands and `watch:issuer`. On testnet all of them that need dollars still need fresh prices: see the first row.

## Publishing the app

The app is a standard Next.js build and deploys to Vercel as is.

| Setting on the host | Value |
|---|---|
| `NEXT_PUBLIC_POTOSI_MODE` | `mock` (default) or `testnet`. Changing it needs a new build |
| `NEXT_PUBLIC_POTOSI_SPONSOR_URL` | Only to use a sponsor service that runs apart: its public address. Unset, the app asks its own `/api/sponsor` |
| `POTOSI_SPONSOR_SECRET` | For passkey accounts: the secret key of a funded testnet account that pays the fees. Server only, never `NEXT_PUBLIC_`. Without it the passkey entry is off; wallets, and the test account of the Advanced pages, still work |
| `POTOSI_SOURCES_SECRET`, `POTOSI_REPORTER_SECRET` | For [prices that refresh themselves](#prices-that-refresh-themselves). Server only |

The sponsor runs inside the app ([`docs/entry.md`](entry.md#on-the-hosted-site)); its daily caps then hold per server instance. It can also run apart, as the long-running service `pnpm sponsor` on a host that stays up, with `POTOSI_SPONSOR_SECRET` and the app's address in `POTOSI_SPONSOR_ORIGINS`.

No secret belongs in a `NEXT_PUBLIC_` variable: those are sent to the browser. `pnpm build` fails if the output holds a secret key.

## What works today, and what is simulated

| Piece | State |
|---|---|
| Web app | Runs simulated by default and on testnet with real transactions |
| Bond, price, PTSI and vault contracts | Deployed on testnet with a test bond and stand-in oracles. The helper permission, a freeze with a clawback and the exit-only mode were [run there](evidence.md) |
| Break It | Live in the simulation. On testnet the screen shows a recorded run with its transaction hashes; `pnpm break-it` runs the attacks for real |
| Helper (`/agent`) | Turns the permission on and off and shows its limits. In the simulation **Check now** runs a [fixed rule](agent.md#the-helpers-rule) once. On testnet `pnpm keeper` runs it from the command line; the screen does not |
| Passkey accounts | Create, lock, get dollars, sign out and in, with a fee sponsor. Tested with a virtual authenticator only. No backup passkey: losing it loses the account |
| Swap market | A PTSI/USDC pool on Soroswap's testnet contracts with a test USDC. [Markets](markets.md) |
| Lending market | A Blend v2 pool with [assumed prices](markets.md#the-assumed-prices). The Lending screen uses it |
| USDC from Ethereum | One real transfer over CCTP from Sepolia, command line only. That USDC is not used by anything else here yet |
| Closing an account over the 92% line | Exercised on testnet on separate contracts, with a 60 s delay instead of 24 h (`pnpm security:demo`, [security.md](security.md#shown-on-testnet)). Never on the shared vault, and not simulated in the app |
| Mainnet | Nothing, and the app cannot select it. [What a small run would take](mainnet.md), and what blocks it today |

Every stand-in is listed in [`docs/simulated.md`](simulated.md). Recorded outputs of the testnet proofs are in [`docs/evidence/`](evidence).

## When something does not work

| Symptom | Cause and fix |
|---|---|
| `Module not found: Can't resolve 'smart-account-kit'` (or any module) | Dependencies changed since your last install. Run `pnpm install` |
| On testnet, getting dollars is refused or a script says the price is stale | The oracle readings are older than 2 hours. On a site with the two price keys, open the first screen and it refreshes them. Otherwise check the last run of the Price reporter workflow, or run `node scripts/report-nav.ts --once` with the two admin identities |
| "Prices are being updated" stays on the screen | `/api/prices` is off or failing. 503: a key is missing or refused. 502: the server log says which call failed; "may not call set_price" means that the sources still have [another admin](#prices-that-refresh-themselves) |
| The app shows the wrong mode | The mode is read at build or start. Change `.env` (or the host's variable), then restart `pnpm dev` or rebuild |
| The fingerprint entry is off on the first screen | Not on testnet mode, or no sponsor: set `POTOSI_SPONSOR_SECRET` and start again (`/api/sponsor/health` should answer 200) |
| "The service that pays the network cost is not answering" | `NEXT_PUBLIC_POTOSI_SPONSOR_URL` names a sponsor that is not running. Remove it to use the app's own, or start `pnpm sponsor` |
| **Try with a test account** says that the account could not be created | Friendbot, the testnet service that creates accounts, did not answer twice in a row. Press **Try again**: it goes on with the same account |
| `pnpm blend:demo` fails on a stale price | Run `pnpm markets:setup` first |
| `pnpm test:e2e` cannot find a browser | `pnpm exec playwright install chromium` |
| A testnet command says `stellar` is missing | Install the `stellar` CLI |
| `pnpm break-it` cannot sign two attacks | They need `potosi-issuer`. Use `pnpm break-it --no-admin` |

## Repository layout and documentation

| Path | What is there |
|---|---|
| `app/` | The web app (Next.js App Router). Shared UI in `app/ui/`, one folder per screen |
| `lib/potosi/` | Data layer: the `PotosiClient` interface, the simulation, the testnet client, pricing rules, error codes |
| `contracts/` | Soroban contracts: `bond`, `price`, `ptsi`, `vault`, and two stand-ins for testnet: `test-oracle` and `desk` |
| `services/` | `sponsor` (fees of passkey accounts) and `x402-api` (the paid price API) |
| `scripts/` | Deployment, proofs and command-line tools |
| `deployments/` | What is deployed on testnet |
| `tests/` | End-to-end tests and test helpers |
| `docs/` | Documentation and recorded evidence |

- [`README.md`](../README.md): what Potosí is, who it is for and how to check it
- [`AGENTS.md`](../AGENTS.md): how to build, test and run, and the project's rules
- [`docs/app.md`](app.md): the app and the `PotosiClient` interface
- [`docs/vault.md`](vault.md), [`docs/price.md`](price.md), [`docs/bond.md`](bond.md): the contracts
- [`docs/parameters.md`](parameters.md): limits, fees and why
- [`docs/freeze.md`](freeze.md): what happens when the bond issuer freezes or claws back
- [`docs/agent.md`](agent.md): the helper and its rule
- [`docs/entry.md`](entry.md): passkey accounts and the fee sponsor
- [`docs/markets.md`](markets.md): the PTSI/USDC pool, the peg and the lending pool
- [`docs/x402.md`](x402.md): the price API paid per call in PTSI
- [`docs/cctp.md`](cctp.md): bringing test USDC from Ethereum Sepolia
- [`docs/break-it.md`](break-it.md): the attacks, five live ones and the February replay
- [`docs/verification.md`](verification.md): what each check covers and what CI runs
- [`docs/evidence.md`](evidence.md): transactions on testnet
- [`docs/market.md`](market.md): how the README's figure of USTRY on Stellar is measured
- [`docs/mainnet.md`](mainnet.md): a small run on mainnet: what blocks it, what it costs, what to sign
- [`docs/simulated.md`](simulated.md): what is a stand-in
