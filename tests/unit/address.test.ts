import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import deployment from "@/deployments/testnet.json";
import { addressEnds, isNetworkAddress } from "@/lib/potosi";

describe("an address of the network", () => {
  it("is one that the network's own library reads, of an account or of a contract", () => {
    for (let turn = 0; turn < 20; turn++) expect(isNetworkAddress(Keypair.random().publicKey())).toBe(true);
    expect(isNetworkAddress(deployment.vault.contractId)).toBe(true);
    expect(isNetworkAddress(StrKey.encodeContract(new Uint8Array(32)))).toBe(true);
  });

  it("has every character right: one letter changed, missing or out of place is another word", () => {
    const address = Keypair.random().publicKey();
    for (let at = 0; at < address.length; at++) {
      const wrong = address.slice(0, at) + (address[at] === "A" ? "B" : "A") + address.slice(at + 1);
      expect(isNetworkAddress(wrong), `${at}`).toBe(StrKey.isValidEd25519PublicKey(wrong));
      expect(isNetworkAddress(wrong), `${at}`).toBe(false);
    }
    for (const wrong of ["", "G", address.slice(1), address.slice(0, -1), `${address}A`, address.toLowerCase(), ` ${address}`]) expect(isNetworkAddress(wrong), wrong).toBe(false);
  });

  it("is never a secret key, nor an address that wraps another", () => {
    expect(isNetworkAddress(Keypair.random().secret())).toBe(false);
    expect(isNetworkAddress(StrKey.encodeMed25519PublicKey(new Uint8Array(40)))).toBe(false);
  });

  it("is told by its two ends, and one that is already short is whole", () => {
    expect(addressEnds("GCHRISTESTTESTTESTTESTTESTTESTTESTTESTTESTTESTTEST7GZA4Q")).toBe("GCHRIS…7GZA4Q");
    expect(addressEnds("demo-7K2P")).toBe("demo-7K2P");
  });
});
