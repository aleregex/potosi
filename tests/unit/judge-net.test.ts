import { Address, scValToNative } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { argumentValue } from "../../scripts/lib/judge-net.ts";

const ACCOUNT = "GCHRG75FPZY4U7SJABNFAY5G2GHD3ECH7MIN7BZJXKLNPMR3BOES7GZA";
const CONTRACT = "CBRAZJWC3OQOLPF32WZXT77VLOSPDPVX5F5GMCAJEPLR3NSFEPNG3BCI";

describe("argumentValue", () => {
  it.each([ACCOUNT, CONTRACT])("passes the address %s as an address", (address) => {
    const value = argumentValue("who", address);
    expect(value.type).toBe("scvAddress");
    expect(Address.fromScVal(value).toString()).toBe(address);
  });

  it.each(["0", "1", "1000000000", "9".repeat(38)])("passes the amount %s as i128", (amount) => {
    const value = argumentValue("usdc_amount", amount);
    expect(value.type).toBe("scvI128");
    expect(scValToNative(value)).toBe(BigInt(amount));
  });

  it.each(["", "-1", "01", "1.5", "1e9", " 1", "9".repeat(39), "hello", ACCOUNT.slice(0, -1)])("refuses %j and names the argument", (text) => {
    expect(() => argumentValue("usdc_amount", text)).toThrow("usdc_amount: only addresses and amounts can be passed");
  });
});
