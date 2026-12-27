// @vitest-environment node
import { Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";
import deployment from "../../../deployments/testnet.json";
import { SorobanNetwork, type TransactionSigner } from "./network";
import { SessionStore, memoryStore } from "./store";
import { walletAccount, type WalletSdk } from "./wallet";
import { Account, Asset, Operation } from "@stellar/stellar-sdk";

const key = Keypair.random();

function sdk(overrides: Partial<Record<keyof WalletSdk, unknown>> = {}): WalletSdk {
  return {
    isConnected: async () => ({ isConnected: true }),
    requestAccess: async () => ({ address: key.publicKey() }),
    getNetwork: async () => ({ network: "TESTNET", networkPassphrase: Networks.TESTNET }),
    signTransaction: async (text: string) => {
      const transaction = TransactionBuilder.fromXdr(text, Networks.TESTNET);
      transaction.sign(key);
      return { signedTxXdr: transaction.toXdr(), signerAddress: key.publicKey() };
    },
    ...overrides,
  } as WalletSdk;
}

function setup(overrides: Partial<Record<keyof WalletSdk, unknown>> = {}) {
  const session = new SessionStore(memoryStore(), "vault");
  const network = new SorobanNetwork();
  const prepare = vi.fn(async (signer: TransactionSigner) => void signer);
  return { session, prepare, access: walletAccount({ network, session, prepare, load: async () => sdk(overrides) }) };
}

const payment = (sequence = "1") =>
  new TransactionBuilder(new Account(key.publicKey(), sequence), { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.payment({ destination: key.publicKey(), asset: Asset.native(), amount: "1" }))
    .setTimebounds(0, 0)
    .build();

describe("the visitor's own wallet", () => {
  it("connects, and signs only for its account", async () => {
    const { access, session, prepare } = setup();
    expect(await access.connect()).toBe(key.publicKey());
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(session.wallet()).toBe(key.publicKey());
    expect(access.networkName.toLowerCase()).toBe(deployment.network);
    expect(access.signers(key.publicKey())).not.toBeNull();
    expect(access.signers(Keypair.random().publicKey())).toBeNull();
    access.disconnect();
    expect(access.current()).toBeNull();
  });

  it.each([
    ["WalletMissing", { isConnected: async () => ({ isConnected: false }) }],
    ["WalletDeclined", { requestAccess: async () => ({ address: "", error: { code: -4, message: "no" } }) }],
    ["WalletWrongNetwork", { getNetwork: async () => ({ network: "PUBLIC", networkPassphrase: Networks.PUBLIC }) }],
  ])("says %s and remembers nothing", async (errorName, overrides) => {
    const { access, prepare } = setup(overrides);
    await expect(access.connect()).rejects.toMatchObject({ errorName });
    expect(prepare).not.toHaveBeenCalled();
    expect(access.current()).toBeNull();
  });

  it("takes a signature over the same transaction and refuses one over another", async () => {
    const honest = setup();
    await honest.access.connect();
    const transaction = payment();
    await honest.prepare.mock.calls[0][0].sign(transaction);
    expect(transaction.signatures).toHaveLength(1);
    expect(key.verify(transaction.hash(), transaction.signatures[0].signature.toBytes?.() ?? (transaction.signatures[0].signature as never))).toBe(true);

    const other = payment("7");
    other.sign(key);
    const swapped = setup({ signTransaction: async () => ({ signedTxXdr: other.toXdr(), signerAddress: key.publicKey() }) });
    await swapped.access.connect();
    const asked = payment();
    await expect(swapped.prepare.mock.calls[0][0].sign(asked)).rejects.toMatchObject({ errorName: "WalletDeclined" });
    expect(asked.signatures).toHaveLength(0);
  });
});
