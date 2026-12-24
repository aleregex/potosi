// @vitest-environment node
import { Keypair } from "@stellar/stellar-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SorobanNetwork, type Invocation } from "./network";
import { NOT_FOUND, fastOptions, recorded, stubNetwork } from "./testing";
import { TESTNET_DEPLOYMENT } from "./deployment";

let stub: ReturnType<typeof stubNetwork>;
let network: SorobanNetwork;
const signer = Keypair.random();
const call: Invocation = { contractId: TESTNET_DEPLOYMENT.vault, method: "mint", args: [] };

beforeEach(() => {
  stub = stubNetwork();
  vi.stubGlobal("fetch", stub.fetch);
  network = new SorobanNetwork(fastOptions());
});

describe("calls that have to be refused", () => {
  it("returns the network's text, or null when the call would work, and sends nothing", async () => {
    stub.simulation = { error: "HostError: Error(Contract, #4)" };
    expect(await network.refusal(signer.publicKey(), call)).toContain("Error(Contract, #4)");
    stub.simulation = recorded.simulations.deposit;
    expect(await network.refusal(signer.publicKey(), call)).toBeNull();
    expect(stub.calls).not.toContain("sendTransaction");
  });

  it("does not take silence for a refusal", async () => {
    stub.silent.add("simulateTransaction");
    await expect(network.refusal(signer.publicKey(), call)).rejects.toMatchObject({ errorName: "NetworkUnavailable" });
  });

  it("sends a call that lacks a signature and says how the network recorded it", async () => {
    stub.transaction = [NOT_FOUND, recorded.transactions.unsigned];
    expect(await network.sendUnsigned(signer, call)).toMatchObject({ successful: false, authError: "Error(Auth, InvalidAction)" });
    stub.transaction = [recorded.transactions.deposit];
    expect(await network.sendUnsigned(signer, call)).toMatchObject({ successful: true, authError: null });
  });
});
