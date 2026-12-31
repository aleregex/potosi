# Contributing

Potosí is a testnet project. Nothing here is on mainnet, and no script sends a mainnet transaction ([docs/mainnet.md](docs/mainnet.md)).

## Run it

Needs Node 22 or 24 and the pnpm version that `packageManager` in `package.json` names. No key is needed.

```bash
pnpm install
pnpm dev      # the simulated app at http://localhost:3000
```

Every command, setting and fix is in [docs/running.md](docs/running.md).

## Before you open a pull request

A change is done only when these pass:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

A change to a contract also needs `pnpm test:contracts`, which needs only rustup. What each check covers is in [docs/verification.md](docs/verification.md).

## Rules

- Code, comments and docs are in English.
- No secrets in tracked files. Settings go in `.env` ([`.env.example`](.env.example)).
- Money rules live in `lib/potosi/pricing.ts` and `lib/potosi/mock/world.ts`. Amounts and prices are `bigint` with 7 decimals, and rounding always favors the vault. Screens never compute money themselves: they call `PotosiClient`.
- Error codes in `lib/potosi/errors.ts` are shared with the contracts. Do not renumber them.
- `README.md` is generated. Change [its template](docs/templates/README.template.md) and run `pnpm readme:figures`; never type a number there.
- A run is recorded only after it happened. Whatever is simulated, hosted or a stand-in is declared in [docs/simulated.md](docs/simulated.md).

## Reporting a problem

- **A bug or an idea:** open a plain issue.
- **A review of the contracts:** start at [docs/security.md](docs/security.md), which lists who can do what, what is accepted and the findings already open. File it as an issue titled `Outside review: <name>`, with the parts Scope, About me and Findings ([what the issue has to say](docs/running.md#recording-a-review-from-outside)). Its state is then kept in [docs/review-status.md](docs/review-status.md).

## Licence

Contributions are accepted under the [Apache License](LICENSE), the licence of the project.
