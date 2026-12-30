// @vitest-environment node
import { Asset, Keypair, Networks, Operation, TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Backend, PollarSignIn, PollarStep } from "@/lib/potosi/backend";
import type { Operation as Call } from "@/lib/potosi/client";
import { isPotosiError } from "@/lib/potosi/errors";
import { SCALE } from "@/lib/potosi/units";
import { testnetBackend, type TestnetOptions } from "@/lib/potosi/soroban/backend";
import { pollarError, type PollarSdk } from "@/lib/potosi/soroban/pollar";
import { NOT_FOUND, fastOptions, recorded, stubNetwork } from "@/lib/potosi/soroban/testing";

vi.mock("@/lib/potosi/soroban/deployment", async (original) => {
  const actual = await original<typeof import("@/lib/potosi/soroban/deployment")>();
  // The recording names the vault and the oracles of its day, whatever is deployed now.
  const { default: recording } = await import("@/lib/potosi/soroban/recorded.fixture.json");
  return { ...actual, TESTNET_DEPLOYMENT: { ...actual.TESTNET_DEPLOYMENT, vault: recording.vault, oracles: recording.oracles, marketPrices: false } };
});

type State = { step: string; previousStep?: string; errorCode?: string; code?: string };
type Wallet = NonNullable<ReturnType<PollarSdk["getWallet"]>>;

const HASH = "ab".repeat(32);
const sponsor = Keypair.random();

/** Pollar's client as it behaves, with every answer under the test's control. */
class Pollar implements PollarSdk {
  key = Keypair.random();
  state: State = { step: "idle" };
  wallet: Wallet | null = { custody: "internal", address: this.key.publicKey(), provisioning: "READY" };
  /** The states a sign-in goes through. */
  path: State[] = [{ step: "creating_session" }, { step: "opening_oauth" }, { step: "authenticating" }, { step: "authenticated" }];
  sponsored: boolean | undefined = true;
  answer: Awaited<ReturnType<PollarSdk["submitTx"]>> | Error = { status: "success", hash: HASH };
  refusal: { code?: string; details?: string } | null = null;
  signs: (asked: Transaction) => Transaction = (asked) => asked;
  submitted: Array<[string, unknown]> = [];
  begun: string[] = [];
  listeners = new Set<(state: State) => void>();
  pending: Parameters<Parameters<PollarSdk["onConfirmationRequest"]>[0]>[0] = [];
  asked: (pending: typeof this.pending) => void = () => {};

  ready = async () => {};
  getAuthState = () => this.state;
  onAuthStateChange = (listener: (state: State) => void) => {
    this.listeners.add(listener);
    listener(this.state);
    return () => void this.listeners.delete(listener);
  };
  go(state: State) {
    this.state = state;
    for (const listener of [...this.listeners]) listener(state);
  }
  private begin(what: string) {
    this.begun.push(what);
    void (async () => {
      for (const state of this.path) {
        await Promise.resolve();
        this.go(state);
      }
    })();
  }
  login = ({ provider }: { provider: string }) => this.begin(provider);
  loginWithPasskey = () => this.begin("passkey");
  signUpWithPasskey = () => this.begin("new passkey");
  cancelLogin = vi.fn(() => this.go({ step: "idle" }));
  logout = vi.fn(async () => this.go({ step: "idle" }));
  getWallet = () => this.wallet;
  createWallet = vi.fn(async (): Promise<unknown> => (this.wallet = { custody: "internal", address: this.key.publicKey() }));
  refreshWalletState = vi.fn(async (): Promise<string | null> => "READY");
  createAccount = vi.fn(async () => ({ status: "success" as const, hash: HASH }));
  setTrustline = vi.fn(async (): Promise<Awaited<ReturnType<PollarSdk["setTrustline"]>>> => ({ status: "success" }));
  listWalletAdapters = () => [
    { id: "albedo", meta: { label: "Albedo" }, chain: "STELLAR" },
    { id: "kit-albedo", meta: { label: "Albedo", iconUrl: "https://a.b/c.png" }, chain: "STELLAR" },
    { id: "gone", meta: { label: "Gone" }, chain: "STELLAR" },
    { id: "other", meta: { label: "Other" }, chain: "SOLANA" },
  ];
  getWalletAdapter = (id: string) => ({ isAvailable: async () => id !== "gone" });
  onConfirmationRequest = (listener: (pending: typeof this.pending) => void) => {
    this.asked = listener;
    listener(this.pending);
    return () => {};
  };
  signTx = async (xdr: string): Promise<Awaited<ReturnType<PollarSdk["signTx"]>>> => {
    if (this.refusal !== null) return { status: "error", ...this.refusal };
    const transaction = this.signs(TransactionBuilder.fromXdr(xdr, Networks.TESTNET) as Transaction);
    transaction.sign(this.key);
    if (!this.sponsored) return { status: "signed", signedXdr: transaction.toXdr(), sponsored: this.sponsored };
    const bump = TransactionBuilder.buildFeeBumpTransaction(sponsor, "1000000", transaction, Networks.TESTNET);
    bump.sign(sponsor);
    return { status: "signed", signedXdr: bump.toXdr(), submissionToken: "token", sponsored: true };
  };
  submitTx = async (xdr: string, options?: { submissionToken?: string }) => {
    this.submitted.push([xdr, options]);
    if (this.answer instanceof Error) throw this.answer;
    return this.answer;
  };
}

let network: ReturnType<typeof stubNetwork>;
let pollar: Pollar;
let options: TestnetOptions;
let backend: Backend;
const load = vi.fn(async (): Promise<PollarSdk> => pollar);

beforeEach(() => {
  network = stubNetwork();
  network.transaction = [NOT_FOUND, recorded.transactions.deposit];
  vi.stubGlobal("fetch", network.fetch);
  // What says that a browser has passkeys.
  vi.stubGlobal("PublicKeyCredential", class {});
  pollar = new Pollar();
  load.mockReset().mockImplementation(async () => pollar);
  options = { ...fastOptions(), pollar: load, sponsorUrl: null };
  backend = testnetBackend(options);
});

const GOOGLE: PollarSignIn = { way: "google" };
const name = (promise: Promise<unknown>) =>
  promise.then(
    () => "went through",
    (error: unknown) => (isPotosiError(error) ? error.errorName : String(error)),
  );
const enter = (what: PollarSignIn = GOOGLE) => backend.pollar!.signIn(what);
const deposit = (user: string): Call => ({ kind: "deposit", user, amount: 20n * SCALE });
/** Signs in and sends a deposit. */
async function send(what?: PollarSignIn) {
  const address = await enter(what);
  network.calls.length = 0;
  return backend.client(address).submit(deposit(address));
}
const xlm = (balance: string) => {
  network.horizon = () => new Response(JSON.stringify({ balances: [{ asset_type: "native", balance }] }));
};

describe("signing in through Pollar", () => {
  it("is not there without a way to load it", () => {
    expect(testnetBackend(fastOptions()).pollar).toBeNull();
  });

  it("loads nothing for who has no session, and for who has one at once", async () => {
    expect(backend.restore()).toBeNull();
    expect(load).not.toHaveBeenCalled();
    const address = await enter();
    load.mockClear();
    const again = testnetBackend(options);
    // The address is known before anything has loaded, so the account opens with no other screen before it.
    expect(again.restore()).toBe(address);
    expect(load).toHaveBeenCalledTimes(1);
    expect(again.pollar!.current()).toEqual({ address, way: "google" });
  });

  it("opens the account and tells each step", async () => {
    const steps: PollarStep[] = [];
    const address = await backend.pollar!.signIn(GOOGLE, (step) => steps.push(step));
    expect(address).toBe(pollar.key.publicKey());
    expect(steps).toEqual(["opening", "opening", "google", "entering", "creating"]);
    expect(pollar.begun).toEqual(["google"]);
    // The account is made by Pollar: the testnet faucet has no part in it.
    expect(network.calls).not.toContain("friendbot");
  });

  it.each<[PollarSignIn, string]>([
    [{ way: "wallet", id: "kit-albedo" }, "kit-albedo"],
    [{ way: "passkey", create: false }, "passkey"],
    [{ way: "passkey", create: true }, "new passkey"],
  ])("signs in with %o", async (what, begun) => {
    await enter(what);
    expect(pollar.begun).toEqual([begun]);
    expect(backend.pollar!.current()?.way).toBe(what.way);
  });

  it("lists the wallets this browser can open, each one once", async () => {
    expect(await backend.pollar!.wallets()).toEqual([{ id: "kit-albedo", name: "Albedo", icon: "https://a.b/c.png" }]);
  });

  it.each<[string, State]>([
    ["SignInUnavailable", { step: "error", previousStep: "creating_session", errorCode: "SESSION_CREATE_FAILED" }],
    ["SignInUnavailable", { step: "error", previousStep: "creating_session", errorCode: "UNEXPECTED_ERROR" }],
    ["SignInCancelled", { step: "error", previousStep: "authenticating", errorCode: "LOGIN_TIMEOUT" }],
    ["SignInCancelled", { step: "idle" }],
    ["PasskeyCancelled", { step: "error", previousStep: "creating_passkey", errorCode: "PASSKEY_FAILED" }],
    ["PasskeyAccountMissing", { step: "error", previousStep: "creating_passkey", errorCode: "PASSKEY_FAILED", code: "PASSKEY_UNKNOWN_CREDENTIAL" }],
    ["WalletDeclined", { step: "error", previousStep: "connecting_wallet", errorCode: "WALLET_CONNECT_FAILED" }],
    ["WalletMissing", { step: "wallet_not_installed" }],
    ["SignInRefused", { step: "error", previousStep: "creating_session", errorCode: "AUTH_FAILED" }],
  ])("says %s after %o, and remembers nobody", async (errorName, end) => {
    pollar.path = [{ step: "creating_session" }, end];
    expect(await name(enter())).toBe(errorName);
    expect(backend.restore()).toBeNull();
  });

  it("says that the service does not answer when its code does not load, and loads it again on the next try", async () => {
    load.mockRejectedValueOnce(new Error("offline"));
    expect(await name(enter())).toBe("SignInUnavailable");
    expect(await name(enter())).toBe("went through");
  });

  it("says when the browser has no passkeys", async () => {
    vi.stubGlobal("PublicKeyCredential", undefined);
    expect(await name(enter({ way: "passkey", create: true }))).toBe("PasskeyUnsupported");
    expect(pollar.begun).toEqual([]);
  });

  it("can be given up, and what comes later opens nothing", async () => {
    pollar.path = [{ step: "creating_session" }, { step: "opening_oauth" }];
    const entering = name(enter());
    await vi.waitFor(() => expect(pollar.state.step).toBe("opening_oauth"));
    backend.pollar!.cancel();
    expect(await entering).toBe("SignInCancelled");
    await vi.waitFor(() => expect(pollar.cancelLogin).toHaveBeenCalled());
    pollar.go({ step: "authenticated" });
    expect(backend.pollar!.current()).toBeNull();
  });

  it("asks for the wallet when the sign-in made none, and says when the settings give none", async () => {
    pollar.wallet = null;
    await enter();
    expect(pollar.createWallet).toHaveBeenCalledTimes(1);

    pollar = new Pollar();
    pollar.wallet = null;
    pollar.createWallet.mockRejectedValue(Object.assign(new Error("SDK_WALLET_PROVISIONING_DISABLED"), { code: "SDK_WALLET_PROVISIONING_DISABLED" }));
    backend = testnetBackend({ ...options, ...fastOptions() });
    expect(await name(enter())).toBe("SignInRefused");
  });

  it("goes on with the same new passkey when its wallet was not ready", async () => {
    pollar.wallet!.provisioning = "FAILED";
    const what: PollarSignIn = { way: "passkey", create: true };
    expect(await name(enter(what))).toBe("AccountNotReady");
    pollar.wallet!.provisioning = "READY";
    expect(await name(enter(what))).toBe("went through");
    // One passkey and one account, not two.
    expect(pollar.begun).toEqual(["new passkey"]);
  });

  it("has Pollar put a wallet of the visitor's on testnet when it is not there", async () => {
    pollar.wallet = { custody: "external", address: pollar.key.publicKey() };
    network.horizon = () => new Response("", { status: 404 });
    await enter({ way: "wallet", id: "kit-albedo" });
    expect(pollar.createAccount).toHaveBeenCalledTimes(1);
    expect(network.calls).not.toContain("friendbot");
  });
});

describe("ending a session of Pollar's", () => {
  it("signs out there and forgets it here, and coming back gives the same account", async () => {
    const address = await enter();
    await backend.pollar!.signOut();
    expect(pollar.logout).toHaveBeenCalledTimes(1);
    expect(backend.restore()).toBeNull();
    expect(await enter()).toBe(address);
  });

  it("forgets it here also when Pollar does not answer", async () => {
    await enter();
    pollar.logout.mockRejectedValue(new Error("offline"));
    await backend.pollar!.signOut();
    expect(backend.pollar!.current()).toBeNull();
  });

  it("tells when it ended somewhere else", async () => {
    await enter();
    const ended = vi.fn();
    backend.pollar!.onEnd(ended);
    pollar.go({ step: "idle" });
    expect(ended).toHaveBeenCalledTimes(1);
    expect(backend.restore()).toBeNull();
  });

  it("ends it when another account signed in to Pollar", async () => {
    await enter();
    const ended = vi.fn();
    backend.pollar!.onEnd(ended);
    pollar.wallet = { custody: "internal", address: Keypair.random().publicKey() };
    pollar.go({ step: "authenticated" });
    expect(ended).toHaveBeenCalledTimes(1);
  });
});

describe("a call signed through Pollar", () => {
  it("is built here, signed and sent by Pollar, and read from the ledger", async () => {
    const receipt = await send();
    expect(receipt.hash).toBe(HASH);
    expect(pollar.submitted).toHaveLength(1);
    expect(pollar.submitted[0][1]).toEqual({ submissionToken: "token" });
    // Only Pollar sends it.
    expect(network.calls).not.toContain("sendTransaction");
  });

  it("is valid for five minutes, whoever has to approve it", async () => {
    let until = 0;
    pollar.signs = (asked) => {
      until = Number(asked.timeBounds!.maxTime);
      return asked;
    };
    await send();
    expect(until - (await backend.client(null).price()).now).toBe(300);
  });

  it("is not sent when what comes back signed is another one", async () => {
    pollar.signs = (asked) =>
      new TransactionBuilder({ accountId: () => asked.source, sequenceNumber: () => "7", incrementSequenceNumber: () => {} } as never, { fee: "100", networkPassphrase: Networks.TESTNET })
        .addOperation(Operation.payment({ destination: sponsor.publicKey(), asset: Asset.native(), amount: "1" }))
        .setTimebounds(0, 0)
        .build();
    expect(await name(send())).toBe("SignInRefused");
    expect(pollar.submitted).toEqual([]);
  });

  it.each<[string, PollarSignIn, { code?: string; details?: string }]>([
    ["SignatureDeclined", GOOGLE, { code: "SDK_CONFIRMATION_DECLINED" }],
    ["WalletDeclined", { way: "wallet", id: "kit-albedo" }, { details: "User declined access" }],
    // Pollar gives this one as the text of the error, with no code.
    ["PasskeyCancelled", { way: "passkey", create: false }, { details: "SDK_PASSKEY_CANCELLED" }],
    ["PasskeyNotAccepted", { way: "passkey", create: false }, { code: "SDK_PASSKEY_NOT_IN_WALLET" }],
    ["PasskeyNotAccepted", { way: "passkey", create: false }, { code: "SDK_PASSKEY_APPROVAL_INVALID" }],
    ["SignInRefused", GOOGLE, { code: "TX_FEE_LIMIT_EXCEEDED" }],
    ["AccountNotReady", GOOGLE, { code: "SDK_WALLET_NOT_READY", details: "unfunded" }],
    ["SignInUnavailable", GOOGLE, { details: "Failed to fetch" }],
    ["FeeNotCovered", GOOGLE, { code: "SPONSOR_NOT_FUNDED" }],
  ])("ends in %s with %o after %o, and nothing is sent", async (errorName, what, refusal) => {
    pollar.refusal = refusal;
    expect(await name(send(what))).toBe(errorName);
    expect(pollar.submitted).toEqual([]);
  });

  it("says that the session ended, whatever Pollar answered", async () => {
    const address = await enter();
    pollar.signTx = async () => {
      pollar.go({ step: "idle" });
      return { status: "error", details: "Failed to fetch" };
    };
    expect(await name(backend.client(address).submit(deposit(address)))).toBe("SignInEnded");
  });

  it("says when nobody pays the fee, and never asks the faucet for it", async () => {
    pollar.sponsored = false;
    xlm("0.0000000");
    expect(await name(send())).toBe("FeeNotCovered");
    expect(pollar.submitted).toEqual([]);
    expect(network.calls).not.toContain("friendbot");
  });

  it("is sent without a sponsor when the account can pay for it", async () => {
    pollar.sponsored = false;
    xlm("100.0000000");
    expect(await name(send())).toBe("went through");
  });

  it.each<[string, Pollar["answer"]]>([
    ["SignInRefused", { status: "error", code: "RATE_LIMITED" }],
    ["TransactionRejected", { status: "error", code: "TX_BAD_SEQUENCE" }],
    ["FeeNotCovered", { status: "error", code: "TX_INSUFFICIENT_BALANCE" }],
    // It may have been sent: the app looks before it sends again.
    ["Unconfirmed", { status: "error", code: "TX_NOT_CONFIRMED" }],
    ["Unconfirmed", { status: "error", details: "Failed to fetch" }],
    ["Unconfirmed", new Error("offline")],
    // With a hash the ledger decides, and the recorded one went through.
    ["went through", { status: "error", hash: HASH, code: "TX_CONTRACT_FAILED" }],
    ["went through", { status: "pending", hash: HASH }],
  ])("ends in %s when sending it answers %o", async (errorName, answer) => {
    pollar.answer = answer;
    expect(await name(send())).toBe(errorName);
  });

  it("tells the screens while the visitor's own wallet is asked, and only then", async () => {
    const asked: boolean[] = [];
    backend.pollar!.onAsk((asking) => asked.push(asking));
    await send();
    expect(asked).not.toContain(true);
    asked.length = 0;
    await send({ way: "wallet", id: "kit-albedo" });
    expect(asked).toEqual([true, false]);
  });

  it("puts Pollar's question to the person", async () => {
    await backend.pollar!.load();
    const heard: Array<boolean | null> = [];
    let yes = () => {};
    backend.pollar!.onQuestion((question) => {
      heard.push(question?.passkey ?? null);
      if (question) yes = question.yes;
    });
    const confirm = vi.fn();
    pollar.asked([{ passkey: true, confirm, reject: () => {} }]);
    yes();
    pollar.asked([]);
    expect(heard).toEqual([null, true, null]);
    expect(confirm).toHaveBeenCalledTimes(1);
  });
});

it("gives every code it does not know the same meaning: a rule said no", () => {
  expect(pollarError({ code: "SDK_SOMETHING_NEW" }).errorName).toBe("SignInRefused");
  expect(pollarError({}).errorName).toBe("SignInUnavailable");
});
