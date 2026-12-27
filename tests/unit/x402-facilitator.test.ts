// @vitest-environment node
import {
  Account,
  Keypair,
  MuxedAccount,
  Networks,
  Transaction,
  decodeAddressToMuxedAccount,
  xdr,
} from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";
import { ReplayStore } from "../../services/x402-api/replay.ts";
import {
  LEDGER,
  OTHER_TOKEN,
  facilitator,
  facilitatorKey,
  network,
  payer,
  payment,
  requirements,
  signed,
  stranger,
  transferEvent,
  type Sign,
} from "./x402-fixtures.ts";

const PAYLOAD = "invalid_exact_stellar_payload_";

/** Both `/verify` and `/settle` refuse for `reason`, and nothing is sent. */
async function refused(reason: string, paymentPayload: unknown, chain = network(), terms: unknown = requirements) {
  const service = facilitator(chain);
  expect(await service.verify(paymentPayload, terms)).toMatchObject({ isValid: false, invalidReason: reason });
  expect(await service.settle(paymentPayload, terms)).toMatchObject({
    success: false,
    errorReason: reason,
    transaction: "",
    network: "stellar:testnet",
  });
  expect(chain.sent).toHaveLength(0);
}

describe("a good payment", () => {
  it("is verified without sending anything, then settled by a transaction of the facilitator", async () => {
    const chain = network();
    const service = facilitator(chain);
    const sent = payment(await signed());

    expect(await service.verify(sent, requirements)).toEqual({ isValid: true, payer: payer.publicKey() });
    expect(chain.sent).toHaveLength(0);
    expect(await service.settle(sent, requirements)).toEqual({
      success: true,
      payer: payer.publicKey(),
      transaction: "ab".repeat(32),
      network: "stellar:testnet",
    });

    const [transaction] = chain.sent as Transaction[];
    expect(transaction.source).toBe(facilitatorKey.publicKey());
    // Its own fee: 100 of inclusion plus the resource fee of the simulation, not the client's.
    expect(transaction.fee).toBe("80100");
    expect(transaction.signatures).toHaveLength(1);
    const client = new Transaction(sent.payload.transaction, Networks.TESTNET);
    expect(JSON.stringify(transaction.operations)).toBe(JSON.stringify(client.operations));
  });

  it("lists what the facilitator supports", () => {
    expect(facilitator().supported()).toEqual({
      kinds: [{ x402Version: 2, scheme: "exact", network: "stellar:testnet", extra: { areFeesSponsored: true } }],
      extensions: [],
      signers: { "stellar:*": [facilitatorKey.publicKey()] },
    });
  });
});

describe("rejections", () => {
  it.each<[string, Sign, string]>([
    ["too small", { amount: 99_999n }, "wrong_amount"],
    ["more than the exact amount", { amount: 100_001n }, "wrong_amount"],
    ["another asset", { asset: OTHER_TOKEN }, "wrong_asset"],
    ["another recipient", { to: stranger }, "wrong_recipient"],
    ["another function", { method: "approve" }, "wrong_function_name"],
    ["two operations", { twice: true }, "wrong_operation"],
    ["the facilitator as source", { source: facilitatorKey.publicKey() }, "unsafe_tx_or_op_source"],
    ["the facilitator as operation source", { operationSource: facilitatorKey.publicKey() }, "unsafe_tx_or_op_source"],
    ["the facilitator as payer", { from: facilitatorKey }, "facilitator_is_payer"],
    ["no authorization", { noAuth: true }, "no_auth_entries"],
    ["an unsigned authorization", { unsigned: true }, "missing_payer_signature"],
    ["source-account credentials", { sourceAccountCredentials: true }, "unsupported_credential_type"],
    ["a sub-invocation", { subInvocation: true }, "has_subinvocations"],
  ])("refuses %s", async (_, changes, reason) => {
    await refused(PAYLOAD + reason, payment(await signed(changes)));
  });

  it("refuses a muxed form of the facilitator as transaction source", async () => {
    // The SDK will not build one for a contract call, so it is written into the envelope.
    const envelope = xdr.TransactionEnvelope.fromXdr(await signed(), "base64");
    if (envelope.type !== "envelopeTypeTx") throw new Error("unexpected envelope");
    const muxed = new MuxedAccount(new Account(facilitatorKey.publicKey(), "0"), "1").accountId();
    Object.assign(envelope.v1.tx, { sourceAccount: decodeAddressToMuxedAccount(muxed) });
    await refused(`${PAYLOAD}unsafe_tx_or_op_source`, payment(envelope.toXdr("base64")));
  });

  it("refuses an expired authorization", async () => {
    for (const expiration of [LEDGER - 1, LEDGER]) {
      await refused(`${PAYLOAD}simulation_failed`, payment(await signed({ expiration })));
    }
  });

  it("refuses an authorization that outlives maxTimeoutSeconds", async () => {
    // 60 s at 5 s per ledger is 12 ledgers.
    expect(await facilitator().verify(payment(await signed({ expiration: LEDGER + 12 })), requirements)).toMatchObject({
      isValid: true,
    });
    await refused("invalid_exact_stellar_signature_expiration_too_far", payment(await signed({ expiration: LEDGER + 13 })));
  });

  it("refuses the same payment twice", async () => {
    const chain = network();
    const service = facilitator(chain);
    const sent = payment(await signed());
    expect((await service.settle(sent, requirements)).success).toBe(true);
    expect(await service.verify(sent, requirements)).toMatchObject({ invalidReason: "duplicate_settlement" });
    expect(await service.settle(sent, requirements)).toMatchObject({ errorReason: "duplicate_settlement" });
    expect(chain.sent).toHaveLength(1);
  });

  it("settles only one of two simultaneous requests with the same payment", async () => {
    const chain = network();
    const service = facilitator(chain);
    const sent = payment(await signed());
    const results = await Promise.all([service.settle(sent, requirements), service.settle(sent, requirements)]);
    expect(results.map((result) => result.success).sort()).toEqual([false, true]);
    expect(results.find((result) => !result.success)?.errorReason).toBe("duplicate_settlement");
    expect(chain.sent).toHaveLength(1);
  });

  it.each<[string, unknown, string]>([
    ["nothing", undefined, "invalid_payload"],
    ["a list", [], "invalid_payload"],
    ["no accepted terms", { x402Version: 2, payload: {} }, "invalid_payload"],
    ["no transaction", payment(""), `${PAYLOAD}malformed`],
    ["a transaction that is not XDR", payment("AAAA"), `${PAYLOAD}malformed`],
    ["version 1", { ...payment("AAAA"), x402Version: 1 }, "invalid_x402_version"],
  ])("refuses a malformed payload: %s", async (_, sent, reason) => {
    await refused(reason, sent);
  });

  it("refuses the wrong network, and mainnet", async () => {
    const transaction = await signed();
    const mainnet = { ...requirements, network: "stellar:pubnet" };
    await refused("network_mismatch", payment(transaction, mainnet));
    // Even when both sides say mainnet.
    await refused("invalid_network", payment(transaction, mainnet), network(), mainnet);
  });

  it("refuses terms it does not offer", async () => {
    const transaction = await signed();
    const cheaper = { ...requirements, amount: "1" };
    const elsewhere = { ...requirements, payTo: stranger };
    await refused("invalid_payment_requirements", payment(transaction, cheaper));
    await refused("invalid_payment_requirements", payment(transaction, elsewhere), network(), elsewhere);
    await refused("invalid_payment_requirements", payment(transaction), network(), null);
    await refused("unsupported_scheme", payment(transaction, { ...requirements, scheme: "upto" }));
  });

  it("refuses a payment the network would not accept", async () => {
    const chain = network({ simulationError: "HostError: Error(Auth, InvalidAction)\nlong log" });
    await refused(`${PAYLOAD}simulation_failed`, payment(await signed()), chain);
  });

  it("refuses a fee over the ceiling", async () => {
    await refused(`${PAYLOAD}fee_exceeds_maximum`, payment(await signed()), network({ resourceFee: 199_901 }));
  });

  it.each([
    ["no event", [], "no_transfer_events"],
    ["two transfers", [transferEvent(), transferEvent()], "multiple_transfers"],
    ["another event", [transferEvent(), transferEvent({ name: "mint" })], "event_not_transfer"],
    ["another token", [transferEvent({ asset: OTHER_TOKEN })], "event_wrong_asset"],
    ["another payer", [transferEvent({ from: Keypair.random().publicKey() })], "event_wrong_from"],
    ["another recipient", [transferEvent({ to: stranger })], "event_wrong_to"],
    ["another amount", [transferEvent({ amount: 1n })], "event_wrong_amount"],
  ])("refuses a simulation with %s", async (_, events, reason) => {
    await refused(PAYLOAD + reason, payment(await signed()), network({ events }));
  });
});

describe("settlement that does not end well", () => {
  it("reports a failed transaction with its hash", async () => {
    const result = await facilitator(network({ status: "FAILED" })).settle(payment(await signed()), requirements);
    expect(result).toMatchObject({ success: false, errorReason: "settle_exact_stellar_transaction_failed" });
    expect(result.transaction).toHaveLength(64);
  });

  it("says settlement_pending when it cannot confirm, and keeps the payment taken", async () => {
    const chain = network({ status: "NOT_FOUND" });
    const service = facilitator(chain);
    const sent = payment(await signed());
    expect(await service.settle(sent, requirements)).toMatchObject({
      errorReason: "settlement_pending",
      transaction: "ab".repeat(32),
    });
    expect(await service.settle(sent, requirements)).toMatchObject({ errorReason: "duplicate_settlement" });
  });

  it("frees the payment when the network did not take the transaction", async () => {
    const chain = network({ send: "ERROR" });
    const service = facilitator(chain);
    const sent = payment(await signed());
    expect(await service.settle(sent, requirements)).toMatchObject({
      errorReason: "settle_exact_stellar_transaction_submission_failed",
      transaction: "",
    });
    chain.send = "PENDING";
    expect((await service.settle(sent, requirements)).success).toBe(true);
  });

  it("answers, rather than throws, when the network does not", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const chain = network();
    chain.rpc.getLatestLedger = () => Promise.reject(new Error("down"));
    const service = facilitator(chain);
    const sent = payment(await signed());
    expect(await service.verify(sent, requirements)).toMatchObject({ invalidReason: "unexpected_verify_error" });
    expect(await service.settle(sent, requirements)).toMatchObject({ errorReason: "unexpected_settle_error" });
  });
});

describe("what the facilitator pays fees for", () => {
  /** A payer who holds one payment's worth: once a transaction is in, the next one fails. */
  function oneBalance() {
    const chain = network();
    const simulate = chain.rpc.simulateTransaction.bind(chain.rpc);
    chain.rpc.simulateTransaction = async (transaction) => {
      if (chain.sent.length > 0) chain.simulationError = "HostError: Error(Contract, #10)";
      return simulate(transaction);
    };
    return chain;
  }

  const payments = (count: number) =>
    Promise.all(Array.from({ length: count }, async (_, i) => payment(await signed({ nonce: BigInt(i + 1) }))));

  it("does not send a payment that the ones ahead of it left without funds", async () => {
    const chain = oneBalance();
    const service = facilitator(chain);
    const results = await Promise.all((await payments(50)).map((sent) => service.settle(sent, requirements)));
    expect(chain.sent).toHaveLength(1);
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(results.filter((result) => result.errorReason === `${PAYLOAD}simulation_failed`)).toHaveLength(49);
  });

  it("leaves a payment it did not send free to be tried again", async () => {
    const chain = oneBalance();
    const service = facilitator(chain);
    const [first, second] = await payments(2);
    await Promise.all([service.settle(first, requirements), service.settle(second, requirements)]);
    chain.sent.length = 0;
    chain.simulationError = null;
    expect((await service.settle(second, requirements)).success).toBe(true);
  });

  it("stops one payer at the daily limit, failures included, until the next day", async () => {
    let now = 0;
    const chain = network({ status: "FAILED" });
    const service = facilitator(chain, { dailyPerPayer: 2, now: () => now });
    const [first, second, third] = await payments(3);
    await service.settle(first, requirements);
    await service.settle(second, requirements);
    expect(await service.settle(third, requirements)).toMatchObject({
      errorReason: "settle_exact_stellar_payer_daily_limit",
      transaction: "",
    });
    expect(chain.sent).toHaveLength(2);
    now += 86_400_000;
    await service.settle(third, requirements);
    expect(chain.sent).toHaveLength(3);
  });

  it("stops all payers at the daily total", async () => {
    const chain = network({ status: "FAILED" });
    const service = facilitator(chain, { dailyTotal: 1 });
    const other = Keypair.random();
    await service.settle(payment(await signed()), requirements);
    chain.events = [transferEvent({ from: other.publicKey() })];
    expect(await service.settle(payment(await signed({ from: other })), requirements)).toMatchObject({
      errorReason: "settle_exact_stellar_daily_limit",
    });
    expect(chain.sent).toHaveLength(1);
  });
});

describe("the replay store", () => {
  it("gives a key once until it is released or its authorization expires", () => {
    const store = new ReplayStore();
    expect(store.claim("a", 10)).toBe(true);
    expect(store.claim("a", 10)).toBe(false);
    store.release("a");
    expect(store.claim("a", 10)).toBe(true);
    store.prune(10);
    expect(store.has("a")).toBe(true);
    store.prune(11);
    expect(store.has("a")).toBe(false);
  });
});
