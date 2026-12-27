// @vitest-environment node
/** What the sponsor signs after simulating, with a stand-in for the RPC server. */
import { Account, Address, Keypair, SorobanDataBuilder, StrKey, rpc, xdr } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import passkey from "../../deployments/passkey-testnet.json";
import potosi from "../../deployments/testnet.json";
import { testnetChain } from "./chain.ts";

const contract = (byte: number) => StrKey.encodeContract(new Uint8Array(32).fill(byte));
const ACCOUNT = contract(7);
/** A verifier or policy of the account owner's own. */
const THEIRS = contract(9);

const entry = (owner: string) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(owner).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );

/** What a vault call with a passkey touches, as transactions on testnet show. */
const USUAL = [
  potosi.vault.contractId,
  potosi.bond.contractId,
  potosi.ptsi.contractId,
  potosi.price.contractId,
  ...potosi.testOracles.map((oracle) => oracle.contractId),
  passkey.webauthnVerifier,
  ACCOUNT,
  passkey.kitDeployer,
];

const func = xdr.HostFunction.hostFunctionTypeInvokeContract(
  new xdr.InvokeContractArgs({ contractAddress: new Address(potosi.vault.contractId).toScAddress(), functionName: "mint", args: [] }),
);

let touched: string[] = [];
const sendTransaction = vi.fn(async () => ({ status: "PENDING", hash: "ab".repeat(32) }) as rpc.Api.SendTransactionResponse);

beforeEach(() => {
  const server = rpc.Server.prototype;
  vi.spyOn(server, "getAccount").mockImplementation(async (key) => new Account(key, "1"));
  vi.spyOn(server, "simulateTransaction").mockImplementation(
    async () =>
      ({
        _parsed: true,
        latestLedger: 1,
        events: [],
        minResourceFee: "1000",
        transactionData: new SorobanDataBuilder().setFootprint(touched.map(entry), []),
        result: { auth: [], retval: xdr.ScVal.scvVoid() },
      }) as unknown as rpc.Api.SimulateTransactionResponse,
  );
  vi.spyOn(server, "sendTransaction").mockImplementation(sendTransaction);
  vi.spyOn(server, "getTransaction").mockResolvedValue({ status: "SUCCESS" } as rpc.Api.GetTransactionResponse);
  sendTransaction.mockClear();
});

afterEach(() => void vi.restoreAllMocks());

const send = () => testnetChain("https://rpc.test", Keypair.random(), 20_000_000n).send(func, [], ACCOUNT);

describe("what a simulation may touch", () => {
  it("is Potosí, the passkey verifier and the account", async () => {
    touched = USUAL;
    await expect(send()).resolves.toMatchObject({ hash: "ab".repeat(32) });
    expect(sendTransaction).toHaveBeenCalledOnce();
  });

  it("is no contract of the account owner's", async () => {
    touched = [...USUAL, THEIRS];
    await expect(send()).rejects.toMatchObject({ status: 422, message: "This call runs a contract that is not part of Potosí." });
    expect(sendTransaction).not.toHaveBeenCalled();
  });
});
