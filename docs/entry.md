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
