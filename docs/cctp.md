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

## The flow

`pnpm cctp` uses Foundry's `cast` for Sepolia and the `stellar` CLI for Stellar. It adds no dependency.

1. **Checks, before anything is signed.** The chain id is 11155111 and Horizon's passphrase is testnet's; the key is the one of `POTOSI_EVM_ADDRESS`; the wallet holds the USDC and some ETH; the recipient can receive (a `G...` account with a trustline, or a contract that exists).
2. **Approve.** `approve` of the amount to `TokenMessengerV2`, unless the allowance is already there.
3. **Burn.** `depositForBurnWithHook`, with `CctpForwarder` as mint recipient and destination caller.
4. **Wait** for Circle's attestation, and check that the attested message is this transfer: domains, contracts, token, amount, burner and Stellar recipient.
5. **Mint.** `mint_and_forward` on `CctpForwarder`, which pays the recipient in the same transaction.

## Run it

```bash
pnpm cctp status                    # the EVM wallet's ETH and USDC, the recipient's USDC. Signs nothing
pnpm cctp send --amount 1           # standard: free, waits 15 to 19 minutes
pnpm cctp send --amount 1 --fast    # about 20 seconds, for 1 basis point
pnpm cctp send --amount 1 --to G... # another recipient
pnpm cctp resume                    # finish whatever is unfinished
```

It needs `cast`, the `stellar` CLI and a network. Settings are in `.env` ([`.env.example`](../.env.example)): `POTOSI_EVM_ADDRESS`, `POTOSI_EVM_PRIVATE_KEY`, and optionally `POTOSI_EVM_RPC_URL`, `POTOSI_CCTP_DESTINATION` and `POTOSI_CCTP_STELLAR_IDENTITY`.

With no recipient named, the USDC goes to the identity `potosi-cctp`, which the first `send` creates in `.potosi/stellar`, funds with Friendbot and gives the trustline. The same identity pays the fee of every mint. Your own `stellar` CLI configuration is not used.

### Funding

The wallet needs test USDC and test ETH on **Ethereum Sepolia**. Both faucets are web pages for a person; the tool does not call them.

1. Test USDC: <https://faucet.circle.com>, choose USDC and Ethereum Sepolia, paste `POTOSI_EVM_ADDRESS`. It gives 20 USDC, once every 2 hours per address; no account.
2. Test ETH, for the fees: <https://cloud.google.com/application/web3/faucet/ethereum/sepolia> (asks for a Google sign-in), or another Sepolia faucet listed on <https://ethereum.org/developers/docs/networks/>. 0.01 ETH is far more than a few transfers need.
3. `pnpm cctp status` must show both.
4. `pnpm cctp send --amount 1`. To see `resume` work, press Ctrl+C after the `burned` line, then run `pnpm cctp resume`.

### Stopping and resuming

Each transfer is a JSON file in `.potosi/cctp/` (git ignores it) with the step reached, written before and after each step. It holds no key.

| It stopped | `resume` does |
|---|---|
| After signing the approval or the burn, sent or not | Sends the **same signed bytes** again, or finds them in a block. It never signs a second burn |
| While Circle had not attested yet | Asks again. It exits 2 after about 30 minutes of waiting; run it again |
| At the mint (no trustline, network down, any failure) | Mints. If the nonce of the message is already used, it sends nothing and marks it done |
| With an expired fast attestation | Asks Circle to sign again, then mints |
| After it finished | Nothing |

A `send` is refused while a transfer with a signed approval or burn is unfinished. If another transaction took the burn's nonce (a speed-up from a wallet, say), it stops and says what to look at.

### The private key

`cast` takes a raw key only as `--private-key`, which shows in the process list, or from a prompt; it has no environment variable for it. So for each signature the key goes into an encrypted keystore in a new temporary directory (mode 0700, files 0600), `cast` gets `ETH_KEYSTORE` and `ETH_PASSWORD` (the path of the password file), and the directory is deleted. The key is never an argument and is not printed; child processes do not inherit it. A process killed with `SIGKILL` at that instant would leave the directory behind. Your Foundry keystores are not used.

The raw signature is bound to chain id 11155111 (`--chain`), and every `stellar` call names the testnet passphrase, so neither can be replayed on a mainnet.

## What is proven, and what is not

**One real transfer of 1 USDC ran on 24 December 2026**, interrupted on purpose after the burn and finished with `pnpm cctp resume`. Output: [evidence/cctp.txt](evidence/cctp.txt). Burn on Sepolia [`0xf9c02e6c…`](https://sepolia.etherscan.io/tx/0xf9c02e6c39d0cb9e79b5dc43a41e8ce178aa7f5a531f9dba00aed938e3a7730d), mint on Stellar [`8d17239c…`](https://stellar.expert/explorer/testnet/tx/8d17239c04f5bcd8710cd35684bfc6cc21bb75ae7790178a6441b847dc28071a). The wallet went from 20 to 19 USDC and the Stellar account received 1.0000000.

Proven:

- An approval and a burn of ours, mined; a standard transfer attested and minted to a `G...` account; `resume` between the real burn and its mint, with no second burn.
- The addresses above answer on both test networks, and point at each other.
- `pnpm test` covers the state machine with fakes: an interruption before and after every call, a second resume after completion, an attestation pending then complete, an expired one, a failed mint. It checks the message decoding against a real Sepolia to Stellar burn.
- With somebody else's real transfer put in a state file at step `burn-signed` (burn [`0x315685b9…`](https://sepolia.etherscan.io/tx/0x315685b97634110edaf0d7720bfbd1cf70878c29af4ee22e49abc95e1f2fe614)), `pnpm cctp resume` found the burn, fetched and checked Circle's attestation, saw the nonce used and reported the [mint](https://stellar.expert/explorer/testnet/tx/f37efe988b6aca622122ce6b71d3c342641aace334b04f8eee83616bbb5a81dd), sending nothing. A second `resume` had nothing to do.
- With throwaway keys: `cast` signs from the temporary keystore and encodes the burn call; the identity and trustline are created on testnet; `mint_and_forward` called with that used message is refused with `NonceAlreadyUsed` (6908).

Not proven:

- An interruption at any other point of a real transfer (only after the burn was tried live).
- A Fast Transfer, a re-attestation, and a contract (`C...`) recipient, end to end.

## Out of scope

This is a command-line flow: the app starts no transfer. Its screen `/bridge` shows the recorded one and balances. Only Ethereum Sepolia is a source, and only towards Stellar. USDC does not go back, and nothing in Potosí uses it yet: the vault takes bonds, not USDC.
