# Entering

On testnet a visitor signs in [through Pollar](#signing-in-through-pollar) where the app has a key of it, and otherwise with a test account, a wallet or a passkey of the app's own. Entering with a test account works in both.

**The published site has that key, so the passkey it offers is Pollar's.** The app's own passkey account runs only where there is no key of Pollar's, such as a copy on your computer. The rest of this page, after Pollar, is about that account.

## Signing in through Pollar

[Pollar](https://docs.pollar.xyz/) is an outside service that the app uses for wallets, identity checks and local ramps, as another app would use Privy. It was chosen because it is native to Stellar and has ramps in local money. The author works with Pollar. With `NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY` set to the publishable key of a test app, `/login` offers Google, the visitor's own wallet and a passkey ([the buttons](app.md#the-ways-in)). The app then shows Pollar's passkey and not its own, whose code, tests and sponsor stay as they are and work in a run without the key. Keys that do not start with `pub_testnet_` are ignored, and no secret key of Pollar is used anywhere.

**Who holds the key.** With Google and with a passkey the wallet is made and kept by Pollar's service, on the test network: it is not in the visitor's hands. A passkey approves each signature, which Pollar then makes. With the visitor's own wallet the key never leaves it. The profile says which it is.

**What is signed.** The app builds each call and dry-runs it, as for any other account. Pollar signs it, or has the wallet sign it (`lib/potosi/soroban/pollar.ts`). The app compares what comes back with what it asked for, and sends nothing if they differ. Pollar sends it, and the app reads the result from the ledger. A call is valid for five minutes, like one that a wallet has to approve: the longest signature measured took 11.9 seconds, with a fingerprint, and a person may need longer. Two operations behind one button are two signatures, and with a passkey the device asks twice.

**Who says yes.** Pollar may ask for a yes before it signs, and always does before a passkey. The press on **Confirm**, right under the summary of the operation, is that yes, for as many signatures as the summary counts and only while that operation runs (`app/first/agreed.ts`). Anything else that asks, such as the test bonds, a retry whose summary changed or one signature too many, opens the app's own question (`app/ui/pollar-question.tsx`). The comparison above runs in both cases.

**Who pays.** Pollar wraps the transaction in a fee-bump and pays the network from an account of its own. If it does not, and the visitor's account has no XLM for the fee, the app says so and sends nothing: it does not ask the test network's faucet behind the visitor's back.

**When Pollar does not answer.** `/login` says so and offers another try. **Enter without signing in** needs nothing of Pollar. When a session ends at Pollar, or in another tab, the visit goes back to `/login`, which says that it ended. Pollar only answers to the addresses its dashboard lists for the app.

**Which version.** Pollar's packages are a release candidate, pinned to one version in [`package.json`](../package.json). The main way in depends on them and on Pollar's service; **Enter without signing in** depends on neither.

**What is downloaded.** Pollar's code and the wallets' are one separate download (`app/pollar-client.ts`), asked for on `/login` and by whoever is signed in through it. `tests/unit/pollar-loading.test.ts` fails if a page brings it.

**What has been seen.** Two different things, in two tables: whole loans made on the published site, and single calls made on a development page.

Whole loans on the published site, each read from the ledger by [`pnpm real-run:record`](running.md#through-pollar) and checked by `pnpm judge`. The way in is the word of whoever made the run; the transactions and who paid the fees are on the ledger:

| Way in | Record |
|---|---|
| Google | Not recorded yet |
| The visitor's own wallet | Not recorded yet |
| Pollar's passkey | One, by the author and not by a tester, on 31 December 2026, on the contracts of today, with a MacBook, Touch ID and Chrome: bonds set aside [`4c4a97fd…`](https://stellar.expert/explorer/testnet/tx/4c4a97fd9392607b0f6d8a48681a4034e3a371a2e26828c86a9cff94d93a6b41), dollars out [`a7949c05…`](https://stellar.expert/explorer/testnet/tx/a7949c05aa269acefaef01bd859811de83f33ac153d66c602e9f8000400b3240), given back [`18047fc7…`](https://stellar.expert/explorer/testnet/tx/18047fc77f433039d9a7f7e3d7d487253ec01fa6402a2a6c472baeb4a07ae9e0), bonds released [`abb16e74…`](https://stellar.expert/explorer/testnet/tx/abb16e746431d61ab9af089c407594a169fcc949f8383c529110199c738166a6). Pollar's account paid every fee ([the record](evidence/real-runs.json)). The author made another that day on [the contracts before](release.md#the-contracts-before): bonds set aside [`54075325…`](https://stellar.expert/explorer/testnet/tx/540753256c441a6c955ec469b05034e8daa36652b0752156543af2b413d5bae5), dollars out [`5b520e56…`](https://stellar.expert/explorer/testnet/tx/5b520e56bf6617cdef0b0912385df945bd81c01862c570623f27da140199b685), given back [`4ad1a125…`](https://stellar.expert/explorer/testnet/tx/4ad1a12513d75f23430b3f27cec7c4d501dbe5d05363a2e1404b22543e71062e), bonds released [`4b9b8fe4…`](https://stellar.expert/explorer/testnet/tx/4b9b8fe4125d1260e9526c2966336e07ac7b5b79db4af2066dbd087381bd57b8). Its record was taken out with those contracts, because `pnpm judge` checks each one against the vault testnet has now |

Calls made at `localhost`, which are no loan and do not count as one. On 30 December 2026, by hand, on the development-only page `/dev/pollar` at `http://localhost:3000`, four calls to our testnet contracts signed through Pollar, each paid by Pollar in a fee-bump:

| Wallet | Call | Transaction | Signing took |
|---|---|---|---|
| Kept by Pollar | `bond.faucet` | [`d07f9b6b…`](https://stellar.expert/explorer/testnet/tx/d07f9b6b6298fe2bcfc3be82122603347a695c701ffcd603d9c9b64fc0afff69) | 7.7 s |
| Kept by Pollar | `vault.deposit` | [`4d5cbab9…`](https://stellar.expert/explorer/testnet/tx/4d5cbab9ea1f2ee6cdf2812e8635ffbfd2b0d0a352c8898b26e112a82a816ed1) | 2.2 s |
| Kept by Pollar, approved with a passkey | `bond.faucet` | [`7278d6ed…`](https://stellar.expert/explorer/testnet/tx/7278d6edafbfb8961fa9e1732294a2fb2481468fef6630ce2cf2710af393d218) | 6.6 s |
| Kept by Pollar, approved with a passkey | `vault.deposit` | [`9a02d060…`](https://stellar.expert/explorer/testnet/tx/9a02d060e30d8955562d38aa1e421e295202160c575d6b9a0f618996fe309938) | 11.9 s |

Not seen yet: the visitor's own wallet through Pollar, and a trustline set through it. No automated test signs in through Pollar, because Google's page wants a person: a stand-in answers in its place in `tests/unit/pollar-signer.test.ts` and `app/first/login-screen.test.tsx`.

## Entering on mainnet

With `NEXT_PUBLIC_POTOSI_MAINNET=on` every page has a switch between the app's own network and mainnet, and this browser remembers the choice. With any other value the switch stays, says that mainnet is turned off, and nothing of mainnet can be reached. Before the first time it says what is at stake.

`/login` there offers Google, the visitor's own wallet and a passkey, all through Pollar, with the publishable key of a mainnet app in `NEXT_PUBLIC_POLLAR_MAINNET_PUBLISHABLE_KEY` (`app/pollar-mainnet-client.ts`). Keys that do not start with `pub_mainnet_` are ignored. Without one the only way in is a wallet extension. There is no test account, no passkey account of the app's own, no sponsor and no faucet.

What works there is the loan: lock USTRY, borrow PTSI, pay back, unlock, and send PTSI. Around it are the two swaps that join it to bolivianos: USTRY is bought and sold for USDC on Stellar's own exchange, with a payment to oneself through the offers that Horizon finds, and PTSI is changed for USDC and back in the Soroswap pool (`lib/potosi/soroban/exchange.ts`). Each one shows what the network gives now, its cost against the official value or against one dollar, and the least it accepts, 0.5% under that. An account that does not accept the asset yet signs twice: the trustline, which sets aside 0.5 XLM, and the swap. Borrowing locks the bonds of the wallet first when the locked ones are not enough, which is two approvals. Home offers the next step of that path (`lib/potosi/path.ts`). Everything else says that it is not on mainnet (`capabilitiesOf` in `lib/potosi/networks.ts`), and the client refuses any other operation before it asks the network. **One wallet of Pollar has walked it with real money, the author's**, on 31 December 2026 (UTC-4): [accepting USTRY](https://stellar.expert/explorer/public/tx/1f53b047aaf4c6299790aa367eb3deb6008f77fc7cc5c9783b9c7dbeb4a4a68a), [buying it](https://stellar.expert/explorer/public/tx/36c36dcfeb530b527ce121b3ef84ea56a8a1de356aebbeaa1310d2beb48ed530), [locking it](https://stellar.expert/explorer/public/tx/d9370c1c3e880097023369db9a5fcc685db75e4123a5fcddffe369bb5fb98439), [borrowing 0.64 PTSI](https://stellar.expert/explorer/public/tx/cf2f3a8d43c20ed09a816ffd19fdf0d584cdf969296db03315d44ca02add2a03), [changing it for USDC](https://stellar.expert/explorer/public/tx/4c64faa829e2e4221baf662e4ee225c9c8f82d5e47d3cc26917fc459a4180daa). On 1 January it closed the loan: [USDC changed for PTSI](https://stellar.expert/explorer/public/tx/3f103218598aa36c3102bff5351b6834b50380c429d7622188c163903fca7e31), [the 0.64 PTSI paid back](https://stellar.expert/explorer/public/tx/681885a838fbbe29a088a43e8ed0f25090dd95a364954969bd52dc32bc029e55), [the bond unlocked](https://stellar.expert/explorer/public/tx/b332a27a768ea74678371cf8cbf59bf93faa373e9211f34f20baae223c4804b4). Selling the bond was not signed through Pollar yet.

## Bolivianos with real money

**This moves real money on Stellar mainnet.** On the home, Receive asks between crypto (the address and its QR) and local currency, and Send between an address and the visitor's bank. Local currency needs mainnet turned on, the switch on mainnet, and an account that came in through Pollar with the key above. Off mainnet the choice is there and cannot be pressed, and on mainnet whoever came in with a wallet extension is asked to enter through Pollar. `/cash` shows the same components at an address of their own, and no menu leads to it.

There is one client of Pollar for mainnet (`app/pollar-mainnet-client.ts`) and one session: whoever signed in at `/login` uses the same account and wallet here. The press on **Sign** in an order is the yes that Pollar asks for before it signs, for that signature alone. While one of Pollar's own windows is open, Pollar asks by itself and the app stays quiet.

| | |
|---|---|
| Cash in | Pay bolivianos with a QR, receive USDC on Stellar |
| Cash out | Send USDC on Stellar, receive bolivianos in an account at a Bolivian bank |

**Who does what.** Pollar operates both, chooses the company that makes each payment, and gives the amounts, the costs, the QR, the forms and any identity check, through `@pollar/core`. The screens are the app's (`app/cash`): the amount and its price, the bank, a last look, the QR or each signature, and the progress until the money arrives. They show Pollar's answers and compute no amount. Only Bolivia, bolivianos and USDC on Stellar are offered (`lib/cash.ts`). An order that is not over is found on the home, also after a reload, and opens where it was: Pollar keeps it, not the browser.

**What still opens in Pollar's own window** (`app/cash/pollar-window.tsx`): an identity check, a form or a registration that a payment company asks for, choosing how to recover the wallet, and approving a transaction that this device could not read whole or has no key for. The app's screen comes back when it closes.

**The balance** is what the network counts, the same as on the home. Pollar's list of balances leaves out a network that it could not read, and its widget showed that as "0 USDC" to an account that held five.

**The rest of the list.** The orders are listed with their number, state, amounts and a link for each transaction, and the last three are on the home. A route can go through Polygon: Pollar then asks the visitor to set up a wallet there.

**Who holds the key.** The dashboard of this app asks for co-signed wallets, for which Pollar wants a way to recover the account before it signs anything. With the visitor's own wallet, the key stays in it.

**What is sent where.** The sign-in, the amounts, the bank details and the identity check go from the browser to Pollar and the companies it uses, not to a server of this app. The app does not log them, and the text it copies for an order has none of them.

**Remembering the bank.** Only where the visitor ticks it, the bank details stay in this browser (`lib/cash-payee.ts`), under the address of the wallet and not encrypted: whoever uses the same browser profile, or a script running in this page, could read them. Leaving the account deletes them, and so do "Forget these details" and taking the mark off. A session that expires by itself does not. There is no copy on a server, on purpose: a name, an identity document and an account number are personal data, and keeping them takes encryption, a rule for how long, and a privacy notice, and none of the three exists yet.

Pollar keeps its session in the browser, as on testnet.

**To turn it on.** Set the variable on the host and build again. List the exact address of the site in Pollar's dashboard, under Developers > Websites, in Allowed origins and in Allowed redirect URIs. On 31 December 2026 Pollar accepted this key from `https://potosi-lemon.vercel.app` and `http://localhost:3000`, and refused the two addresses tried in the form of Vercel's previews. The secret key is not used: `pnpm build` fails if one is in the output.

**What was seen.** With real money, on 31 December 2026 (UTC-4), the author paid bolivianos and received USDC, and sent USDC to a bank, through Pollar's `RampWidget` inside this app ([the orders](evidence/cash-orders.json)). The app's own screens replaced it after that. They were walked in Chromium on a production build, at 375 and 1280 px, with Pollar's answers simulated in the shape of its types, and the balance read from mainnet.

**What was not.** No real order has gone through the app's own screens yet, so the real QR, the real signatures and the windows that are still Pollar's were not seen from them. Setting up a wallet on Polygon and the limits of each payment are not verified either.

## The app's own passkey accounts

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

On testnet, without a key of Pollar's, `/login` offers a test account, the visitor's own wallet and **Enter with your fingerprint or face** ([the ways in](app.md#the-ways-in)). The account gate of the Advanced pages offers **Create an account with a passkey**, **Sign in with a passkey I already have** and **Use a test account in this browser** (as before). Simulated mode is unchanged.

1. The browser asks the sponsor whether it is there, so that no passkey is made that cannot get an account.
2. Smart Account Kit creates the passkey and deploys an OpenZeppelin smart account with it as its only signer. The kit's shared deployer authorizes the deployment; its address derives from the credential id.
3. The account opens, with no bonds: one passkey prompt so far. On `/bonds` the visitor asks for 1,000 test bonds, which is a call to the bond's faucet signed with the passkey and paid by the sponsor like any other. **Create an account with a passkey** on an Advanced page does both at once and takes 10,000, as those pages say: two prompts.
4. For every vault operation the app dry-runs the call, the passkey signs the authorization, and the browser posts `{ func, auth }` to the sponsor. The sponsor is the source of the transaction and pays.

| Where | What |
|---|---|
| `lib/potosi/soroban/signer.ts` | The signing interface the client uses; the tab's test key is one implementation. |
| `lib/potosi/soroban/passkey/` | The other one: create, sign in, sign out, sign, and the non-secret record. |
| `lib/potosi/soroban/wallet.ts` | The visitor's own wallet extension ([app.md](app.md#the-ways-in)). |
| `services/sponsor/` | The fee sponsor. |
| `app/api/sponsor/` | The same sponsor as routes of the web app ([On the hosted site](#on-the-hosted-site)). |
| `app/first/app-ways.tsx` | The app's own ways in, on `/login`. |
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

- One call of the Potosí vault, PTSI or bond contract among the functions a visitor uses, with exactly one authorization, by a contract account that runs the account code above. The authorization must be for that very call, and every call under it must be a Potosí contract. `exit` and `settle`, the ways out when the price sources fail or no PTSI is left to repay with, are among them. `sync_freeze` is not: it carries no signature, so there is no account to count it against.
- Only if its simulation touches no contract but the account itself, the passkey verifier and Potosí's (vault, bond, PTSI, price and its sources, from `deployments/`). The code hash is not enough: whoever owns an account chooses the verifiers and policies it calls when it signs. A new contract among Potosí's has to be in `deployments/testnet.json` before the sponsor pays for a call that reaches it.
- The deployment of that account code, with one passkey signer on the known verifier, no policies, at the address derived from the passkey.

It never accepts an authorization in its own name, and it refuses to start with any network passphrase but testnet's.

| Limit | Default |
|---|---|
| Calls per account per day (UTC) | 40 |
| Calls per day, everybody together | 500 |
| Calls per day (UTC) from one address, whatever accounts they are for | 60 |
| Requests per minute that pass the simulation, per origin | 60 |
| Requests per minute that pass the simulation, from one address | 10 |
| Requests per minute that can be read, per address | 20 |
| Requests per minute refused on reading (not `{ func, auth }`, or not a call it pays for), for an account that is not a passkey account, or by the simulation, per address | 20 |
| Fee per transaction | 2 XLM |

Each has a variable, written in `.env.example`. The three that came last follow the older ones when they are not set: the origin has three times the minute of an address (`POTOSI_SPONSOR_ORIGIN_PER_MINUTE`), half of an address's minute may be paid for (`POTOSI_SPONSOR_PAID_PER_MINUTE`), and an address has the day of one account and a half (`POTOSI_SPONSOR_DAILY_PER_ADDRESS`).

**Why an address has limits of its own.** Passkey accounts cost nothing to make, so the limit per account stops nobody who makes more of them. What one sender can take of what all visitors share is therefore bounded by its address: 10 of the origin's 60 calls of a minute, and 60 of the 500 of a day. A person does not come near either. The first steps are five calls (the account, the test USDC, the purchase, locking the bonds, the loan), each after a fingerprint and a wait for the network, and a whole loan from nothing to everything paid back and unlocked is seven. The app never sends one again by itself. People behind one address, as in an office or on a phone network, share those 10 and those 60. With no address to tell callers apart (no `X-Forwarded-For`, as when the app runs on a developer's machine) nobody has a part of their own: only the limits per account, per origin and of the day hold, and the readable requests of everybody share one count of 20 a minute.

The counts live in memory: a restart clears them, and [on the hosted site](#on-the-hosted-site) each instance counts for itself. Behind a reverse proxy the per-address limit sees the proxy's address. Every call is simulated with its signature before it counts against the origin or the calls of the day, and before it waits in line. So a request refused on reading, because its account does not run the passkey account's code, or by the simulation, as one without a valid signature is, uses up only its sender's minute, not the visitors'. It never costs a fee. Each address causes at most 20 lookups and 20 of these simulations a minute; a call that passes is simulated once more when its turn comes.

What can still shut visitors out:

- **Calls that are valid, from several addresses.** They need no secret: anybody can have new passkey accounts deployed, because the kit's deployer is shared and its key is public. One address can no longer do it alone, but six of them, each sending its 10 calls, fill the origin's minute, and nine of them, each taking its 60, use up the 500 of a day (eight take 480); after that nobody is sponsored until the next day (UTC). Network addresses are cheap for whoever wants many. This is accepted, and it is a decision: the total of a day is what bounds the sponsor's loss, and a sponsor that pays for strangers without asking who they are cannot tell many senders from many visitors. The same signed call sent many times at once also counts each time, although only one can be paid.
- **Many addresses at once.** Refused requests have no limit in common, so from enough addresses their lookups and simulations can use up what the RPC server gives the sponsor, and visitors are then told to try again.

The `Origin` check stops other websites, not scripts, which can send any origin; what bounds the loss is the daily total and the fee cap. Calls that would have to be restored from archive are refused. It sends one transaction at a time, so visitors wait in line. When the network does not answer the sending, nobody knows whether it took the transaction: the sponsor answers with its hash, as for any other, the app looks for it on the network, and the next in line waits until it is found or its minute is over.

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

- No real fingerprint reader, phone or security key was used with these accounts, and no browser but Chromium. The one loan recorded with a real reader went [through Pollar's passkey](#signing-in-through-pollar), which is another way in.
- Signing in on a second device (which depends on the indexer) was not tried.
- Only deposit, mint, repay and withdraw were run with a passkey. Send, sell, redeem and exit go through the same code but were not run that way. No screen of the app sends `settle`.
- Neither the kit nor the sponsor has been audited. The kit says so about itself.

## Not done

- **A second passkey as backup.** The kit can add a signer, but a second signer on the account's rule would make both required, and a separate rule would need the app to find the account and the rule from the backup passkey. Neither is direct, so it was left out. **Losing the passkey loses the account.**
- Traditional wallets and account recovery are out of scope for this pass.
- Bringing USDC from an EVM test network is a command, [`pnpm cctp`](cctp.md), not part of the app.
- The Helper screen and `pnpm keeper` were not tried with a passkey account.
