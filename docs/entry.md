# Entering with a passkey

On testnet, a visitor can create a Potosí account with a passkey (fingerprint, face or screen lock, no seed phrase) and sign the vault operations with it. A small sponsor service pays the network fee.

## What was checked first (24 December 2026)

Decision: **Path A**. The official kit and everything it needs on testnet exist and answered.

| Source | What it says |
|---|---|
| [Stellar docs: Smart wallets](https://developers.stellar.org/docs/build/guides/contract-accounts/smart-wallets) | Two TypeScript SDKs: Smart Account Kit (for OpenZeppelin smart accounts) and Passkey Kit. Launchtube is retired; use OpenZeppelin Relayer. |
| [Stellar docs: fee sponsorship](https://developers.stellar.org/docs/build/guides/transactions/fee-sponsorship) and [fee-bump transactions](https://developers.stellar.org/docs/build/guides/transactions/fee-bump-transactions) | A contract account cannot sign a transaction, so a fee-bump alone does not cover its fees. A relayer is needed: the user signs only the authorization entries and the relayer is the source account and pays. |
| [stellar/smart-account-kit](https://github.com/stellar/smart-account-kit) (commit `378d53d`) | Needs a smart account WASM hash, a WebAuthn verifier contract, a relayer for fee sponsoring, and optionally an indexer (testnet default: Mercury). It says it is unaudited. |
| [npm: smart-account-kit](https://www.npmjs.com/package/smart-account-kit) | 0.11.1, published 9 December 2026, maintained from the `stellar` repository. Depends on `@stellar/stellar-sdk` ^17.4.0, the line this app already uses. |
| [Kit deployments, 25 October 2026](https://github.com/stellar/smart-account-kit/blob/main/docs/deployments-stellar-accounts-0.8-2026-10-25.md) and [9 July 2026](https://github.com/stellar/smart-account-kit/blob/main/docs/deployments-protocol-27-2026-07-09.md) | The testnet account WASM and verifier listed below. |
| [OpenZeppelin Stellar Contracts v0.8.0](https://github.com/OpenZeppelin/stellar-contracts/tree/v0.8.0) (released 20 October 2026) and its [smart account docs](https://docs.openzeppelin.com/stellar-contracts/accounts/smart-account) | An account holds context rules; each rule has signers and policies. A passkey is an `External(verifier, key data)` signer checked by a verifier contract. A rule without policies requires all of its signers. |

Checked on testnet itself (protocol 30), with the Stellar SDK:

| Piece | Value | Check |
|---|---|---|
| Smart account WASM (stellar-accounts v0.8.0) | `c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1` | Fetched by hash; its SHA-256 matches. |
| WebAuthn verifier contract | `CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F` | Its instance runs `e63a030d0f1a1481e36059a4837c433083b33e704c1f9625b7314795b6d72b76`; that code was fetched and its SHA-256 matches. |
| Indexer | `https://testnet.mercurydata.app/rest/smart-account-indexer` | Answered. |

The SDF's hosted relayer proxy for the kit answered too, but its [rules](https://github.com/stellar/smart-account-kit/blob/main/relayer-proxy/README.md) accept only calls on the wallet itself and token transfers. It would refuse a call on the Potosí vault, so Potosí runs its own sponsor, speaking the same protocol.

## What was built

On testnet the first screen offers a test account, the visitor's own wallet and **Enter with your fingerprint or face** ([the ways in](app.md#the-ways-in)). The account gate of the Advanced pages offers **Create an account with a passkey**, **Sign in with a passkey I already have** and **Use a test account in this browser** (as before). Simulated mode is unchanged.

1. The browser asks the sponsor whether it is there, so that no passkey is made that cannot get an account.
2. Smart Account Kit creates the passkey and deploys an OpenZeppelin smart account with it as its only signer. The kit's shared deployer authorizes the deployment; its address derives from the credential id.
3. The account opens, with no bonds: one passkey prompt so far. On `/account` the visitor asks for 1,000 test bonds, which is a call to the bond's faucet signed with the passkey and paid by the sponsor like any other. **Create an account with a passkey** on an Advanced page does both at once and takes 10,000, as those pages say: two prompts.
4. For every vault operation the app dry-runs the call, the passkey signs the authorization, and the browser posts `{ func, auth }` to the sponsor. The sponsor is the source of the transaction and pays.

| Where | What |
|---|---|
| `lib/potosi/soroban/signer.ts` | The signing interface the client uses; the tab's test key is one implementation. |
| `lib/potosi/soroban/passkey/` | The other one: create, sign in, sign out, sign, and the non-secret record. |
| `lib/potosi/soroban/wallet.ts` | The visitor's own wallet extension ([app.md](app.md#the-ways-in)). |
| `services/sponsor/` | The fee sponsor. |
| `app/api/sponsor/` | The same sponsor as routes of the web app ([On the hosted site](#on-the-hosted-site)). |
| `app/first/enter-screen.tsx` | The ways in on the first screen. |
| `app/ui/account-gate.tsx`, `app/ui/passkey-bar.tsx` | The choices on an Advanced page, and the signed-in account with **Sign out**. |
| `deployments/passkey-testnet.json` | The account WASM hash, the verifier and the kit's deployer. |

The browser keeps the credential id and account address in `localStorage`, and the kit keeps those and the public key in IndexedDB. None of it is secret. The kit also asks its default indexer (Mercury) which account a passkey belongs to, so the indexer sees credential ids and addresses.

### Why there is no fee-bump

A fee-bump wraps a transaction that its source already signed. A passkey account is a contract and cannot sign a transaction, so there is nothing to wrap: the sponsor builds the transaction, is its source and pays, which is what Stellar's [fee sponsorship guide](https://developers.stellar.org/docs/build/guides/transactions/fee-sponsorship) calls a relayer. The visitor's signature covers the call itself (contract, function and arguments), so the sponsor cannot change it.

## Running it

```bash
# A funded testnet key for the sponsor. Testnet only; never a key that holds anything of value.
stellar keys generate sponsor --network testnet --fund
# The app, with the sponsor inside it
NEXT_PUBLIC_POTOSI_MODE=testnet POTOSI_SPONSOR_SECRET="$(stellar keys secret sponsor)" pnpm dev
```

In testnet mode the app asks its own `/api/sponsor` unless `NEXT_PUBLIC_POTOSI_SPONSOR_URL` names another sponsor. Without `POTOSI_SPONSOR_SECRET` that route answers 503 and the passkey entry is switched off, with a sentence that says so. The secret can also stay in the untracked `.env`.

To run the sponsor apart, as a service at `http://localhost:8787`:

```bash
POTOSI_SPONSOR_SECRET="$(stellar keys secret sponsor)" pnpm sponsor

# In another terminal
NEXT_PUBLIC_POTOSI_MODE=testnet NEXT_PUBLIC_POTOSI_SPONSOR_URL=http://localhost:8787 pnpm dev
```

List the app's origin in `POTOSI_SPONSOR_ORIGINS` when it is not `http://localhost:3000`. Passkeys need HTTPS or `localhost`, and a passkey belongs to the domain it was made on. All variables are in [`.env.example`](../.env.example). A deployed sponsor belongs behind HTTPS.

## On the hosted site

The web app can be the sponsor itself, so a hosted site needs no second host. Set two variables at the host and build again:

| Variable | Value | What it is |
|---|---|---|
| `NEXT_PUBLIC_POTOSI_MODE` | `testnet` | The sponsor is off in any other mode |
| `POTOSI_SPONSOR_SECRET` | the secret key of a funded testnet account | Pays the fees. Server only: no `NEXT_PUBLIC_` prefix, and marked as a secret at the host. Use a key made for this and nothing else |

`NEXT_PUBLIC_POTOSI_SPONSOR_URL` can stay unset: `/api/sponsor` is what it means then.

`GET /api/sponsor/health` answers 200 when the sponsor is on. Without the secret, or in another mode, it answers 503, a `POST` is refused and the passkey choices are not offered.

The site's own pages are let in without being listed: the `Origin` of a request has to name the host the request was sent to. `POTOSI_SPONSOR_ORIGINS` is needed only for pages served from somewhere else (or behind a proxy that changes the `Host` header). The limit variables of [`.env.example`](../.env.example) work as in the service.

What differs from the service on serverless hosting such as Vercel:

- **The daily caps and the per-minute limit hold per instance, not for the site.** They are counted in memory, each instance has its own count, and a count is lost when its instance is recycled. So the real ceiling of a day is higher than the table below says, by an amount the app does not control. To bound the loss, keep little in the sponsor's account.
- The fee cap of each transaction, the rule that only accounts running the passkey account code are sponsored, the list of calls and the list of contracts a call may reach do not depend on memory: they always hold.
- Instances share the sponsor's one sequence number. Two that send at the same moment can collide: one call is refused with "Try again in a moment", and nothing is paid for it.
- The caller's address is read from `X-Forwarded-For`, which Vercel sets. On a host that passes on what the client sent, the per-address limit can be dodged.

The site can also refresh the testnet prices itself, with two more keys: [running.md](running.md#prices-that-refresh-themselves).

## What the sponsor pays for, and its limits

Only two things:

- One call of the Potosí vault, PTSI or bond contract among the functions a visitor uses, with exactly one authorization, by a contract account that runs the account code above. The authorization must be for that very call, and every call under it must be a Potosí contract.
- Only if its simulation touches no contract but the account itself, the passkey verifier and Potosí's (vault, bond, PTSI, price and its sources, from `deployments/`). The code hash is not enough: whoever owns an account chooses the verifiers and policies it calls when it signs. A new contract among Potosí's has to be in `deployments/testnet.json` before the sponsor pays for a call that reaches it.
- The deployment of that account code, with one passkey signer on the known verifier, no policies, at the address derived from the passkey.

It never accepts an authorization in its own name, and it refuses to start with any network passphrase but testnet's.

| Limit | Default |
|---|---|
| Calls per account per day (UTC) | 40 |
| Calls per day, everybody together | 500 |
| Requests per minute, per origin and per address | 20 |
| Requests per minute refused on reading (not `{ func, auth }`, or not a call it pays for), per address | 20 |
| Fee per transaction | 2 XLM |

The counts live in memory: a restart clears them, and [on the hosted site](#on-the-hosted-site) each instance counts for itself. Behind a reverse proxy the per-address limit sees the proxy's address. A request refused on reading does not count against the origin, so junk cannot use up the visitors' minute. The `Origin` check stops other websites, not scripts, which can send any origin; what bounds the loss is the daily total and the fee cap. Calls that would have to be restored from archive are refused. It sends one transaction at a time, so visitors wait in line.

On 24 December 2026 the sponsor paid 0.011 XLM for an account, 0.029 XLM for its faucet call, 0.016 XLM for a deposit and 0.003 XLM for a mint.

## What is proven, and what is not

Proven by `tests/e2e/passkey.spec.ts` on testnet, at both widths, with Chromium's virtual authenticator (the whole path of the first screens is in `tests/e2e/first-path.spec.ts`, entered the same way): creating an account, taking its test bonds, locking bonds and getting dollars signed by the passkey (both transactions sent and paid by the sponsor, checked on Horizon and on the vault), signing out and back in, and a cancelled prompt at the gate, at sign-in and at a signature.

```bash
E2E_MODE=testnet pnpm test:e2e passkey.spec.ts
# The same against the standalone service instead of the app's own route
E2E_MODE=testnet E2E_SPONSOR=service pnpm test:e2e passkey.spec.ts
```

One run, 24 December 2026, account `CDJYSZ4EEGNA2EL25QL6ZYKRMD7UCPITTU3MH2DSPBNDAMCZFQ5HLNBZ`:

| Step | Transaction |
|---|---|
| Account created | [`27f46bd5…`](https://stellar.expert/explorer/testnet/tx/27f46bd5179cf1dc94c189049ace5fd69070455597fdaca3d3edc9bf9df8ae52) |
| Test bonds taken | [`4857a3a0…`](https://stellar.expert/explorer/testnet/tx/4857a3a065e1f6f00ab710897dfa5db3f530f72b836a8d11506cff5db539b147) |
| Bonds locked | [`a86b19ca…`](https://stellar.expert/explorer/testnet/tx/a86b19caaecdb23590e60fb1a36ab65936bfff0a6ce1cdcd6362dfc52da126e0) |
| Dollars minted | [`8e7bfbd8…`](https://stellar.expert/explorer/testnet/tx/8e7bfbd840884bad57fbd8fbf58dade413d72d9d4df24147405a4935cf3af2d2) |

Not proven:

- No real fingerprint reader, phone or security key was used, and no browser but Chromium.
- Signing in on a second device (which depends on the indexer) was not tried.
- Only deposit, mint, repay and withdraw were run with a passkey. Pay, sell and redeem go through the same code but were not run that way.
- Neither the kit nor the sponsor has been audited. The kit says so about itself.

## Not done

- **A second passkey as backup.** The kit can add a signer, but a second signer on the account's rule would make both required, and a separate rule would need the app to find the account and the rule from the backup passkey. Neither is direct, so it was left out. **Losing the passkey loses the account.**
- Traditional wallets and account recovery are out of scope for this pass.
- Bringing USDC from an EVM test network is a command, [`pnpm cctp`](cctp.md), not part of the app.
- The Helper screen and `pnpm keeper` were not tried with a passkey account.
