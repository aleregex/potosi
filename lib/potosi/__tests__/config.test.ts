import { describe, expect, it, vi } from "vitest";
import { bondsFromFaucet, resolveMode } from "../config";

describe("resolveMode", () => {
  it("is mock unless testnet is asked for by name", () => {
    expect(resolveMode("testnet")).toBe("testnet");
    for (const value of ["mock", "", "TESTNET", "production"]) expect(resolveMode(value)).toBe("mock");
  });

  it("never selects mainnet, and says so once", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(resolveMode("mainnet")).toBe("mock");
    expect(resolveMode("mainnet")).toBe("mock");
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("bondsFromFaucet", () => {
  it("is true only where the bonds are test tokens", () => {
    expect(bondsFromFaucet("mock")).toBe(true);
    expect(bondsFromFaucet("testnet")).toBe(true);
    expect(bondsFromFaucet("mainnet")).toBe(false);
  });
});
