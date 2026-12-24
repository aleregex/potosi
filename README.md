# Potosí

Potosí is a digital dollar (symbol `PTSI`) issued against tokenized Treasury bonds on Stellar. Someone who holds a tokenized bond deposits it as collateral, mints PTSI for almost its value and spends it at any hour, while the bond keeps earning. Returning the PTSI gives the bond back.

## Run the demo

Requires Node 24 and pnpm. No keys, no wallet, no secrets.

```bash
pnpm install && pnpm demo
```

It builds the app, runs the whole user path on Stellar testnet with a throwaway account, printing each transaction, and then serves the app at the address it prints (http://localhost:3000 if that port is free). Open it and press **Enter the demo**. A test account with test bonds is created for you.

The testnet transactions also need the `stellar` CLI and a fresh test price (see [the one-command demo](docs/verification.md#one-command-demo)). Without either, the command says so and serves the simulated app. For development, `pnpm dev` runs the app alone.

### On Stellar testnet

The same app, with real transactions against the deployed contracts. Still no wallet: the browser creates a test account and asks for free test tokens.

A visitor can instead create an account with a passkey (fingerprint or face, no seed phrase), whose fees a small sponsor service pays. That needs `pnpm sponsor` running: see [entering with a passkey](docs/entry.md).

```bash
NEXT_PUBLIC_POTOSI_MODE=testnet pnpm dev
```

The mode is fixed when the app is built, so `pnpm build` needs the variable too. Minting needs an official price less than 96 hours old and oracle readings less than 2 hours old. `node scripts/report-nav.ts --every 30` keeps both fresh; it needs the project's test keys.

## What works today, and what is simulated

| Piece | State |
|---|---|
| Web app, 9 screens | Runs in **mock mode** by default: an in-memory model of the contracts that follows the real rules and rejects what the contracts reject |
| Bond, price, PTSI and vault contracts | Deployed on Stellar testnet, with a test bond and stand-in oracles. The agent permission, a freeze with a clawback and the exit-only mode were [run there with real transactions](docs/evidence.md) |
| Web app on testnet | A testnet mode with real transactions. Break It shows a recorded run there and simulates what you run yourself |
| Helper (`/agent`) | Turns the agent permission on and off and shows its limits. In mock mode **Check now** runs a [fixed rule](docs/agent.md#the-helpers-rule) once. On testnet `pnpm keeper` runs it [from the command line](docs/agent.md#running-the-helper-on-testnet); the screen does not |
| Swap market | A PTSI/USDC pool on Soroswap's testnet contracts, with a test USDC. [Markets](docs/markets.md) |
| Lending market | A Blend v2 pool of PTSI and Blend's test USDC on testnet, with [assumed prices](docs/markets.md#the-assumed-prices). Used from the command line; the app does not show it yet |
| Mainnet | Nothing, and the app cannot select it |

Everything simulated is listed in [`docs/simulated.md`](docs/simulated.md). The strip at the top of every page says which mode you are in.

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm test        # unit and component tests
pnpm build
pnpm test:e2e    # end-to-end, phone and desktop widths (first time: pnpm exec playwright install chromium)
pnpm test:e2e:testnet   # the same suite with real transactions on testnet, plus passkey accounts, about 3 minutes per width
pnpm sponsor     # pays the fees of passkey accounts on testnet (docs/entry.md)
pnpm break-it    # attack the deployed contracts on testnet; needs the stellar CLI and a fresh test price
pnpm keeper --demo   # the helper's rule with real testnet transactions; same needs
pnpm x402:demo   # a price API paid in PTSI with x402, proven on testnet; same needs
pnpm peg:check       # price of PTSI in the testnet pool; needs the stellar CLI
pnpm markets:demo    # move that price and bring it back by redeeming; also needs a fresh test price
pnpm markets:setup   # set up the swap and lending pools; sends nothing when they are set up
pnpm blend:demo      # borrow and repay on the lending pool; also needs a fresh test price
pnpm cctp status     # USDC from Ethereum Sepolia to Stellar testnet; also send and resume (docs/cctp.md)
```

## Documentation

- [`docs/app.md`](docs/app.md): the app and the `PotosiClient` interface
- [`docs/x402.md`](docs/x402.md): the price API paid per call in PTSI (`pnpm x402:api`, `pnpm x402:call`)
- [`docs/parameters.md`](docs/parameters.md): limits, fees and why
- [`docs/simulated.md`](docs/simulated.md): what is a stand-in
- [`docs/markets.md`](docs/markets.md): the PTSI/USDC pool, the peg and the lending pool
- [`docs/cctp.md`](docs/cctp.md): bringing test USDC from Ethereum Sepolia with CCTP
- [`AGENTS.md`](AGENTS.md): how to build, test and run, step by step
