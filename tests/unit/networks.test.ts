// @vitest-environment node
import { Keypair, Networks, TransactionBuilder, Account, Asset, Operation } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import mainnet from "@/deployments/mainnet.json";
import testnet from "@/deployments/testnet.json";
import { MAINNET, MAINNET_CAPS, TESTNET, allowedOn, capabilitiesOf, explorerLinks, networkOf, statementOf, MockClient, MockWorld, SCALE } from "@/lib/potosi";
import { mainnetBackend } from "@/lib/potosi/soroban";
import { SorobanNetwork, type TransactionSigner } from "@/lib/potosi/soroban/network";
import { SessionStore, memoryStore } from "@/lib/potosi/soroban/store";
import { walletAccount, type WalletSdk } from "@/lib/potosi/soroban/wallet";

afterEach(() => void vi.unstubAllGlobals());

describe("the description of each network", () => {
  it("names the contracts on record, the passphrase and the explorer of its own network", () => {
    expect([TESTNET.passphrase, MAINNET.passphrase]).toEqual([Networks.TESTNET, Networks.PUBLIC]);
    expect([TESTNET.deployment.vault, MAINNET.deployment.vault]).toEqual([testnet.vault.contractId, mainnet.vault.contractId]);
    expect(explorerLinks(MAINNET.explorer).transaction("ab")).toBe("https://stellar.expert/explorer/public/tx/ab");
    expect(explorerLinks(TESTNET.explorer).transaction("ab")).toBe("https://stellar.expert/explorer/testnet/tx/ab");
    expect(MAINNET_CAPS).toEqual({ account: 35n * SCALE, total: 60n * SCALE });
    expect([networkOf("mock"), networkOf("testnet"), networkOf("mainnet")]).toEqual([TESTNET, TESTNET, MAINNET]);
  });

  it("offers on mainnet nothing that is about test money or a key of this browser", () => {
    // What it has and the others do not are the two swaps, which take real markets.
    const swaps = ["bondExchange", "ptsiExchange"];
    const offered = (mode: "mock" | "testnet" | "mainnet") => Object.entries(capabilitiesOf(mode)).flatMap(([name, on]) => (on ? [name] : []));
    expect(offered("mainnet")).toEqual(swaps);
    for (const mode of ["mock", "testnet"] as const) expect(offered(mode)).toEqual(Object.keys(capabilitiesOf(mode)).filter((name) => !swaps.includes(name)));
    for (const kind of ["buy_bond", "sell_bond", "to_usdc", "to_ptsi"] as const) expect([allowedOn("mainnet", kind)]).toEqual([true]);
    expect(["deposit", "mint", "repay", "withdraw", "send"].every((kind) => allowedOn("mainnet", kind as "deposit"))).toBe(true);
    for (const kind of ["sell", "redeem", "exit", "liquidate"]) expect(allowedOn("mainnet", kind as "sell")).toBe(false);
  });
});

describe("the backend of mainnet", () => {
  const user = Keypair.random().publicKey();

  it("has no account of its own, no faucet, no desk, no helper and no sponsor", async () => {
    const asked = vi.fn();
    vi.stubGlobal("fetch", asked);
    const backend = mainnetBackend({ storage: memoryStore() });
    expect(backend).toMatchObject({ mode: "mainnet", passkey: null, helperKey: null, hostedHelper: null, breakIt: null, demo: null, pollar: null });
    await expect(backend.enter()).rejects.toMatchObject({ errorName: "NotAvailable" });
    await expect(backend.takeTestBonds(user, SCALE)).rejects.toMatchObject({ errorName: "NotAvailable" });
    expect(asked).not.toHaveBeenCalled();
  });

  it("refuses what is not on the core path before the network is asked", async () => {
    const asked = vi.fn();
    vi.stubGlobal("fetch", asked);
    const client = mainnetBackend({ storage: memoryStore() }).client(user);
    await expect(client.submit({ kind: "sell", user, amount: SCALE } as never)).rejects.toMatchObject({ errorName: "NotAvailable" });
    expect(asked).not.toHaveBeenCalled();
  });

  it("keeps no secret key", () => {
    const store = memoryStore();
    expect(() => new SessionStore(store, "vault", store, "mainnet").saveAccount(Keypair.random(), true)).toThrow();
  });
});

describe("a read that fails", () => {
  const network = (info: typeof MAINNET) => new SorobanNetwork({ on: info, pollMs: 1 });

  it("is asked again three times on mainnet and once on testnet, and then there is one clear error", async () => {
    for (const [info, times] of [[MAINNET, 4], [TESTNET, 2]] as const) {
      const read = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      await expect(network(info).retry(read)).rejects.toMatchObject({ errorName: "NetworkUnavailable" });
      expect(read).toHaveBeenCalledTimes(times);
    }
    const late = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch")).mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValue("there");
    expect(await network(MAINNET).retry(late)).toBe("there");
  });
});

describe("a wallet extension on mainnet", () => {
  const key = Keypair.random();
  const setup = (networks: string[]) => {
    const sign = vi.fn(async (text: string, options?: { networkPassphrase?: string }) => {
      expect(options?.networkPassphrase).toBe(Networks.PUBLIC);
      const transaction = TransactionBuilder.fromXdr(text, Networks.PUBLIC);
      transaction.sign(key);
      return { signedTxXdr: transaction.toXdr(), signerAddress: key.publicKey() };
    });
    const prepare = vi.fn(async (signer: TransactionSigner) => void signer);
    const sdk = {
      isConnected: async () => ({ isConnected: true }),
      requestAccess: async () => ({ address: key.publicKey() }),
      getNetwork: async () => ({ network: "", networkPassphrase: networks.length > 1 ? networks.shift()! : networks[0] }),
      signTransaction: sign,
    } as unknown as WalletSdk;
    const access = walletAccount({ network: new SorobanNetwork({ on: MAINNET }), session: new SessionStore(memoryStore(), "vault", memoryStore(), "mainnet"), prepare, load: async () => sdk });
    return { access, sign, prepare };
  };
  const payment = () =>
    new TransactionBuilder(new Account(key.publicKey(), "1"), { fee: "100", networkPassphrase: Networks.PUBLIC })
    .addOperation(Operation.payment({ destination: key.publicKey(), asset: Asset.native(), amount: "1" }))
    .setTimebounds(0, 0)
    .build();

  it("does not enter while the wallet is on testnet", async () => {
    await expect(setup([Networks.TESTNET]).access.connect()).rejects.toMatchObject({ errorName: "WalletWrongNetwork" });
  });

  it("signs for the public network", async () => {
    const { access, sign, prepare } = setup([Networks.PUBLIC]);
    await access.connect();
    const transaction = payment();
    await prepare.mock.calls[0][0].sign(transaction);
    expect(sign).toHaveBeenCalledTimes(1);
    expect(transaction.signatures).toHaveLength(1);
  });

  it("asks for no signature once the wallet was moved to another network", async () => {
    const { access, sign, prepare } = setup([Networks.PUBLIC, Networks.TESTNET]);
    await access.connect();
    await expect(prepare.mock.calls[0][0].sign(payment())).rejects.toMatchObject({ errorName: "WalletWrongNetwork" });
    expect(sign).not.toHaveBeenCalled();
  });
});

describe("the caps of the vault", () => {
  it("cut what is offered, and not the limit of the bonds", async () => {
    const world = new MockWorld();
    world.faucet("me", 100n * SCALE);
    const client = new MockClient(world, "me");
    const [balances, position, price] = [await client.balances("me"), await client.position("me"), await client.price()];
    const free = statementOf({ balances, position }, price);
    const standing = { account: { cap: 35n * SCALE, used: 0n }, total: { cap: 60n * SCALE, used: 50n * SCALE }, room: 10n * SCALE, trustsBond: true, trustsUsdc: true, usdc: 0n };
    const capped = statementOf({ balances, position, standing }, price);
    expect(free.available).toBeGreaterThan(10n * SCALE);
    expect(capped.available).toBe(10n * SCALE);
    expect(capped.limit).toBe(free.limit);
  });
});
