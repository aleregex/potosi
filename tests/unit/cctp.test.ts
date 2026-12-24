// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";
import {
  assertMessage,
  assertRecipient,
  assertSepolia,
  assertStellarTestnet,
  burnCall,
  contractToBytes32,
  decodeMessage,
  forwardHookData,
  maxFee,
  parseCommand,
  parseUsdc,
  STELLAR,
} from "../../scripts/lib/cctp.ts";
import { childEnv, withKey } from "../../scripts/lib/cctp-evm.ts";
import { readMessages } from "../../scripts/lib/cctp-iris.ts";
import { stellarClient, stellarSettings } from "../../scripts/lib/cctp-stellar.ts";
import { store } from "../../scripts/lib/cctp-store.ts";
import { REAL } from "./cctp-fixtures.ts";

describe("test networks only", () => {
  it("accepts Sepolia and Stellar testnet", () => {
    expect(() => assertSepolia(11155111)).not.toThrow();
    expect(() => assertStellarTestnet("Test SDF Network ; September 2015")).not.toThrow();
  });

  it.each([1, 10, 137, 8453, 42161, 43114])("refuses chain id %i", (chainId) => {
    expect(() => assertSepolia(chainId)).toThrow(/refusing chain id/);
  });

  it("refuses the Stellar public network", () => {
    expect(() => assertStellarTestnet("Public Global Stellar Network ; September 2015")).toThrow(
      /only testnet/,
    );
  });
});

describe("amounts", () => {
  it("reads up to 6 decimals", () => {
    expect(parseUsdc("1")).toBe(1_000_000n);
    expect(parseUsdc("0.000001")).toBe(1n);
    expect(parseUsdc("12.5")).toBe(12_500_000n);
  });

  it.each(["0", "-1", "1.0000001", "1e3", "", "1,5"])("refuses %j", (text) => {
    expect(() => parseUsdc(text)).toThrow();
  });

  it("adds 20% to the quoted fee and rounds up", () => {
    expect(maxFee(1_000_000n, 0)).toBe(0n);
    expect(maxFee(1_000_000n, 1)).toBe(120n);
    expect(maxFee(1n + 1_000_000n, 1.3)).toBe(157n);
    expect(() => maxFee(1n, 1)).toThrow(/whole amount/);
  });
});

describe("the recipient", () => {
  it("accepts accounts and contracts only", () => {
    expect(() => assertRecipient(REAL.destination)).not.toThrow();
    expect(() => assertRecipient(STELLAR.forwarder)).not.toThrow();
    expect(() => assertRecipient("0x826abf3b74c59b6aec8a0d4af07fe5fc81a0fe0f")).toThrow();
    expect(() => assertRecipient("SAAA")).toThrow();
  });

  it("is encoded as in the real burn", () => {
    expect(forwardHookData(REAL.destination)).toBe(decodeMessage(REAL.message).hookData);
  });

  it("is never the mint recipient: the burn always names the forwarder", () => {
    const { args } = burnCall(REAL.amount, 0n, 2000, REAL.destination);
    const forwarder = contractToBytes32(STELLAR.forwarder);
    expect([args[2], args[4]]).toEqual([forwarder, forwarder]);
    expect(args[1]).toBe("27");
  });
});

describe("the attested message", () => {
  const expected = { amount: REAL.amount, owner: REAL.owner, destination: REAL.destination };

  it("accepts the real burn", () => {
    expect(assertMessage(REAL.message, expected)).toMatchObject({
      nonce: REAL.nonce,
      feeExecuted: 0n,
      expirationLedger: 0n,
    });
  });

  it.each([
    ["amount", { amount: REAL.amount + 1n }],
    ["burner", { owner: "0x0000000000000000000000000000000000000001" }],
    ["Stellar recipient", { destination: STELLAR.usdcIssuer }],
  ])("refuses another %s", (name, change) => {
    expect(() => assertMessage(REAL.message, { ...expected, ...change })).toThrow(name);
  });

  it("refuses something that is not a burn", () => {
    expect(() => assertMessage("0x00", expected)).toThrow(/too short/);
  });
});

describe("arguments", () => {
  it("reads the three commands", () => {
    expect(parseCommand(["status"])).toEqual({ command: "status", to: undefined });
    expect(parseCommand(["send", "--amount", "2", "--to", "potosi-cctp", "--fast"])).toEqual({
      command: "send",
      amount: 2_000_000n,
      to: "potosi-cctp",
      fast: true,
    });
    expect(parseCommand(["resume"])).toEqual({ command: "resume" });
    expect(parseCommand([])).toEqual({ command: "help" });
  });

  it.each([
    [["send"]],
    [["send", "--amount"]],
    [["resume", "--to", "x"]],
    [["status", "--fast"]],
    [["burn"]],
  ])("refuses %j", (args) => {
    expect(() => parseCommand(args)).toThrow();
  });
});

describe("what leaves this process", () => {
  it("gives a child no secret and no override of the tool", () => {
    const env = childEnv(
      {
        PATH: "/bin",
        POTOSI_EVM_PRIVATE_KEY: "k",
        POTOSI_SPONSOR_SECRET: "s",
        ETH_RPC_URL: "https://elsewhere",
      },
      /^ETH_/,
    );
    expect(env).toEqual({ PATH: "/bin" });
  });

  it("refuses a malformed private key without repeating it", () => {
    expect(() => withKey("0xnot-a-key", () => null)).toThrow(/^POTOSI_EVM_PRIVATE_KEY is not 32 bytes of hex$/);
  });
});

describe("Circle's answer", () => {
  it("is pending until it carries a signature", () => {
    const pending = { status: "pending_confirmations", message: "0x", attestation: "PENDING" };
    expect(readMessages({ messages: [pending] })?.status).toBe("pending");
    const complete = { status: "complete", message: REAL.message, attestation: REAL.attestation };
    expect(readMessages({ messages: [complete] })?.status).toBe("complete");
    expect(readMessages({ messages: [] })).toBeNull();
  });
});

describe("the Stellar side", () => {
  const stellar = stellarClient(stellarSettings({}, "/nowhere"));

  it("refuses a Horizon of the public network", async () => {
    const body = { network_passphrase: "Public Global Stellar Network ; September 2015" };
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(body));
    await expect(stellar.assertNetwork()).rejects.toThrow(/only testnet/);
  });

  it("refuses a secret key as destination without repeating it", () => {
    const secret = Keypair.random().secret();
    expect(() => stellar.destinationOf(secret)).toThrow(
      /^that destination is a secret key: give the address or the identity's name$/,
    );
  });
});

describe("the state on disk", () => {
  it("keeps transfers and lets one run sign at a time", () => {
    const dir = mkdtempSync(join(tmpdir(), "potosi-cctp-test-"));
    try {
      const transfers = store(join(dir, "cctp"));
      expect(transfers.all()).toEqual([]);
      const release = transfers.lock();
      expect(() => transfers.lock()).toThrow(/another pnpm cctp is running/);
      release();
      // Left behind by a process that is gone.
      writeFileSync(join(dir, "cctp", "lock"), "999999999");
      transfers.lock()();
      transfers.save({ id: "b", step: "burned" } as never);
      transfers.save({ id: "a", step: "done" } as never);
      expect(transfers.all().map((t) => t.id)).toEqual(["a", "b"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
