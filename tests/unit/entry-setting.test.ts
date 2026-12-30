// @vitest-environment node
import { describe, expect, it } from "vitest";
import { pollarKey } from "@/lib/potosi/entry";

const KEY = "pub_testnet_example";

describe("the setting of the way in", () => {
  it("is Pollar's with the key of a test app, on testnet", () => {
    expect(pollarKey("testnet", KEY)).toBe(KEY);
  });

  it.each([
    ["without a key", "testnet", undefined],
    ["with an empty one", "testnet", ""],
    ["in the simulation, also with a key", "mock", KEY],
    ["on mainnet", "mainnet", KEY],
    // Not even by mistake: a key names its network, and its kind.
    ["with a key of mainnet", "testnet", "pub_mainnet_example"],
    ["with a secret key", "testnet", "sec_testnet_example"],
  ] as const)("is the app's own %s", (_, mode, value) => {
    expect(pollarKey(mode, value ?? "")).toBeNull();
  });
});
