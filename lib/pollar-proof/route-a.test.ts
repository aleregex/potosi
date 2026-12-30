// @vitest-environment node
import { Account, Asset, Keypair, Networks, Operation, TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";
import { PotosiError } from "@/lib/potosi/errors";
import type { Invocation, SorobanNetwork, TransactionSigner } from "@/lib/potosi/soroban/network";
import type { Signers } from "@/lib/potosi/soroban/signer";
import { asItCame, COLUMNS, rowOf, signInOf, tableText, tryRouteA, type PollarSigner } from "./route-a";

const user = Keypair.random();
const sponsor = Keypair.random();
const address = user.publicKey();
const signIn = "google (wallet managed by Pollar)";
const CALL: Invocation = { contractId: "bond", method: "faucet", args: [] };
const VALID_UNTIL = 2_000_000_000;

const payment = (sequence = "1"): Transaction =>
  new TransactionBuilder(new Account(address, sequence), { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.payment({ destination: address, asset: Asset.native(), amount: "1" }))
    .setTimebounds(0, VALID_UNTIL)
    .build();

/** The app's network, up to where it asks for a signature. Sending from there would be a mistake. */
function fakeNetwork(overrides: Partial<Record<"invoke" | "confirm", unknown>> = {}) {
  const sent = vi.fn();
  const confirm = vi.fn(async (hash: string) => ({ hash, time: 0, events: [] }));
  const network = {
    async invoke(signer: TransactionSigner) {
      await signer.sign(payment());
      sent();
    },
    confirm,
    dryRun: async () => [],
    ...overrides,
  } as unknown as SorobanNetwork;
  return { network, sent, confirm };
}

function signed(xdr: string, bump: boolean): string {
  const transaction = TransactionBuilder.fromXdr(xdr, Networks.TESTNET) as Transaction;
  transaction.sign(user);
  if (!bump) return transaction.toXdr();
  const outer = TransactionBuilder.buildFeeBumpTransaction(sponsor, "200", transaction, Networks.TESTNET);
  outer.sign(sponsor);
  return outer.toXdr();
}

/** Stands in for the Pollar client. */
function fakePollar(overrides: Partial<Record<keyof PollarSigner, unknown>> = {}) {
  return {
    signTx: vi.fn(async (xdr: string) => ({ status: "signed", signedXdr: signed(xdr, true), submissionToken: "token", sponsored: true })),
    submitTx: vi.fn(async () => ({ status: "success", hash: "abc" })),
    ...overrides,
  } as unknown as PollarSigner;
}

const work = (signers: Signers) => signers(address)!.send(CALL);
const paidBy = (payer: string) => async () => ({ payer, charged: "1234", feeBump: payer !== address });

function clock() {
  let time = 0;
  return () => (time += 1_500);
}

describe("route A", () => {
  it("has Pollar sign and send what the app assembled, and says who paid", async () => {
    const { network, sent, confirm } = fakeNetwork();
    const pollar = fakePollar();
    const attempt = await tryRouteA("bond.faucet", { network, pollar, address, signIn, readFee: paidBy(sponsor.publicKey()), now: clock() }, work);

    expect(pollar.signTx).toHaveBeenCalledWith(payment().toXdr());
    expect(pollar.submitTx).toHaveBeenCalledWith(expect.any(String), { submissionToken: "token" });
    expect(sent).not.toHaveBeenCalled();
    expect(confirm).toHaveBeenCalledWith("abc", VALID_UNTIL);
    expect(attempt).toMatchObject({ signed: true, signingSecs: 1.5, saidSponsored: true, maxFee: "100", hash: "abc", error: null });
    expect(rowOf(attempt)).toEqual([
      signIn, "A", "bond.faucet", "yes", `yes (ledger: fee bump, 1234 stroops paid by ${sponsor.publicKey()})`, "abc", "1.5 s", "100 stroops", "-",
    ]);
  });

  it("goes by the ledger and not by what signTx said", async () => {
    const attempt = await tryRouteA("x", { network: fakeNetwork().network, pollar: fakePollar(), address, signIn, readFee: paidBy(address) }, work);
    expect(attempt.saidSponsored).toBe(true);
    expect(rowOf(attempt)[4]).toBe(`no (ledger: 1234 stroops paid by ${address})`);
  });

  it("keeps the refusal of signTx as it came and sends nothing", async () => {
    const refusal = { status: "error", code: "ANY_CODE", details: "why", message: "said so" };
    const pollar = fakePollar({ signTx: async () => refusal });
    const attempt = await tryRouteA("x", { network: fakeNetwork().network, pollar, address, signIn, readFee: paidBy(address) }, work);
    expect(pollar.submitTx).not.toHaveBeenCalled();
    expect(attempt).toMatchObject({ signed: false, hash: null, fee: null });
    expect(JSON.parse(attempt.error!)).toEqual({ step: "signTx", outcome: refusal });
  });

  it("keeps the refusal of submitTx, with the hash and the fee of a transaction that failed", async () => {
    const refusal = { status: "error", hash: "bad", resultCode: "txFailed" };
    const attempt = await tryRouteA("x", { network: fakeNetwork().network, pollar: fakePollar({ submitTx: async () => refusal }), address, signIn, readFee: paidBy(address) }, work);
    expect(attempt).toMatchObject({ signed: true, hash: "bad", fee: { charged: "1234" } });
    expect(JSON.parse(attempt.error!)).toEqual({ step: "submitTx", outcome: refusal });
  });

  it("does not send a signature over another transaction", async () => {
    const pollar = fakePollar({ signTx: async () => ({ status: "signed", signedXdr: signed(payment("7").toXdr(), false) }) });
    const attempt = await tryRouteA("x", { network: fakeNetwork().network, pollar, address, signIn, readFee: paidBy(address) }, work);
    expect(pollar.submitTx).not.toHaveBeenCalled();
    expect(attempt.error).toContain("Another transaction");
  });

  it("reports a call the network refuses before anything is signed", async () => {
    const { network } = fakeNetwork({ invoke: async () => Promise.reject(new PotosiError("NetworkUnavailable")) });
    const pollar = fakePollar();
    const attempt = await tryRouteA("x", { network, pollar, address, signIn, readFee: paidBy(address) }, work);
    expect(pollar.signTx).not.toHaveBeenCalled();
    expect(JSON.parse(attempt.error!)).toMatchObject({ errorName: "NetworkUnavailable" });
  });

  it("tells an own wallet that pays for itself from one whose fee Pollar pays", async () => {
    // An own wallet signs without a fee bump and without a token: Pollar decides about the fee when it sends.
    const signTx = async (xdr: string) => ({ status: "signed", signedXdr: signed(xdr, false) });
    const own = signInOf({ custody: "external", provider: "freighter" });
    const cells = async (payer: string) => {
      const pollar = fakePollar({ signTx });
      const attempt = await tryRouteA("x", { network: fakeNetwork().network, pollar, address, signIn: own, readFee: paidBy(payer) }, work);
      expect(pollar.submitTx).toHaveBeenCalledWith(expect.any(String), undefined);
      return rowOf(attempt);
    };
    expect((await cells(address)).slice(0, 5)).toEqual(["own wallet (freighter)", "A", "x", "yes", `no (ledger: 1234 stroops paid by ${address})`]);
    expect((await cells(sponsor.publicKey()))[4]).toMatch(/^yes \(ledger: fee bump/);
    expect(signInOf({ custody: "internal", provider: "google" })).toBe(signIn);
  });

  it("tells a passkey from Google and from an own wallet", async () => {
    const passkey = signInOf({ custody: "internal", provider: "passkey" }, true);
    const attempt = await tryRouteA("x", { network: fakeNetwork().network, pollar: fakePollar(), address, signIn: passkey, readFee: paidBy(sponsor.publicKey()) }, work);
    expect(rowOf(attempt)[0]).toBe("passkey (wallet managed by Pollar, each signature approved with the passkey)");
    expect(signInOf({ custody: "internal", provider: "passkey" })).toBe("passkey (wallet managed by Pollar)");
    // The passkey never signs for a wallet the person brought.
    expect(signInOf({ custody: "external", provider: "freighter" }, true)).toBe("own wallet (freighter)");
  });

  it("signs for no other address", async () => {
    let other: unknown;
    await tryRouteA("x", { network: fakeNetwork().network, pollar: fakePollar(), address, signIn, readFee: paidBy(address) }, async (signers) => {
      other = signers(sponsor.publicKey());
    });
    expect(other).toBeNull();
  });
});

describe("the text of an error", () => {
  it("keeps the message and every field of an Error", () => {
    const error = Object.assign(new Error("no"), { code: "SOME_CODE", body: { reason: 1n } });
    expect(JSON.parse(asItCame(error))).toEqual({ name: "Error", message: "no", code: "SOME_CODE", body: { reason: "1" } });
  });

  it("keeps what is not an object", () => {
    expect(asItCame("text")).toBe('"text"');
    expect(asItCame(undefined)).toBe("undefined");
  });
});

describe("the table to copy", () => {
  it("is Markdown, one line per attempt", () => {
    const attempt = { route: "A", signIn, address, call: "x", signed: false, signingSecs: null, saidSponsored: null, maxFee: null, hash: null, fee: null, error: "a|b\nc" } as const;
    const lines = tableText([attempt]).split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(`| ${COLUMNS.join(" | ")} |`);
    expect(lines[2]).toBe(`| ${signIn} | A | x | no | - | - | - | - | a\\|b c |`);
  });
});
