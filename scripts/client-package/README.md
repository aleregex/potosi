# @aleregex/potosi-client

The client of [Potosí](https://github.com/aleregex/potosi), a digital dollar (PTSI) against tokenized Treasury bonds on Stellar. It talks to contracts on **testnet** or to a simulation in memory. No token has value, and it cannot use mainnet.

ESM only, with type declarations. Node 22.22 or newer, or a bundler.

## The simulation: no keys, no network

```ts
import { mockBackend, SCALE } from "@aleregex/potosi-client";

const backend = mockBackend();
const holder = await backend.enter(100n * SCALE); // bonds from the simulated faucet
const client = backend.client(holder);

await client.deposit(holder, 10n * SCALE);
await client.mint(holder, 5n * SCALE); // take out dollars
await client.repay(holder, 5n * SCALE);
await client.withdraw(holder, 10n * SCALE);
```

Amounts are `bigint` with 7 decimals. Every method is on the `PotosiClient` interface; a refusal is a `PotosiError`.

## Testnet

Install `@stellar/stellar-sdk` too: it is a peer dependency.

```ts
import { testnetBackend } from "@aleregex/potosi-client/testnet";

const reader = testnetBackend({ sponsorUrl: null }).client(null);
console.log(await reader.price());
```

`testnetBackend().enter()` makes a throwaway test account and, in a browser, **keeps its secret key in localStorage**. It is for test tokens only. `sponsorUrl: null` switches passkey accounts off; they need a fee sponsor that this package does not hold.

## Signing with your wallet's own key

```ts
import { memoryStore } from "@aleregex/potosi-client";
import { SorobanClient } from "@aleregex/potosi-client/testnet";
import { SorobanNetwork, type TransactionSigner } from "@aleregex/potosi-client/testnet/network";
import type { AccountSigner } from "@aleregex/potosi-client/testnet/signer";
import { SessionStore } from "@aleregex/potosi-client/testnet/store";

function clientFor(wallet: TransactionSigner) {
  const network = new SorobanNetwork();
  const session = new SessionStore(memoryStore(), network.deployment.vault);
  const signer: AccountSigner = {
    address: wallet.address,
    dryRun: (invocation) => network.dryRun(wallet.address, invocation),
    send: (invocation, beforeSending) => network.invoke(wallet, invocation, beforeSending),
  };
  return new SorobanClient(network, session, wallet.address, undefined, (address) => (address === wallet.address ? signer : null));
}
```

The contract addresses are those of the testnet deployment at the time the package was built. After a redeployment, an older package talks to the older contracts.

Apache-2.0. See `LICENSE` and `NOTICE`.
