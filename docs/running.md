# Running Potosí

The manual: requirements, modes, settings, every command, what is deployed and what to do when something fails. What Potosí is and why is in the [README](../README.md).

Potosí issues a digital dollar (symbol `PTSI`) against tokenized Treasury bonds on Stellar. Someone who holds a tokenized bond deposits it in a vault, gets PTSI for up to 90% of its value and spends it at any hour, while the bond keeps earning. Paying the PTSI back frees the bond, to be withdrawn.

Everything here runs on Stellar **testnet** or in a simulation. No script sends anything to mainnet, which the scripts only read, and no token on testnet or in the simulation has value. The app can also [be switched to mainnet](entry.md#entering-on-mainnet), with real money, where that is turned on.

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
10. [The hosted helper](#the-hosted-helper)
11. [Two of three signatures for the admin](#two-of-three-signatures-for-the-admin)
12. [Records of runs with a wallet extension and a passkey](#records-of-runs-with-a-wallet-extension-and-a-passkey)
13. [Adding a tester](#adding-a-tester)
14. [Publishing the client package](#publishing-the-client-package)
15. [Adding a builder](#adding-a-builder)
16. [Recording a review from outside](#recording-a-review-from-outside)
17. [Publishing the app](#publishing-the-app)
18. [What works today, and what is simulated](#what-works-today-and-what-is-simulated)
19. [What is not finished](#what-is-not-finished)
20. [When something does not work](#when-something-does-not-work)
21. [Repository layout and documentation](#repository-layout-and-documentation)

## Run it in one minute

Needs only Node 22 or 24 and pnpm. No keys, no wallet, no account.

```bash
git clone https://github.com/aleregex/potosi.git
cd potosi
pnpm install
pnpm dev
```

Open http://localhost:3000, press **Start** and then **Start with a test account** (**Empezar** and **Empezar con una cuenta de prueba** if your browser is in Spanish). This is the simulated mode: an in-memory model of the contracts that follows the real rules. A test account is created for you. It starts with nothing: press **Get 1,000 test USDC** (**Recibir 1.000 USDC de prueba**), and then **Buy bonds** (**Comprar bonos**), which buys them with that USDC and locks them.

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

Mainnet is not a mode: with `NEXT_PUBLIC_POTOSI_MAINNET=on`, a [switch in the app](entry.md#entering-on-mainnet) leads there.

## Settings and keys: one file

All settings, addresses and secrets live in **`.env`** at the repository root. Git never tracks it. [`.env.example`](../.env.example) is the template and documents every line.

```bash
cp .env.example .env
```

| What you want to do | What to set in `.env` |
|---|---|
| Run the simulated app | Nothing |
| Run the app on testnet | `NEXT_PUBLIC_POTOSI_MODE=testnet` |
| Use another testnet RPC server for the app | `NEXT_PUBLIC_POTOSI_RPC_URL`. Optional: there is a public default |
| Passkey accounts on testnet | `POTOSI_SPONSOR_SECRET` (a funded testnet account that pays the fees), in `.env` or at the host |
| [Prices that refresh themselves](#prices-that-refresh-themselves) on testnet | `POTOSI_SOURCES_SECRET` and `POTOSI_REPORTER_SECRET` |
| The paid price API | `X402_PAY_TO` and `X402_FACILITATOR_IDENTITY` (or `X402_FACILITATOR_SECRET`) |
| USDC from Ethereum Sepolia | `POTOSI_EVM_ADDRESS`, `POTOSI_EVM_PRIVATE_KEY` |
| Market setup, helper | `POTOSI_STELLAR_CONFIG_DIR=.potosi/stellar` and the identity names in the template |

Key files that `.env` points to by name (Stellar identities made for the project, a Solana keypair) live in `.potosi/`, also ignored by git.

Two identities are **not** in `.env`: the project admin `potosi-issuer` and the price reporter `potosi-reporter`. They live in the `stellar` CLI of whoever deployed the contracts, and scripts sign with them by name. `scripts/report-nav.ts` signs with the reporter, and with `potosi-sources` for the price sources. Deploying and the two admin attacks of `pnpm break-it` sign with `potosi-issuer` alone, **which testnet refuses since 2026-12-31: the admin needs two signatures** ([what stops working](#what-stops-working)). Run `pnpm break-it --no-admin`.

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

Getting dollars on testnet needs a fresh price: an official value less than 96 hours old and oracle readings less than 12 hours old. [The app or a scheduled job keeps them fresh](#what-keeps-testnet-alive).

## Test the published site

The one-tap test (from **Start** and the test account to the refused attempt, in both languages at phone and desktop widths) can run against a deployed site. Nothing is built or served on your machine: only the browser and the test run there, and the site pays its own fees. It creates throwaway testnet accounts through the site.

```bash
E2E_SITE=https://potosi-lemon.vercel.app pnpm test:e2e:site
```

`E2E_SITE` is the site's https address, with no path. The site must say that it was built in testnet mode, and use the contracts of this checkout's `deployments/testnet.json`, against which the test compares what it shows.

To keep a record, stop whatever you run locally for the site (a dev server, `scripts/report-nav.ts`, a sponsor), then:

```bash
pnpm record:site-run -- --site https://potosi-lemon.vercel.app --local-processes-stopped-at <ISO time with its zone> --times 3
```

It writes `docs/evidence/live-site-run.json`: each run's result and times, and the age of the three stand-in price sources on testnet before and after. It exits 1 if a run fails. Two limits of what it shows: the time the processes stopped is your word, and a newer reading afterwards does not say who wrote it, because the [Price reporter](#what-keeps-testnet-alive) workflow, when it runs, writes the same sources. The site refreshes only readings over 60 minutes old. The record has no commit of the deployment, which the site does not tell.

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
pnpm client:check        # packs the client, installs it in an empty project and runs a loan; --testnet also reads the vault
pnpm mutants             # do the tests notice small changes in the money rules? about an hour (docs/verification.md)
pnpm coverage            # which code the tests run, about 4 minutes; needs two Rust tools (docs/verification.md)
pnpm proof               # checks every claim in docs/claims.json against testnet
pnpm market:figure       # how much USTRY is on mainnet and in pools, read only (docs/market.md)
pnpm market:round-trips --check # who sold a bond for dollars and bought it back: the record, and its operations looked up on mainnet (docs/market.md)
pnpm mainnet:plan        # what a small mainnet run would cost, read only (docs/mainnet.md)
pnpm testers:add --check # checks every named tester again, on testnet and GitHub (see below)
pnpm builders:add --check # reads every recorded builder's repository again (see below)
pnpm reviews:add --check # reads the issue of every recorded review from outside again, and takes in what the reviewer confirmed (see below)
pnpm readme:figures      # writes README.md from docs/templates/README.template.md and the records, and the numbers of JUDGE.md and six pages of docs/; --check only compares; --update counts the tests again; --site after each deployment
```

### Proofs with real testnet transactions

All need the `stellar` CLI and a fresh price. Each uses throwaway accounts and exits 0 only if every expectation held.

```bash
pnpm path:testnet        # the vault path, the close line and, with the admin's key, the helper permission and a freeze. That part fails now: the admin needs two signatures (see What stops working)
pnpm break-it --no-admin # three of Break It's six attacks on the deployed contracts. Without --no-admin, two more and --record, which fail now: the admin needs two signatures
pnpm record:loan         # save the last complete testnet loan for /proof (read only)
pnpm keeper --demo       # the helper's rule (--user and --helper for a real grant)
pnpm helper              # one round of the hosted helper, for everybody who named it; needs its key in the CLI (see below)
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
pnpm client:pack         # builds the tarball of the client into dist-client/; publishes nothing
pnpm sponsor             # pays the fees of passkey accounts (docs/entry.md)
pnpm x402:api            # the paid price API and its facilitator (docs/x402.md)
pnpm x402:call           # pay for one call (--identity <name> or --throwaway)
pnpm markets:setup       # set up the Soroswap and Blend pools; sends nothing when they are set up, and refreshes Blend's price
pnpm cctp status         # USDC from Ethereum Sepolia: status, send --amount <usdc>, resume (docs/cctp.md). send spends test USDC
pnpm helper:record       # the first action that the hosted helper sent on a schedule; only reads (--run, --whose; see below)
pnpm watch:issuer        # watches the bond issuer's freezes and clawbacks (docs/issuer-monitor.md)
node scripts/report-nav.ts --once   # copy the real bond's value and refresh the oracles by hand (needs potosi-reporter and potosi-sources)
```

## What is deployed on testnet

The source of truth is [`deployments/testnet.json`](../deployments/testnet.json); `pnpm proof` checks it against the network.

<!-- figure:contracts -->

| Contract on testnet | ID |
|---|---|
| Vault: holds the bonds, issues the dollars | [`CCKHGRVGSRCVIDKZ4GKOGLFJCTH32WXMXMUC5HSJVZTQZ7NBYZYLHWC2`](https://stellar.expert/explorer/testnet/contract/CCKHGRVGSRCVIDKZ4GKOGLFJCTH32WXMXMUC5HSJVZTQZ7NBYZYLHWC2) |
| PTSI: the dollars | [`CAVP4LEDUAKR6LBU7QCXATNK5S7HAULUI5JNIGLGZP3IRUUYMBB5HDDF`](https://stellar.expert/explorer/testnet/contract/CAVP4LEDUAKR6LBU7QCXATNK5S7HAULUI5JNIGLGZP3IRUUYMBB5HDDF) |
| Price: official value, accrual, limits | [`CBVAOGRWLH4F3FE6AJAB6ZMBV2NZTY7BLFWQHPLFRZXXLTMSQGGSLPOX`](https://stellar.expert/explorer/testnet/contract/CBVAOGRWLH4F3FE6AJAB6ZMBV2NZTY7BLFWQHPLFRZXXLTMSQGGSLPOX) |
| Bond: our test bond, TBOND | [`CBRAZJWC3OQOLPF32WZXT77VLOSPDPVX5F5GMCAJEPLR3NSFEPNG3BCI`](https://stellar.expert/explorer/testnet/contract/CBRAZJWC3OQOLPF32WZXT77VLOSPDPVX5F5GMCAJEPLR3NSFEPNG3BCI) |
| Desk: a stand-in for the bond's issuer, sells TBOND for test USDC | [`CAOU4HA6Z7ZZJYR6ESW23N44O6Z5RUWVXXQNXKZBKELBH74QCQYFRJ7M`](https://stellar.expert/explorer/testnet/contract/CAOU4HA6Z7ZZJYR6ESW23N44O6Z5RUWVXXQNXKZBKELBH74QCQYFRJ7M) |
| The desk's test USDC, TUSDC: a token of ours, not Circle's | [`CACQG7HLC7YQJH3VIPVIYAU23MZYXTABYHX2SSK6V6U37AXHVD2G3EFD`](https://stellar.expert/explorer/testnet/contract/CACQG7HLC7YQJH3VIPVIYAU23MZYXTABYHX2SSK6V6U37AXHVD2G3EFD) |
| PTSI/USDC pool on Soroswap | [`CANK2YZCD2ETS5JWF4ZGYN66W4B2A4H7S5IBCVYUH3GTQQTAON5KVJDZ`](https://stellar.expert/explorer/testnet/contract/CANK2YZCD2ETS5JWF4ZGYN66W4B2A4H7S5IBCVYUH3GTQQTAON5KVJDZ) |
| PTSI and USDC lending pool on Blend | [`CC2A3BGIRQSF5ZSXG7YYR3C4B7VUKH7VEGP3RGZN7F3NSL3STBH6MZY6`](https://stellar.expert/explorer/testnet/contract/CC2A3BGIRQSF5ZSXG7YYR3C4B7VUKH7VEGP3RGZN7F3NSL3STBH6MZY6) |

<!-- /figure -->

The three price sources, stand-ins of ours:

| Stand-in for | ID |
|---|---|
| Reflector | `CBG4R3YLSNV4URCUIGPY54HNGPJRUE5QBIQMYXDASOOYLX3RYUY72AGS` |
| RedStone | `CDN6BXM7BRBQJNVTSDFHYEYQLSBRGT55RLW2SH74XAXXCQ2K5455OXCY` |
| Chainlink | `CAV3YCHN6HVCC4TUDRNDZROVI5GX4K7X6IGRTYPSVUVGBG3I2CVOEJEU` |

The bond, the price contract, PTSI, the vault and the stand-in oracles run the Wasm that the current source builds (`pnpm wasm:hashes`); `pnpm proof` compares the hash of the desk and its USDC too. The pools are Soroswap's and Blend's. The contracts before these are in [release.md](release.md#the-contracts-before).

The rules in short: borrow up to 90% of the bonds' value while the official price is under 12 hours old, falling to 80% at 72 hours and to nothing after 96; an account can be closed by anyone only if its debt is above 92% of its bonds' value 24 hours or more after it was reported. All parameters and why: [`docs/parameters.md`](parameters.md), [`docs/vault.md`](vault.md).

## What keeps testnet alive

- **The price, from the app.** With its two keys, the app refreshes the prices when a visitor arrives: [below](#prices-that-refresh-themselves).
- **The price, from a job.** The GitHub workflow [`Price reporter`](../.github/workflows/reporter.yml) is set to run `scripts/report-nav.ts` every hour and by hand from the Actions tab. On 2026-12-30, with the repository public, [a run started by hand](https://github.com/aleregex/potosi/actions/runs/52789846685) passed; no scheduled run had passed yet ([the runs](https://github.com/aleregex/potosi/actions/workflows/reporter.yml)). GitHub may start a scheduled run late, and the published site also refreshes old readings when a visitor arrives. A run copies the newest official value of a real tokenized Treasury bond, USTRY, from Stellar mainnet (read-only, no key) and refreshes the three stand-in oracles around it. The oracles' admin is `potosi-sources`, a key that can do nothing else, and the official value is signed by `potosi-reporter`. So it needs two repository secrets, `POTOSI_SOURCES_SECRET` and `POTOSI_REPORTER_SECRET` (the output of `stellar keys secret potosi-sources` and `stellar keys secret potosi-reporter`). `POTOSI_ISSUER_SECRET`, which the contracts before needed, is of no use to it now: remove it. Without the two a run does nothing and says so. If neither the job nor the app refreshes the prices for more than 12 hours, nobody can get dollars on testnet until one does; everything else keeps working.
- **The helper, from a job.** The workflow [`Helper`](../.github/workflows/helper.yml) looks after whoever named the project's helper, twice an hour, once [its key and address are set](#the-hosted-helper). The prices do not depend on it.
- **Blend's price.** The lending pool uses a price typed in by us (PTSI = USDC = 1) and stops accepting it about a day after the last refresh. `pnpm markets:setup` refreshes it once it is more than 12 hours old. Nothing does this automatically: run it before using `pnpm blend:demo`.

### Prices that refresh themselves

When a visitor opens the first screen, one of the three places or **Borrow** and a source's reading is over 60 minutes old, the page asks the app's own `POST /api/prices`. The route does one round of `scripts/report-nav.ts`, with the same code (`mirrorRound` in `scripts/lib/report-nav.ts`): it copies USTRY's newest official value if it is newer, and refreshes the three stand-in sources. The first screen says "Updating prices" in one quiet line under its button and goes on; the places say it to a screen reader only, and **Borrow** says it while there is no price to lend at. If it fails, the page says that prices are being updated and offers another try and the recorded loan. It needs no `stellar` CLI: `services/prices` signs with the SDK.

**Who may write what, on testnet** (the contracts deployed on 2026-12-31):

| Question | Answer |
|---|---|
| Who is the admin of the three stand-in sources? | `GAW5VB2H…`, for all three, and of nothing else. `GCHRG75F…` is the admin of the vault, PTSI, the price contract and the desk, and the bond's issuer |
| Who may call `report_nav`? | Only the price contract's reporter, `GA6ZN5UF…`. The contracts give that key nothing else to do |
| Can the price contract read other sources without a new deployment? | Yes: `propose_rules`, signed by its admin, in force [five days later](parameters.md#the-delay). A source's own admin is fixed when it is created |

So the web server can hold the sources' key: it is of use for nothing else. `scripts/deploy-price.sh --fresh --sources` created the sources with `potosi-sources` as their admin, and recorded its address as `accounts.sources` in `deployments/testnet.json`. To give the sources another admin, deploy others: `propose_rules` points the price contract at them, five days later.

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
pnpm prices:rehearse create --dir <folder outside the repository>   # --age 780 dates the readings thirteen hours back
pnpm prices:rehearse run --dir <folder>                             # with readings over twelve hours old: old prices, one visitor, dollars
pnpm prices:rehearse run --dir <folder> --no-keys                   # what the visitor sees when it is off
```

### The desk that sells test bonds

`/buy` sells test bonds for test USDC at the official value ([what is simulated](simulated.md#testnet)). On testnet the app offers it because `deployments/testnet.json` names a desk, deployed on 2026-12-31. **Deploying another fails while the admin needs two signatures**, and so does filling this one with one key ([what to do](#what-stops-working)). With the admin's key alone again it takes the identity `potosi-issuer`, the `stellar` CLI, rustup and an official value under 96 hours old:

```bash
pnpm desk:deploy             # checks everything and says what it would do. Sends nothing
pnpm desk:deploy --send      # fails with two signatures needed. Otherwise: a test USDC, the desk and its 100,000 test bonds; records them in deployments/testnet.json
```

Then commit `deployments/testnet.json` and publish the app again. The fee sponsor accepts the desk's two calls from the same file. Nothing else that is deployed changes. If the command stops half way, nothing was recorded and it can be run again. When the bonds run out, the page says so: the issuer creates more in the desk's balance with the bond's `mint`, which takes [two signatures](#undoing-it-and-calls-by-the-admin). To take the desk away, delete the entry `desk` and publish. A new bond or price contract hides the old desk by itself: deploy another.

`pnpm desk:rehearse --dir <folder outside the repository>` does it all on throwaway contracts, then buys as a visitor and tries every refusal. The recorded run: [evidence/desk-rehearsal.txt](evidence/desk-rehearsal.txt).

## The hosted helper

What it does and what it does not promise: [agent.md](agent.md#the-hosted-helper). The owner of the repository sets it up once, with the `stellar` CLI:

1. Make an account for this and nothing else, funded with test XLM for its fees:

   ```bash
   stellar keys generate potosi-hosted-helper --fund --network testnet
   ```

2. Save its key as the repository secret `POTOSI_HELPER_SECRET`, without showing it on the screen. Or paste it under **Settings**, **Secrets and variables**, **Actions**, **New repository secret**:

   ```bash
   stellar keys secret potosi-hosted-helper | gh secret set POTOSI_HELPER_SECRET --repo aleregex/potosi
   ```

3. Print its public address:

   ```bash
   stellar keys public-key potosi-hosted-helper
   ```

   In `deployments/testnet.json`, after `accounts`, add `"helper": { "address": "<that G... address>" },`. Then commit, merge into `main` and publish the app again.

4. In the **Actions** tab, open **Helper** and press **Run workflow**. The page of the run says how many accounts it looked at and when. The schedule runs only from `main`.

The key and the address have to be of the same account, or the run fails and says so. It also fails with an address that is no account's or that has another job in the project; the app takes an address that cannot exist for none.

By hand, `pnpm helper` makes the same round from a computer whose CLI has the identity `potosi-hosted-helper`. `--out <file>` keeps it as JSON.

**Recording the first action.** Once a run that the schedule started has sent something, within about seven days:

```bash
pnpm helper:record --run https://github.com/aleregex/potosi/actions/runs/<number> --whose owner
```

`--whose` is `owner` for an account of the author's, and otherwise `"<name or handle, and relation to the author>"`. An account that the project's records know as its own is accepted only as the owner's. Without options it lists what the helper sent. It asks GitHub about the run, which has to be of this workflow, started by the schedule, not repeated by hand, and ended; the action has to be applied while it was going. It writes `docs/evidence/helper-runs.json`, or says what is missing and writes nothing. `pnpm judge` decodes the record again, and `--live` compares the transaction with testnet.

**If the key is stolen**, delete the secret, take the address out of `deployments/testnet.json`, publish, and tell whoever named it to turn it off. Only each user can end their own permission.

## Two of three signatures for the admin

The admin of the testnet contracts, `potosi-issuer`, is a classic account that **needs 2 of 3 signatures since 2026-12-31, 08:07 UTC** ([`7811d7a9…`](https://stellar.expert/explorer/testnet/tx/7811d7a913680d64db193bb3d451ef93a2254edaafc8207501caa5c5242a7a7a)). Its own key signed with the second in [`9744093e…`](https://stellar.expert/explorer/testnet/tx/9744093e99494b5c408511e7a8df8e88c53c26bd137dce659797505c73d940aa) and with the third in [`f0c88088…`](https://stellar.expert/explorer/testnet/tx/f0c880885cfc89e529cb01766da2bbe4ddc2c3603d83e21510161d6f88335fe2), two transactions that change nothing.

**Three different people hold one key each**, on their own devices: the author and two co-signers, whom [the record](evidence/admin-signers.json) gives neutral labels and does not name. One device lost or copied signs nothing alone, and the other two still sign and can replace its key. It does not protect against two of the three agreeing: together they are the admin. Who holds each key is the owner's word: the network shows the three keys and not who holds them ([S-18](security.md#s-18)).

The rest of this section is how it was done, how to undo it and what it stopped. The commands were rehearsed first, on 2026-12-27, on a throwaway account ([transaction `34732fe1…`](https://stellar.expert/explorer/testnet/tx/34732fe17588f7bce055ca8e45acebfb01ed17e36adb0570841450cabc0fbac6)) with the `stellar` CLI 26.1.0.

> **The owner's key alone no longer signs for the admin.** `pnpm break-it` without `--no-admin` fails in its freeze attack, `node scripts/run-path.ts` fails in its freeze section, `pnpm desk:deploy --send` and the deploy scripts fail, and every call by hand takes two keys ([the list](#what-stops-working)). To run one of them: undo the change, run it and set it up again, which takes two of the three keys each way.

> **The upkeep does not depend on it.** Nothing that runs unattended can collect a second signature. The stand-in price sources have an admin of their own, `potosi-sources`, so [what refreshes them](#prices-that-refresh-themselves) goes on. The script checks that `deployments/testnet.json` records it, and warns if not.

```bash
pnpm admin:signers           # the account now, and the commands in order
pnpm admin:signers --check   # signers, weights and thresholds; exits 0 only with 3 signers and 2 of them needed. Today: "OK: GCHRG75F… needs 2 of 3 signatures"
```

The script only reads the account. It prints what to paste: the two new keys, one `set-options` transaction with all the changes, the check, a transaction per new key that changes nothing and proves that it signs, and the way back.

**With two other people**, each keeping their own key, as testnet has. With three devices of one person the steps are the same, and that person does each part on its device; it protects less, and the record has to say so. A signer needs no account and no funds.

1. Each of them, on their own computer, with the [`stellar` CLI](https://developers.stellar.org/docs/tools/cli/install-cli):

   ```bash
   stellar keys generate potosi-admin --secure-store   # the secret stays in their system's keychain
   stellar keys public-key potosi-admin                # send this line, G..., and nothing else
   ```

2. The owner, with the two public keys:

   ```bash
   pnpm admin:signers --second-key <G of the second> --third-key <G of the third>
   ```

   and pastes what it prints, in order. The first block names the two public keys (`stellar keys add --public-key`), the second adds both as signers with the three thresholds at 2 (`"status": "SUCCESS"`), the third is `pnpm admin:signers --check` (`OK: <address> needs 2 of 3 signatures`). The fourth is pasted in pieces, one person at a time: up to the line that writes `prove-potosi-admin-2.xdr`, send that file, and paste the `stellar tx send` line once the signed one is back; then the same with `3`. The `.xdr` files hold no secret and can be deleted afterwards.

3. Each of them, with the file that was sent:

   ```bash
   stellar tx sign --sign-with-key potosi-admin --network testnet prove-potosi-admin-2.xdr > signed-potosi-admin-2.xdr
   ```

   (the third uses the `3` in both names; with a wallet extension, see [below](#if-a-signer-uses-a-wallet-extension-instead-of-the-cli)) and sends `signed-….xdr` back. The owner runs `stellar tx send --network testnet signed-potosi-admin-2.xdr` and expects `"status": "SUCCESS"`. A file stops being valid once the admin has sent anything else. If the CLI says `transaction submission timeout`, the fee was too low for how busy testnet was: build the transaction again with a higher `--inclusion-fee`, in stroops. The printed contract calls and deploys carry none, and take the same option.

4. Record it. The name and the relation to the author are as the owner types them, and are published:

   ```bash
   pnpm admin:signers --record \
     --holder "<G of the admin>:<name or label>:author" \
     --holder "<G of the second>:<name or label>:<relation to the author>" \
     --holder "<G of the third>:<name or label>:<relation to the author>"
   ```

   Nobody has to be named: a neutral label is accepted, such as `"<G...>:signer 2:a co-signer, not named"`. The three public keys are public either way, on the account itself. **A label must not say or suggest that a key is somebody else's when the owner holds it**: write then `signer 2:the author's own second key`.

   It refuses unless testnet shows exactly those three with 2 needed, finds the transaction that set them and writes `docs/evidence/admin-signers.json`. Commit the file. `pnpm judge` then checks that the recorded transaction, signed by the admin's key, adds those two keys and sets the thresholds; `pnpm judge --live` that testnet still shows the three signers. Neither can tell who holds a key, or that the three are kept in three places: that is the word of whoever recorded it.

### If a signer uses a wallet extension instead of the CLI

[Stellar Lab](https://lab.stellar.org) signs with a wallet extension, Freighter among them, in the place of `stellar tx sign` in step 3. The owner's commands stay the same. The other person installs nothing else, and **never types a secret key**: the Lab also has a tab for that, and it is not the one to use.

1. The signer sets Freighter to **Testnet**, chooses the account that will sign and sends the owner its public address, `G...`. The account needs no funds.
2. The owner runs `pnpm admin:signers --second-key <G...> --third-key <G...>` and pastes what it prints, up to the line that writes `prove-potosi-admin-2.xdr`. Then, instead of the file, the owner can send a link that opens the Lab on testnet with the transaction in it:

   ```bash
   node -p '"https://lab.stellar.org/transaction/cli-sign?" + new URLSearchParams({ networkPassphrase: "Test SDF Network ; September 2015", xdr: require("node:fs").readFileSync("prove-potosi-admin-2.xdr", "utf8").trim() })'
   ```

   Without the link, the signer chooses **Testnet** at the top of [Import transaction](https://lab.stellar.org/transaction/import) and pastes the text of the file.
3. The signer reads the operations shown. The proof has one, **Bump sequence** to 0, which changes nothing. The Lab says "All required signatures are included. You can proceed to submit": it does not look at the 2 of 3. **Do not submit.** Press step **2, Sign transaction**, on the list of steps, then the tab **Wallet extension**, **Sign with wallet**, **Freighter**, and confirm in the extension.
4. Two rows must be listed now, the owner's signature and one marked "Existing signer (unverified)". Under **Signed transaction**, the signer changes **JSON** to **XDR**, presses the copy button beside it and sends the text to the owner.
5. The owner saves that text as `signed-potosi-admin-2.xdr` and sends it as in step 3: `stellar tx send --network testnet signed-potosi-admin-2.xdr`. It holds both signatures, so there is nothing to combine.

**If only the signer's row is there**, or the owner has not signed yet, the owner adds the missing signature to what came back, because `stellar tx sign` appends to the ones there are:

```bash
stellar tx sign --sign-with-key potosi-issuer --network testnet signed-potosi-admin-2.xdr | stellar tx send --network testnet
```

Before that, compare the transaction hash that the CLI prints with the one the Lab showed: the owner should sign only what the owner built. `stellar tx sign --sign-with-lab` is not a way back to the CLI: [its page](https://developers.stellar.org/docs/build/guides/cli/tx-sign) says that the transaction then has to be sent from the Lab.

**Where this comes from.** That the Lab signs with the extension and gets the signed XDR back: [Stellar's guide](https://developers.stellar.org/docs/build/guides/freighter/sign-soroban-xdrs), which calls the extension Varial, its new name. The link is in no guide that we found: it is the page the CLI's own `--sign-with-lab` opens, read in [the Lab's source](https://github.com/stellar/laboratory/blob/main/src/app/%28sidebar%29/transaction/cli-sign/page.tsx), and could change; pasting does not depend on it. **What was tried**, on 30 December 2026, on the published Lab, with a throwaway testnet account that needs 2 of 3 and the CLI 26.1.0: both orders ended in `"status": "SUCCESS"` with two signatures, the owner first ([`0e81c965…`](https://stellar.expert/explorer/testnet/tx/0e81c9650f2bf1d826bfdab311be93c07c79ef024f2894081a70905380d9b4be)) and the wallet first ([`f0bb73f7…`](https://stellar.expert/explorer/testnet/tx/f0bb73f7a3b969dccd3104a3f155f27af485a2862cdd962c7c9b23d09593c00a)). **What was not:** the extension itself. A stand-in answered in its place, as in our tests.

### Undoing it, and calls by the admin

**To undo** on testnet, run `pnpm admin:signers` with the same `--second-key` and `--third-key` and paste the block titled **Undo**. It takes two signatures: the second of the three signs the file as in step 3. Then delete `docs/evidence/admin-signers.json`, or `pnpm judge --live` fails, as the claim `admin-two-of-three` of `pnpm proof` does until the change is made again, and set [S-18](security.md#s-18) back to open.

A contract call that asks for the admin's `require_auth` is covered by the signatures of the transaction when the admin is its source, at the account's [medium threshold](https://developers.stellar.org/docs/learn/fundamentals/contract-development/authorization). So it takes two steps more: build, simulate, sign, sign, send. Exactly two signatures: with one the network answers `TxBadAuth`, with three `TxBadAuthExtra`. To sign on two computers, save the output of the first `tx sign` to a file and send the file. It stops being valid once the admin has sent anything else.

Three keys on one computer protect very little: whoever gets into it has all three. Keep them in three places, and make the two new ones where they will live: only their public addresses are needed to add them. Lose two and the contracts have no admin for good, because none can replace it.

### What stops working

Every script below signs as `potosi-issuer` alone, which testnet refuses since 2026-12-31.

| What | What it signs | With 2 of 3 | What to do |
|---|---|---|---|
| `pnpm break-it` | Freeze and release in one attack | Exits 1, with nothing left frozen. `--record` cannot record a full run | `pnpm break-it --no-admin`. For a full run, undo, run, set it up again |
| `node scripts/run-path.ts` (`pnpm path:testnet`) | Freeze, clawback, release and exit-only | Exits 1 in the section "agent and freeze" | Without the identity in its CLI config it skips the section, as `pnpm demo` does |
| `scripts/deploy-bond.sh`, `deploy-price.sh`, `deploy-vault.sh` | Deploys and setup | Fail at the first transaction | Undo first, or deploy with another admin |
| `pnpm desk:deploy --send` | A test USDC, the desk and its bonds | Fails at the first transaction. Without `--send` it still passes, since it signs nothing | Undo first. `desk:rehearse` uses its own key and keeps working |
| More bonds for the desk (`mint`), or the desk's `withdraw_bonds` and `withdraw_usdc` | One call | Refused with one signature: once the desk runs out of bonds, filling it takes two keys | The two steps above |
| By hand: `pause`, `set_exit_only`, `suspend_reporter`, `propose_rules`, `freeze` and the rest | One call | Refused with one signature | The two steps above |

Keeps working, because it uses other keys or none: the app, its sponsor and its price route (which refuses the admin's key anyway), `pnpm demo`, `pnpm test:e2e` and `test:e2e:testnet`, `pnpm proof`, `pnpm judge`, `accrual`, `peg:check`, `markets:setup`, `markets:demo`, `blend:demo`, `mainnet:rehearse`, `prices:rehearse`, the x402 and CCTP commands, `keeper`, the `record:*` commands and `watch:issuer`. On testnet all of them that need dollars still need fresh prices: [what keeps them so](#what-keeps-testnet-alive).

## Records of runs with a wallet extension and a passkey

The automated tests use a stand-in that answers in the place of the wallet extension or of Pollar, and a simulated passkey reader. A run by a person with the real thing is recorded from the public ledger. The script needs no key: nothing is signed or sent. There are five kinds:

| `--kind` | How the account entered | Where |
|---|---|---|
| `pollar-google` | **Continue with Google** | The published site |
| `pollar-wallet` | **Use my wallet** | The published site |
| `pollar-passkey` | **Use my fingerprint or face** | The published site |
| `wallet` | **Connect my wallet**, the app's own | A run without a key of Pollar's |
| `passkey` | **Enter with your fingerprint or face**, the app's own | A deployment without a key of Pollar's, at the address of the published site: a passkey signature names its site |

### Through Pollar

On https://potosi-lemon.vercel.app/login, once for each of the three:

1. Enter with the button of the table. For **Use my wallet**, set the extension to testnet first, and choose it in the list. For **Use my fingerprint or face**, choose **Create one** the first time.
2. **Get 1,000 test USDC**, then **Buy bonds**, which buys them and then locks them: two confirmations. In **Loan**, **Borrow**. Then **Pay back** with **Max**, and on that receipt **Unlock my bonds** with **Max**. All of it is needed, in one account.
3. Copy the account's address, which starts with `G` (**Home**, **Receive**, **Copy the address**), and run the one that fits, in a clone:

   ```bash
   pnpm real-run:record --kind pollar-google --account <G...> --by "<name or handle>" --device "<phone, browser>" --site https://potosi-lemon.vercel.app
   pnpm real-run:record --kind pollar-wallet --account <G...> --by "<name or handle>" --device "<browser, extension and version, computer>" --site https://potosi-lemon.vercel.app
   pnpm real-run:record --kind pollar-passkey --account <G...> --by "<name or handle>" --device "<phone, browser, what was touched>" --site https://potosi-lemon.vercel.app
   ```

`--site` is where you say you made it. A run on any other site is refused. The record keeps two things apart:

| In the record | What it holds | Who says so |
|---|---|---|
| `transactions`, `ledger.fees` | The four transactions, signed by the account, and for each one who paid the network, how much, and whether that was the account itself or another one | The ledger. `pnpm judge` computes it again from the envelopes and results |
| `stated` | That it was Google, a wallet or a passkey, that it was through Pollar, that an account which paid for another is Pollar's, who made the run, on what device and on which site | Whoever recorded it. The ledger does not show it |

For Google and the passkey another account has to have paid every fee, as Pollar does for the wallets it keeps. For an own wallet either is accepted, and the record says which. A loan is recorded one way only: the same transactions under a second kind are refused. The deposits that [entry.md](entry.md#signing-in-through-pollar) lists as made at `localhost` never count.

### The app's own ways in

The published site has a key of Pollar's, so it does not offer these two. They need an app [without that key](app.md#the-ways-in):

1. **I have a wallet, or I use my fingerprint**, then **Connect my wallet**, with the Varial (Freighter) extension set to testnet, or **Enter with your fingerprint or face**, on a device with a reader or a security key.
2. The same loan as above.
3. Copy the address, which starts with `C` for a passkey, and run:

   ```bash
   pnpm real-run:record --kind wallet --account <G...> --by "<name or handle>" --device "<browser, extension and version, computer>"
   pnpm real-run:record --kind passkey --account <C...> --by "<name or handle>" --device "<phone or computer, browser, what was touched>"
   ```

### What each one prints, and what it shows

Each prints the four transactions and `recorded the … run of … in docs/evidence/real-runs.json`, or says which step it did not find and writes nothing. Run it within about seven days of the loan: after that the public RPC no longer has it. To try a command without touching the record, add `--out <another file>`. Commit `docs/evidence/real-runs.json`.

**What the checks can tell.** `pnpm judge` decodes the transactions: bonds set aside, dollars out, everything given back and every bond withdrawn, in that order, on the deployed vault, signed. For a wallet, and for every run through Pollar, each was sent by the account and was valid for longer than the minute that the app's test account gets. Through Pollar, also who paid. For the app's passkey, each was paid by a sponsor and its passkey signature was made on the published site, not on a copy on somebody's computer. `pnpm judge --live` compares them with testnet, and checks that the passkey account runs the account code of this project. **What they cannot tell:** that an extension held the key, that a real reader and not a simulated one signed, that Google or a passkey opened a wallet that Pollar keeps, who did it or on what device. Those are the word of whoever is named.

**After recording a run through Pollar**, add its row to the table "Whole loans on the published site" of [entry.md](entry.md#signing-in-through-pollar), and correct what the README's template says is not recorded.

**After recording one of the app's own**, two lines of this page under [What is not finished](#what-is-not-finished) can be rewritten, each only for the run that was recorded. The README has both in one line, which starts **One loan made with a real passkey is recorded**: change it in its template, `docs/templates/README.template.md`, to say only what is still missing, and run `pnpm readme:figures`.

The line that starts **A wallet of your own** becomes:

```markdown
- **A wallet of your own** made a whole loan on testnet with the extension itself ([the record](evidence/real-runs.json), which `pnpm judge --live` compares with testnet). That it was the extension is the word of whoever ran it. The automated test still answers in its place ([what that covers](simulated.md#testnet)).
```

The line that starts **The app's own passkey accounts** becomes:

```markdown
- **Passkey accounts**, opened with a fingerprint or face instead of a seed phrase, have [no backup passkey](entry.md#not-done): losing the passkey loses the account. Our sponsor, which pays their fees, is not audited either. One whole loan with a real passkey [is recorded](evidence/real-runs.json); that the reader was real is the word of whoever ran it ([what else is proven](entry.md#what-is-proven-and-what-is-not)).
```

Then also correct the same statement in [simulated.md](simulated.md#testnet) (the row "A connected wallet") and in [entry.md](entry.md#what-is-proven-and-what-is-not).

## Adding a tester

For the owner. It needs a network and no key.

What to ask of a tester, on https://potosi-lemon.vercel.app. Without step 5 the loan is not complete, and the command below refuses it:

1. **Start**, then **Enter without signing in**.
2. **Get 1,000 test USDC**, then **Buy bonds** and the button with the amount. It takes two steps, which the screen names: the bonds are bought, and they are locked. Then **Done**.
3. **Loan**, **Borrow**, and the button with the amount. Then **Done**.
4. **Pay back**, all of it.
5. On that receipt, **Unlock my bonds** and not **Done**; then the button that unlocks them all.
6. On the last receipt, **Say it on GitHub**. Whoever closed it finds the same link at the foot of `/free`, in the same browser. It needs a GitHub account: GitHub asks whoever is not signed in to do so first, and then opens a new issue of this repository, in English, with their account already written. **Tick the box beside the link first** (to agree to be named by their GitHub user name): without it the issue does not hold the sentence that agrees, and the command below refuses it. They press the button that creates it.

Then, with the number of that issue:

```bash
pnpm testers:add --issue 12 --relation "a classmate"
```

The sentence of the issue need not be the app's word for word: it is enough that it holds the words that agree to be named by the GitHub user. A sentence that says it does not agree is refused.

For somebody who sent you the sentence, or told you, and agreed to be named:

```bash
pnpm testers:add --name "Their name" --account G… --relation "a classmate" --source "in person, at the workshop"
```

Leave out `--relation` or `--source` if you do not know: it is recorded as "not stated". `--said "…"` keeps their own words. `--dry-run`, with either form, prints the entry and `dry run: nothing was written`: try it first.

The command reads testnet and refuses an account that is ours, or that did not finish its loan, naming the step that is missing. It writes `docs/evidence/testers.json` and brings `docs/evidence/accounts.json` up to date. Then:

```bash
pnpm readme:figures      # the README says how many testers are named
pnpm judge --live        # checks the entry again
```

and commit `README.md` and `docs/evidence`. `/accounts` shows the new name after the next deployment. To take somebody out, delete their entry and run `pnpm record:accounts` and `pnpm readme:figures`. What an entry proves, and what it does not: [evidence.md](evidence.md#named-testers).

## Publishing the client package

For the owner. **It has not been done:** `@aleregex/potosi-client` is not on the npm registry. It needs the npm account `aleregex`, which owns the scope `@aleregex`; with another account, change `PACKAGE_NAME` in `scripts/lib/client-package.ts` and every place that names the package (`git grep potosi-client`). A published version can never be published again with other content, and npm limits taking one back.

```bash
git switch main && git pull && pnpm install
pnpm client:check --testnet          # must end with "client:check passed, testnet read included"
pnpm client:pack                     # prints the tarball's path, in dist-client/
npm view @aleregex/potosi-client     # before the first time: E404, the name is free
npm publish ./dist-client/aleregex-potosi-client-0.1.0.tgz --access public --dry-run   # what would go up; publishes nothing
npm login                            # as aleregex; npm asks for the second factor
npm publish ./dist-client/aleregex-potosi-client-0.1.0.tgz --access public
npm view @aleregex/potosi-client     # now shows the version
```

The dry run must name `@aleregex/potosi-client`, the version, `LICENSE`, `NOTICE`, `README.md`, `package.json` and otherwise only files under `dist/`, and end with `+ @aleregex/potosi-client@0.1.0`. It needs no login. Keep the `./`: without it npm takes the path for a repository on GitHub and fails.

**After publishing**, check that a stranger can install it, in an empty folder outside this repository:

```bash
cd "$(mktemp -d)" && npm init -y && npm install @aleregex/potosi-client @stellar/stellar-sdk
node --input-type=module -e 'import { testnetBackend } from "@aleregex/potosi-client/testnet"; console.log(await testnetBackend({ sponsorUrl: null }).client(null).price())'
```

It prints the price that the testnet contracts give. Look also at https://www.npmjs.com/package/@aleregex/potosi-client: the licence, Apache-2.0, the link to this repository and the README. If `npm view` still answers E404 right after publishing, wait a minute and ask again.

The version is that of `package.json`: raise it there before publishing again, and after a redeployment of the contracts, whose addresses the package holds. Afterwards, correct the sentences that say it is not on the registry: in [README.md](../README.md), in [market.md](market.md#who-adopts-it) and here.

## Adding a builder

For the owner. It needs a network, git and no key or account.

```bash
pnpm builders:add --repo https://github.com/somebody/their-app --name "Their name" --built "a savings app" --relation "a classmate"
```

The command clones the repository into a temporary folder without signing in and without checking out or running anything, and refuses it when it is not public over https, is under the name of this repository's owner, has no `package.json` that lists `@aleregex/potosi-client`, or no source file that imports it. `--built` and `--relation` are recorded as "not stated" when left out; `--dry-run` writes nothing. `pnpm builders:add --check` reads every entry again, and says `OK: no builder is recorded yet` while there is none. The repository has to install the package, so [publish it](#publishing-the-client-package) first, or have them install the tarball. Then `pnpm judge --live`, and commit `docs/evidence/builders.json`. To take somebody out, delete their entry. What an entry shows and what it does not: [evidence.md](evidence.md#builders).

## Recording a review from outside

For the owner. It needs a network, git with the full history, and no key or account. The reviewer opens a plain issue titled `Outside review: <name>` and writes all of it, in three parts: **Scope**, **About me** and **Findings**. Then:

```bash
pnpm reviews:add --source https://github.com/aleregex/potosi/issues/12 --name "Their name" --relation "a classmate" --dry-run
```

It reads the issue through GitHub's public API, without a token (`GITHUB_TOKEN` or `GH_TOKEN`, if set, only raises the hourly limit), and prints the entry. Without `--dry-run` it writes it to `docs/evidence/reviews.json`, with every finding open and numbered `R1-1`, `R1-2` for the first review, `R2-1` for the second. The text of the issue is copied, never followed or run.

It refuses, and says why, when:

- the author is the owner of the repository, or GitHub says that they can write to it (`OWNER`, `MEMBER` or `COLLABORATOR`);
- the issue does not say one of these: the commit read; what was read or run, and what was not covered; how long it took; the relation to the author, and with "yes" or "no" whether they were paid; how they agree to be named, which has to be the `--name` given;
- the commit is not in this repository;
- a finding is not a heading of the third level, is numbered out of order, or lacks its severity or its place.

`--read "<in short>"` gives fewer words for `README.md` than the reviewer's own on what they read, which it shows otherwise.

What the project answers goes in one finding at a time:

```bash
pnpm reviews:add --set R1-3=fixed --commit <sha> --test "tests/unit/a.test.ts::name of the test" --command "pnpm exec vitest run tests/unit/a.test.ts"
pnpm reviews:add --set R1-7=accepted --reason "why it stays"
pnpm reviews:add --severity R1-7="Low" --reason "why ours is another"   # the reviewer's stays beside it
```

The states are `open`, `fixed`, `accepted`, `not true today`, `not true` and `waiting for the contract release`. `fixed` is refused without a commit in the history of the branch, a test that exists (the file, and the name in it) and its command, which is shown and never run. `accepted` and the two of `not true` need `--reason`. None of these asks the network.

`pnpm reviews:add --check` reads every issue again. It exits 1 and says what changed when the author edited what is recorded, or when GitHub does not answer. It moves to `confirmed by the reviewer` the findings that a comment of theirs confirms ([the exact rule](review-status.md)), and prints under `READ IT YOURSELF` the comments that come close and do not count. `--dry-run` goes with any of these.

After each change:

```bash
pnpm readme:figures      # README.md, security.md and review-status.md say what the record says
pnpm judge --live        # reads each issue once more
```

and commit `README.md`, `docs/security.md`, `docs/review-status.md` and `docs/evidence/reviews.json`. What an entry shows, and what it does not: [evidence.md](evidence.md#reviews-from-outside).

## Publishing the app

The app is a standard Next.js build and deploys to Vercel as is.

| Setting on the host | Value |
|---|---|
| `NEXT_PUBLIC_POTOSI_MODE` | `mock` (default) or `testnet`. Changing it needs a new build |
| `NEXT_PUBLIC_POTOSI_SPONSOR_URL` | Only to use a sponsor service that runs apart: its public address. Unset, the app asks its own `/api/sponsor` |
| `NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY` | On testnet, the publishable key of a test app of Pollar (`pub_testnet_…`): `/login` then offers Google, a wallet and a passkey through it ([entry.md](entry.md#signing-in-through-pollar)). The site's address has to be listed in Pollar's dashboard. Unset, `/login` offers the app's own ways in. Changing it needs a new build |
| `NEXT_PUBLIC_POLLAR_MAINNET_PUBLISHABLE_KEY` | **Real money.** The publishable key of a mainnet app of Pollar (`pub_mainnet_…`): signing in on mainnet with Google, a wallet or a passkey, and [bolivianos](entry.md#bolivianos-with-real-money) in Receive and Send. It counts only with `NEXT_PUBLIC_POTOSI_MAINNET=on`. The site's address has to be listed in Pollar's dashboard. Changing it needs a new build |
| `POTOSI_SPONSOR_SECRET` | For the app's own passkey accounts: the secret key of a funded testnet account that pays the fees. Server only, never `NEXT_PUBLIC_`. Without it the passkey entry is off; wallets and **Start with a test account** still work |
| `POTOSI_SOURCES_SECRET`, `POTOSI_REPORTER_SECRET` | For [prices that refresh themselves](#prices-that-refresh-themselves). Server only |

The sponsor runs inside the app ([`docs/entry.md`](entry.md#on-the-hosted-site)); its daily caps then hold per server instance. It can also run apart, as the long-running service `pnpm sponsor` on a host that stays up, with `POTOSI_SPONSOR_SECRET` and the app's address in `POTOSI_SPONSOR_ORIGINS`.

**The video.** Its link goes in the first lines of the README, beside the site's. Put its https address in `docs/templates/video.json`, as `{ "url": "https://…" }`, and run `pnpm readme:figures`. While it is `null` the README says nothing about a video.

No secret belongs in a `NEXT_PUBLIC_` variable: those are sent to the browser. `pnpm build` fails if the output holds a secret key.

## What works today, and what is simulated

| Piece | State |
|---|---|
| Web app | Runs simulated by default and on testnet with real transactions |
| Bond, price, PTSI and vault contracts | Deployed on testnet with a test bond and stand-in oracles. The helper permission, a freeze with a clawback and the exit-only mode were [run there](evidence.md) |
| Break It | Live in the simulation, and on testnet [from the visitor's browser](break-it.md#live-on-testnet), on contracts of their own. A recorded run is shown when testnet does not let the live one finish. `pnpm break-it` runs attacks from the command line |
| Helper (`/agent`) | Turns the permission on and off and shows its limits. In the simulation **Check now** runs a [fixed rule](agent.md#the-helpers-rule) once. On testnet the screen can run it with a key made in the tab, `pnpm keeper` runs it from the command line, and [a job of ours](#the-hosted-helper) for whoever names our helper, once it is set up |
| The app's own passkey accounts | Only where there is no key of Pollar's: the published site offers [Pollar's passkey](entry.md#signing-in-through-pollar). Create, deposit, get dollars, sign out and in, with a fee sponsor. Tested with a virtual authenticator only. No backup passkey: losing it loses the account |
| Swap market | A PTSI/USDC pool on Soroswap's testnet contracts with a test USDC. [Markets](markets.md) |
| Lending market | A Blend v2 pool with [assumed prices](markets.md#the-assumed-prices). The Lending screen uses it |
| USDC from Ethereum | One real transfer over CCTP from Sepolia, command line only. That USDC is not used by anything else here yet |
| Closing an account over the 92% line | Exercised on testnet on separate contracts, with a 60 s delay instead of 24 h ([security.md](security.md#shown-on-testnet)). Never on the shared vault. The app shows it [simulated, on Break It](break-it.md#closing-a-loan-over-the-line) |
| Mainnet | Contracts deployed, capped and unaudited, and [a first run](mainnet-run.md) with the author's own money. The app switches to it on the published site. One key is the admin, the first loan is still open, and selling USTRY has not been signed from the app |

Every stand-in is listed in [`docs/simulated.md`](simulated.md). Recorded outputs of the testnet proofs are in [`docs/evidence/`](evidence).

## What is not finished

- **Closing a loan over the 92% line** has contract tests, and Break It shows it [as a simulation](break-it.md#closing-a-loan-over-the-line). It has run on testnet only [on an earlier version of the contracts, with a delay of a minute instead of a day](security.md#shown-on-testnet): the ones of today accept no delay under a day.
- **Leaving without a price, with an empty reserve.** The app's emergency exit pays from the vault's reserve only: taking the bonds of a loan when the reserve is empty is called [from the command line](release.md#what-changed).
- **A real weekend.** Break It uses the age the price has at that moment. [The weekend case](break-it.md#live-on-testnet) is only in the contract tests.
- **New dollars depend on prices we write ourselves.** The three sources on testnet are stand-ins, refreshed by the published site when a visitor finds them over an hour old, with a key that can do nothing else. It has done so with every local process stopped, and the whole path then passed against it ([the record](evidence/live-site-run.json), [what keeps testnet alive](#what-keeps-testnet-alive)). With no visitor for 12 hours, the next one waits for the refresh.
- **The helper**, a key you may allow to add your bonds or pay back for you, runs on testnet from the screen or [from the command line](simulated.md#the-helper-on-testnet). The one that watches by itself is [a scheduled job of ours](#the-hosted-helper), with no promise of being in time, and no action it sent on a schedule is recorded yet.
- **The app's own passkey accounts**, opened with a fingerprint or face instead of a seed phrase, have [no backup passkey](entry.md#not-done): losing the passkey loses the account. They run only where there is no key of Pollar's, so not on the published site. Our sponsor, which pays their fees, is not audited either. They were tested [only with a simulated reader](entry.md#what-is-proven-and-what-is-not). The one loan recorded with a real passkey is the author's own, not a tester's, and went [through Pollar](entry.md#signing-in-through-pollar).
- **The main way in is a release candidate.** Pollar's packages are pinned to one version of it, and signing in depends on Pollar's service. [Entering without signing in](entry.md#signing-in-through-pollar) does not.
- **A wallet of your own** was tested with a stand-in that answers in the extension's place. [No run with the extension itself is recorded](simulated.md#testnet), neither the app's own way in nor through Pollar.
- **One dollar for several bonds.** A vault holds one bond, and PTSI accepts one vault for ever, so each bond would have its own dollar. [The design](several-bonds.md) needs a new release.
- **Who may hold the bond.** USTRY's terms exclude US persons, and whether a contract may hold it for several people is an open question for the issuer and a lawyer ([mainnet.md](mainnet.md#the-bond)). We have not read the terms of the other bonds: "can hold" is about their code ([the second ring](market.md#ring-2-the-same-network)).
- **The random tests of the vault** have no helper, pause or fall in the official value ([what they do not reach](security.md#fuzzing)). The long version is set to run on GitHub every night and by hand ([what has run there](verification.md#what-ci-runs)).

What the contracts do not defend against: [security.md](security.md#not-defended-and-accepted), with the [open findings](security.md#open-findings).

## When something does not work

| Symptom | Cause and fix |
|---|---|
| `Module not found: Can't resolve 'smart-account-kit'` (or any module) | Dependencies changed since your last install. Run `pnpm install` |
| On testnet, getting dollars is refused or a script says the price is stale | The oracle readings are older than 12 hours. On a site with the two price keys, open the first screen and it refreshes them. Otherwise run `node scripts/report-nav.ts --once` with the two admin identities (or start the [Price reporter workflow](#what-keeps-testnet-alive) by hand) |
| "Prices are being updated" stays on the screen | `/api/prices` is off or failing. 503: a key is missing or refused. 502: the server log says which call failed; "may not call set_price" means that the sources still have [another admin](#prices-that-refresh-themselves) |
| The app shows the wrong mode | The mode is read at build or start. Change `.env` (or the host's variable), then restart `pnpm dev` or rebuild |
| **Pollar, the service people sign in with, is not answering**, on `/login` | The service is down, or its dashboard does not list the address of the site. On a computer of your own, list `http://localhost:3000` and open that one. **Enter without signing in** works meanwhile |
| The fingerprint entry is off on `/login` | Not on testnet mode, or no sponsor: set `POTOSI_SPONSOR_SECRET` and start again (`/api/sponsor/health` should answer 200) |
| "The service that pays the network cost is not answering" | `NEXT_PUBLIC_POTOSI_SPONSOR_URL` names a sponsor that is not running. Remove it to use the app's own, or start `pnpm sponsor` |
| **Start with a test account** says that the account could not be created | Friendbot, the testnet service that creates accounts, did not answer twice in a row. Press **Try again**: it goes on with the same account |
| `pnpm blend:demo` fails on a stale price | Run `pnpm markets:setup` first |
| `pnpm test:e2e` cannot find a browser | `pnpm exec playwright install chromium` |
| A testnet command says `stellar` is missing | Install the `stellar` CLI |
| `pnpm break-it` cannot sign two attacks | They sign as `potosi-issuer` alone, and the admin needs two signatures. Use `pnpm break-it --no-admin` |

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
- [`docs/roadmap.md`](roadmap.md): from testnet to real dollars, step by step, with what opens and closes each one
- [`docs/break-it.md`](break-it.md): the six attacks, live on testnet and simulated
- [`docs/verification.md`](verification.md): what each check covers and what CI runs
- [`docs/evidence.md`](evidence.md): transactions on testnet
- [`docs/market.md`](market.md): how the README's figure of USTRY on Stellar is measured
- [`docs/mainnet.md`](mainnet.md): a small run on mainnet: what blocks it, what it costs, what to sign
- [`docs/simulated.md`](simulated.md): what is a stand-in
