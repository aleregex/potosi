// @vitest-environment node
import type { RampOrder, RampRoute } from "@pollar/core";
import { describe, expect, it } from "vitest";
import { USDC, appPaysFees, bolivianRoutes, cashKey, legFacts, localAmount, movable, orderText, plainAmount } from "@/lib/cash";
import { SCALE } from "@/lib/potosi";

const STELLAR_HASH = "ab".repeat(32);
const POLYGON_HASH = `0x${"cd".repeat(32)}`;

const route = (rail: string, country = "BO", currency = "BOB", asset: object = { chain: USDC.chain, code: USDC.code, identifier: USDC.issuer }) => ({ fiat: { country, currency, rail }, asset, legs: [] }) as unknown as RampRoute;

const order = {
  id: "order-1",
  direction: "ONRAMP",
  state: "completed",
  createdAt: "2026-12-31T20:00:00Z",
  updatedAt: "2026-12-31T20:05:00Z",
  failure: null,
  legs: [
    {
      index: 0, kind: "PROVIDER_ONRAMP", status: "COMPLETED",
      from: { kind: "fiat", currency: "BOB", rail: "QR", country: "BO" }, to: { kind: "asset", code: "USDC", identifier: null, chain: "POLYGON" },
      amountInPlanned: "20", amountOutPlanned: "1.7", amountInActual: "20", amountOutActual: "1.69",
      onchainTxHash: POLYGON_HASH, steps: [],
    },
    {
      index: 1, kind: "BRIDGE", status: "ACTIVE",
      from: { kind: "asset", code: "USDC", identifier: null, chain: "POLYGON" }, to: { kind: "asset", code: "USDC", identifier: USDC.issuer, chain: "STELLAR" },
      amountInPlanned: "1.69", amountOutPlanned: "1.665", amountInActual: null, amountOutActual: null,
      onchainTxHash: STELLAR_HASH, steps: [{ hash: POLYGON_HASH }, { hash: STELLAR_HASH }, { hash: null }],
    },
  ],
} as unknown as RampOrder;

describe("the key of /cash", () => {
  it("is only a publishable one of mainnet", () => {
    expect(cashKey("pub_mainnet_example")).toBe("pub_mainnet_example");
    for (const other of ["", "pub_testnet_example", "sec_mainnet_example"]) expect(cashKey(other)).toBeNull();
  });
});

describe("the corridor", () => {
  it("is bolivianos and Circle's USDC on Stellar, and nothing else that Pollar offers", () => {
    const wanted = route("QR");
    const offered = [
      route("PIX", "BR", "BRL"),
      route("QR", "BO", "USD"),
      route("QR", "BO", "BOB", { chain: "POLYGON", code: "USDC", identifier: USDC.issuer }),
      route("QR", "BO", "BOB", { chain: "STELLAR", code: "USDC", identifier: "GANOTHER" }),
      wanted,
    ];
    expect(bolivianRoutes("ONRAMP", offered)).toEqual([wanted]);
  });

  it("begins with a QR to pay and a bank transfer to receive", () => {
    const offered = [route("BANK_TRANSFER"), route("ACH"), route("QR")];
    expect(bolivianRoutes("ONRAMP", offered)[0].fiat.rail).toBe("QR");
    expect(bolivianRoutes("OFFRAMP", offered)[0].fiat.rail).toBe("ACH");
  });
});

describe("an order", () => {
  it("shows Pollar's amounts as they came, and says which are only planned", () => {
    expect(legFacts(order.legs[0])).toMatchObject({ paid: "20 BOB", received: "1.69 USDC (POLYGON)", settled: true });
    expect(legFacts(order.legs[1])).toMatchObject({ paid: "1.69 USDC (POLYGON)", received: "1.665 USDC (STELLAR)", settled: false });
  });

  it("links each transaction once, to the explorer of its network", () => {
    expect(legFacts(order.legs[1]).hashes).toEqual([
      { hash: STELLAR_HASH, chain: "Stellar", url: `https://stellar.expert/explorer/public/tx/${STELLAR_HASH}` },
      { hash: POLYGON_HASH, chain: "Polygon", url: `https://polygonscan.com/tx/${POLYGON_HASH}` },
    ]);
    expect(legFacts({ ...order.legs[0], onchainTxHash: "javascript:alert(1)" }).hashes).toEqual([{ hash: "javascript:alert(1)", chain: null, url: null }]);
  });

  it("is copied with its number, state, amounts and transactions, and nothing else it may carry", () => {
    const text = orderText({ ...order, payee: { bankAccount: "1234567890" } } as RampOrder);
    for (const part of ["order-1", "ONRAMP completed", "20 BOB -> 1.69 USDC", "(planned)", STELLAR_HASH, POLYGON_HASH]) expect(text).toContain(part);
    expect(text).not.toContain("1234567890");
  });
});

describe("an amount on its way to Pollar and back", () => {
  it("is an exact decimal, without what Polygon cannot move", () => {
    expect([50n * SCALE, 6_000_000n, movable(52_027_421n)].map(plainAmount)).toEqual(["50", "0.6", "5.202742"]);
  });

  it("is written with every digit in the page's language", () => {
    expect([localAmount("4.163197", "es"), localAmount("4.163197", "en"), localAmount("50.00", "es"), localAmount("?", "es")]).toEqual(["4,163197", "4.163197", "50", "?"]);
  });

  it("is free only where every cost is the app's, and there is one", () => {
    const quote = (...payers: string[]) => ({ legs: [{ providerFees: payers.map((payer) => ({ payer })), fees: [] }] }) as unknown as Parameters<typeof appPaysFees>[0];
    expect([quote("APPLICATION"), quote("APPLICATION", "END_USER"), quote()].map(appPaysFees)).toEqual([true, false, false]);
  });
});
