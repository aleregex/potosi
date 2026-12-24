# Potosí

Potosí is a digital dollar (symbol `PTSI`) issued against tokenized Treasury bonds on Stellar. Someone who holds a tokenized bond deposits it as collateral, mints PTSI for almost its value and spends it at any hour, while the bond keeps earning. Returning the PTSI gives the bond back.

## Run the demo

Requires Node 24 and pnpm. No keys, no wallet, no secrets.

```bash
pnpm install && pnpm demo
```

It builds the app, runs the whole user path on Stellar testnet with a throwaway account, printing each transaction, and then serves the app at the address it prints (http://localhost:3000 if that port is free). Open it and press **Enter the demo**. A test account with test bonds is created for you.

The testnet transactions also need the `stellar` CLI and a fresh test price (see [the one-command demo](docs/verification.md#one-command-demo)). Without either, the command says so and serves the simulated app. For development, `pnpm dev` runs the app alone.

## What works today, and what is simulated

| Piece | State |
|---|---|
| Web app, 8 screens | Runs in **mock mode**: an in-memory model of the contracts that follows the real rules and rejects what the contracts will reject |
| Bond, price and vault contracts | In progress. Not deployed |
| Anything on Stellar testnet or mainnet | Not yet |

Everything simulated is listed in [`docs/simulated.md`](docs/simulated.md). The strip at the top of every page says which mode you are in.

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm test        # unit and component tests
pnpm build
pnpm test:e2e    # end-to-end, phone and desktop widths (first time: pnpm exec playwright install chromium)
```

## Documentation

- [`docs/app.md`](docs/app.md): the app and the `PotosiClient` interface
- [`docs/parameters.md`](docs/parameters.md): limits, fees and why
- [`docs/simulated.md`](docs/simulated.md): what is a stand-in
- [`AGENTS.md`](AGENTS.md): how to build, test and run, step by step
