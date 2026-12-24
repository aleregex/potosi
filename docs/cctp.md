# USDC from an EVM test network to Stellar with CCTP

Circle's [Cross-Chain Transfer Protocol](https://developers.circle.com/cctp) (CCTP) V2 burns USDC on one network and mints it on another. This is the way somebody with USDC on Ethereum Sepolia brings it to a Stellar testnet account. **Testnet only.**

## What was checked first (24 December 2026)

**Decision: supported.** Stellar testnet is a CCTP destination, with domain **27**.

### Sources

| Source | What it says |
|---|---|
| [Circle: supported blockchains and domains](https://developers.circle.com/crosschain-transfers/supported-blockchains) | Stellar is domain 27, Ethereum is 0; testnets use the same domains. Stellar has Standard Transfer only as a source, and inbound transfers need `CctpForwarder`. |
| [Circle: CCTP Stellar contracts](https://developers.circle.com/cctp/references/stellar-contracts) | The testnet contracts and `CctpForwarder.mint_and_forward(message, attestation)`. |
| [Circle: CCTP on Stellar](https://developers.circle.com/cctp/references/stellar) | Recipient encoding, hook data, USDC decimals. |
| [Circle: CCTP EVM contract addresses](https://developers.circle.com/cctp/references/contract-addresses) | `TokenMessengerV2` and `MessageTransmitterV2` on Ethereum Sepolia. |
| [Circle: contract interfaces](https://developers.circle.com/cctp/references/contract-interfaces) | `depositForBurnWithHook` and its arguments. |
| [Circle: USDC addresses](https://developers.circle.com/stablecoins/usdc-contract-addresses) | Test USDC on Sepolia and on Stellar testnet. |
| [Circle: technical guide](https://developers.circle.com/cctp/references/technical-guide) | Attestation API hosts, endpoints, rate limit, message format, expiry and re-attestation. |
| [Circle: API description](https://developers.circle.com/openapi/cctp.yaml) | The shape of `GET /v2/messages/{sourceDomainId}`. |
| [Circle: fees](https://developers.circle.com/cctp/concepts/fees) and [finality](https://developers.circle.com/cctp/concepts/finality-and-block-confirmations) | Standard and Fast Transfer. |
| [Stellar docs: cross-chain transfers](https://developers.stellar.org/docs/tokens/cross-chain-transfers) | Points to Circle's guide for transfers into Stellar; gives the USDC contract. |

### Ethereum Sepolia (chain id 11155111, domain 0)

Ethereum Sepolia is the source: it is domain 0, and test ETH and test USDC have faucets there.

| What | Address | Checked with `cast` |
|---|---|---|
| `TokenMessengerV2` | `0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA` | Has code; `localMessageTransmitter()` is the next row; `remoteTokenMessengers(27)` is the Stellar `TokenMessengerMinter`. |
| `MessageTransmitterV2` | `0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275` | Has code. |
| Test USDC | `0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238` | `symbol()` is `USDC`, `decimals()` is 6. |

### Stellar testnet (domain 27)

| What | Address | Checked with the `stellar` CLI |
|---|---|---|
| `CctpForwarder` | `CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ` | Has `mint_and_forward`; its transmitter and minter are the next two rows; not paused. |
| `MessageTransmitter` | `CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY` | `get_local_domain` is 27; has `receive_message` and `is_nonce_used`; not paused. |
| `TokenMessengerMinter` | `CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP` | `get_remote_token_messenger(0)` is the Sepolia `TokenMessengerV2`. |
| USDC asset | `USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` | Its asset contract is the next row. |
| USDC asset contract | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` | `get_local_token` of the Sepolia USDC returns it. |

This USDC is Circle's test USDC. It is **not** the USDC of the Soroswap pool ([markets.md](markets.md)) or of Blend.

### How the recipient is encoded

- A CCTP message holds 32 bytes per address and cannot tell a Stellar account from a contract. The burn therefore names `CctpForwarder` as **both** `mintRecipient` and `destinationCaller`, and puts the real recipient, as its text address, in the hook data: 24 zero bytes, version 0, the length, the address. Circle warns that a burn to any other `mintRecipient` is **lost for good**.
- A `G...` recipient needs a USDC trustline before the mint. A contract recipient needs none.
- The message amount has 6 decimals; Stellar mints 7.

### Attestation

`GET https://iris-api-sandbox.circle.com/v2/messages/0?transactionHash=<burn>` (no key; 40 requests per second). It answers 404 until it has seen the burn, then:

```json
{ "messages": [ { "message": "0x…", "attestation": "0x…", "status": "complete", "cctpVersion": 2, "delayReason": null } ] }
```

While it waits, `status` is `pending_confirmations` and `attestation` is `PENDING`.

### Fees and speed

| | Standard (`minFinalityThreshold` 2000) | Fast (1000) |
|---|---|---|
| Attested after | about 15 to 19 minutes | about 20 seconds |
| Fee from Sepolia to Stellar that day (`GET /v2/burn/USDC/fees/0/27`) | 0 | 1 basis point, taken at the mint |
| Expiry | none | about 24 hours; then `POST /v2/reattest/{nonce}` |

The network fees are test ETH for the two Sepolia transactions and test XLM for the mint.
