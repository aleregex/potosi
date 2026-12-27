// @vitest-environment node
import { createServer, type Server } from "node:http";
import {
  Keypair,
  Networks,
  SorobanDataBuilder,
  Transaction,
  nativeToScVal,
  type Operation,
} from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chooseRequirements, signTransfer } from "../../scripts/lib/x402-client.ts";
import { parseCallArgs } from "../../scripts/lib/x402-args.ts";
import { facilitatorKeypair, readConfig } from "../../services/x402-api/config.ts";
import { createHandler, type Service } from "../../services/x402-api/handler.ts";
import { averageSeconds } from "../../services/x402-api/ledger-time.ts";
import { decimal7, readPrices } from "../../services/x402-api/prices.ts";
import {
  buildPaymentRequired,
  buildRequirements,
  decodeHeader,
  encodeHeader,
  parsePaymentPayload,
  sameTerms,
} from "../../services/x402-api/protocol.ts";
import {
  OTHER_TOKEN,
  PTSI,
  facilitator,
  network,
  payer,
  payment,
  recipient,
  requirements,
  signed,
} from "./x402-fixtures.ts";

describe("the messages", () => {
  it("asks 0.01 PTSI with the fields of the specification", () => {
    expect(buildPaymentRequired({ url: "http://x/price" }, buildRequirements(PTSI, recipient), "why")).toEqual({
      x402Version: 2,
      error: "why",
      resource: { url: "http://x/price" },
      accepts: [
        {
          scheme: "exact",
          network: "stellar:testnet",
          amount: "100000",
          asset: PTSI,
          payTo: recipient,
          maxTimeoutSeconds: 60,
          extra: { areFeesSponsored: true },
        },
      ],
    });
  });

  it("round-trips a header and refuses what is not base64 JSON", () => {
    expect(decodeHeader(encodeHeader({ a: "ñ" }))).toEqual({ a: "ñ" });
    expect(decodeHeader("not base64!")).toBeUndefined();
    expect(decodeHeader(Buffer.from("{").toString("base64"))).toBeUndefined();
  });

  it("parses a payload and compares terms field by field", () => {
    expect(parsePaymentPayload(payment("AAAA"))).toHaveProperty("payload");
    expect(sameTerms({ ...requirements }, requirements)).toBe(true);
    for (const change of [{ amount: "1" }, { asset: OTHER_TOKEN }, { maxTimeoutSeconds: 61 }, { extra: {} }]) {
      expect(sameTerms({ ...requirements, ...change }, requirements)).toBe(false);
    }
  });
});

describe("the client", () => {
  const limits = { asset: PTSI, maxAmount: 100_000n };
  const offer = (change: object = {}) => ({ x402Version: 2, accepts: [{ ...requirements, ...change }] });

  it("accepts only its asset, on testnet, up to its most", () => {
    expect(chooseRequirements(offer(), limits)).toEqual(requirements);
    for (const change of [
      { network: "stellar:pubnet" },
      { asset: OTHER_TOKEN },
      { amount: "100001" },
      { amount: "0" },
      { scheme: "upto" },
      { extra: { areFeesSponsored: false } },
    ]) {
      expect(() => chooseRequirements(offer(change), limits)).toThrow("nothing offered");
    }
    expect(() => chooseRequirements({ x402Version: 1, accepts: [] }, limits)).toThrow("version 2");
  });

  it("signs a transfer that the facilitator accepts", async () => {
    const recorded = new Transaction(await signed({ unsigned: true }), Networks.TESTNET);
    const { auth } = recorded.operations[0] as Operation.InvokeHostFunction;
    const chain = network();
    // What a recording simulation gives: the entry that the payer has to sign.
    chain.rpc.simulateTransaction = (async () => ({
      // Marks the reply as already decoded, as the SDK's own are.
      _parsed: true,
      transactionData: new SorobanDataBuilder(),
      minResourceFee: "100",
      events: [],
      result: { auth, retval: nativeToScVal(null) },
    })) as never;
    const transaction = await signTransfer(requirements, { server: chain.rpc as never, payer, ledgerSeconds: 5 });
    expect(await facilitator().verify(payment(transaction), requirements)).toMatchObject({ isValid: true });
  });

  it("reads its arguments", () => {
    expect(parseCallArgs(["--identity", "me"])).toEqual({
      mode: "identity",
      identity: "me",
      configDir: undefined,
      url: "http://127.0.0.1:4021/price",
    });
    expect(parseCallArgs(["--throwaway", "--url", "http://x/price"])).toEqual({ mode: "throwaway", url: "http://x/price" });
    expect(() => parseCallArgs([])).toThrow("one of");
    expect(() => parseCallArgs(["--identity", "me", "--throwaway"])).toThrow("one of");
    expect(() => parseCallArgs(["--nope"])).toThrow("unexpected");
  });
});

describe("configuration", () => {
  const env = { X402_PAY_TO: recipient };

  it("has local defaults and refuses every network but testnet", () => {
    expect(readConfig(env)).toMatchObject({ host: "127.0.0.1", port: 4021, payTo: recipient });
    expect(readConfig({ ...env, X402_NETWORK: "stellar:testnet", X402_PORT: "0" }).port).toBe(0);
    expect(() => readConfig({ ...env, X402_NETWORK: "stellar:pubnet" })).toThrow("Mainnet");
    expect(() => readConfig({ ...env, X402_PORT: "x" })).toThrow("X402_PORT");
    expect(() => readConfig({})).toThrow("X402_PAY_TO");
    expect(readConfig({ ...env, X402_DAILY_PER_PAYER: "3", X402_DAILY_TOTAL: "9" })).toMatchObject({
      dailyPerPayer: 3,
      dailyTotal: 9,
    });
    expect(() => readConfig({ ...env, X402_DAILY_TOTAL: "-1" })).toThrow("X402_DAILY_TOTAL");
  });

  it("takes the facilitator's key from the environment and never repeats a bad one", () => {
    const key = Keypair.random();
    expect(facilitatorKeypair({ X402_FACILITATOR_SECRET: key.secret() }).publicKey()).toBe(key.publicKey());
    expect(() => facilitatorKeypair({ X402_FACILITATOR_SECRET: "oops-value" })).toThrow(/^(?!.*oops-value)/);
    expect(() => facilitatorKeypair({})).toThrow("X402_FACILITATOR_IDENTITY");
  });

  it("estimates the seconds between ledgers without rounding", () => {
    expect(averageSeconds([10_100, 5_000, 0])).toBe(5.05);
    expect(averageSeconds([0])).toBe(5);
  });
});

describe("the prices", () => {
  it("formats 7 decimals", () => {
    expect(decimal7(10_850_528n)).toBe("1.0850528");
    expect(decimal7(5n)).toBe("0.0000005");
  });

  it("fails rather than invent one", async () => {
    const server = { simulateTransaction: async () => ({ error: "HostError: no price" }) };
    await expect(readPrices(server as never, PTSI)).rejects.toThrow("gives no");
  });
});

describe("GET /price", () => {
  let server: Server | undefined;
  afterEach(() => server?.close());

  async function serve(changes: Partial<Service> = {}, chain = network()) {
    const service: Service = {
      requirements,
      resource: { url: "http://x/price" },
      facilitator: facilitator(chain),
      data: async () => ({ marketPrice: "1.0000000" }),
      ...changes,
    };
    server = createServer(createHandler(service));
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const address = server.address() as { port: number };
    const base = `http://127.0.0.1:${address.port}`;
    return async (path: string, init?: RequestInit) => {
      const response = await fetch(base + path, init);
      const header = (name: string) => {
        const value = response.headers.get(name);
        return value === null ? null : (decodeHeader(value) as Record<string, unknown>);
      };
      return {
        status: response.status,
        body: (await response.json()) as Record<string, unknown>,
        required: header("PAYMENT-REQUIRED"),
        settlement: header("PAYMENT-RESPONSE"),
      };
    };
  }
  const pay = async (value?: unknown) => ({
    headers: { "PAYMENT-SIGNATURE": encodeHeader(value ?? payment(await signed())) },
  });

  it("answers 402 with the requirements when nothing was paid", async () => {
    const call = await serve();
    const answer = await call("/price");
    expect(answer.status).toBe(402);
    expect(answer.required).toMatchObject({ x402Version: 2, accepts: [requirements] });
    expect(answer.settlement).toBeNull();
  });

  it("serves a paid call with the settlement in PAYMENT-RESPONSE, once", async () => {
    const call = await serve();
    const init = await pay();
    const first = await call("/price", init);
    expect(first).toMatchObject({ status: 200, body: { marketPrice: "1.0000000" } });
    expect(first.settlement).toMatchObject({ success: true, transaction: "ab".repeat(32) });
    const second = await call("/price", init);
    expect(second.status).toBe(402);
    expect(second.settlement).toMatchObject({ success: false, errorReason: "duplicate_settlement" });
    expect(second.body).not.toHaveProperty("marketPrice");
  });

  it("serves only one of two simultaneous requests with the same payment", async () => {
    const chain = network();
    const call = await serve({}, chain);
    const init = await pay();
    const answers = await Promise.all([call("/price", init), call("/price", init)]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 402]);
    expect(chain.sent).toHaveLength(1);
  });

  it("answers 400 to a malformed payment and 402 to a refused one", async () => {
    const call = await serve();
    const bad = await call("/price", { headers: { "PAYMENT-SIGNATURE": "%%%" } });
    expect(bad).toMatchObject({ status: 400, body: { error: "invalid_payload" } });
    const small = await call("/price", await pay(payment(await signed({ amount: 1n }))));
    expect(small).toMatchObject({ status: 402, body: { error: "invalid_exact_stellar_payload_wrong_amount" } });
    expect(small.required).not.toBeNull();
  });

  it("does not charge when it has no price to give", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const chain = network();
    const call = await serve({ data: () => Promise.reject(new Error("no readings")) }, chain);
    const answer = await call("/price", await pay());
    expect(answer).toMatchObject({ status: 503, body: { error: "price_unavailable" } });
    expect(chain.sent).toHaveLength(0);
  });

  it("serves nothing when settlement fails", async () => {
    const call = await serve({}, network({ status: "FAILED" }));
    const answer = await call("/price", await pay());
    expect(answer.status).toBe(402);
    expect(answer.settlement).toMatchObject({ errorReason: "settle_exact_stellar_transaction_failed" });
    expect(answer.body).not.toHaveProperty("marketPrice");
  });

  it("is a facilitator too", async () => {
    const call = await serve();
    const body = JSON.stringify({
      x402Version: 2,
      paymentPayload: payment(await signed()),
      paymentRequirements: requirements,
    });
    expect((await call("/verify", { method: "POST", body })).body).toMatchObject({ isValid: true });
    expect((await call("/settle", { method: "POST", body })).body).toMatchObject({ success: true });
    expect((await call("/supported")).body).toHaveProperty("kinds");
    expect((await call("/verify", { method: "POST", body: "{" })).status).toBe(400);
    expect((await call("/other")).status).toBe(404);
  });
});
