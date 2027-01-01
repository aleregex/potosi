/**
 * An account that signs in through Pollar, a service: with Google or a passkey,
 * whose wallet Pollar manages, or with the visitor's own wallet. This app
 * builds and simulates each transaction as for any other account. Pollar, or
 * the visitor's wallet, signs it, and Pollar sends it and pays the fee.
 *
 * Nothing here imports Pollar's packages: whoever makes the backend hands over
 * the way to load them (app/pollar-client.ts), so that they are downloaded only
 * where somebody signs in, and the published client does not need them.
 */
import { FeeBumpTransaction, TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import type { PollarAccess, PollarQuestion, PollarSession, PollarSignIn, PollarStep, PollarWallet, PollarWay } from "../backend";
import type { Address } from "../client";
import { PotosiError, isPotosiError, type ErrorName } from "../errors";
import { sleep, type SorobanNetwork, type TransactionSigner } from "./network";
import type { Signers } from "./signer";
import type { SessionStore } from "./store";

/** An outcome that is not the one hoped for. Pollar gives it as a value, not as an exception. */
interface Refusal {
  code?: string;
  details?: string;
}

type Sent = ({ status: "success" | "pending"; hash?: string } | { status: "cosign_pending" } | { status: "error"; hash?: string }) & Refusal;

interface AuthNow {
  step: string;
  previousStep?: string;
  errorCode?: string;
  code?: string;
}

/** The part of Pollar's client that is used here. That it is so is checked where the client is made, in app/pollar-client.ts. */
export interface PollarSdk {
  ready(): Promise<void>;
  getAuthState(): AuthNow;
  onAuthStateChange(listener: (state: AuthNow) => void): () => void;
  login(options: { provider: string }): void;
  loginWithPasskey(): void;
  signUpWithPasskey(): void;
  cancelLogin(): void;
  logout(): Promise<void>;
  getWallet(): { custody: "internal" | "external" | "smart"; address: Address; provisioning?: string } | null;
  createWallet(): Promise<unknown>;
  refreshWalletState(): Promise<string | null>;
  createAccount(): Promise<Sent>;
  setTrustline(asset: { code: string; issuer: string }): Promise<Sent>;
  listWalletAdapters(): Array<{ id: string; meta: { label: string; iconUrl?: string }; chain: string }>;
  getWalletAdapter(id: string): { isAvailable(): Promise<boolean> } | undefined;
  onConfirmationRequest(listener: (pending: Array<{ passkey?: boolean; confirm(): void; reject(): void }>) => void): () => void;
  signTx(unsignedXdr: string): Promise<({ status: "signed"; signedXdr: string; submissionToken?: string; sponsored?: boolean } | { status: "cosign_pending" } | { status: "error" }) & Refusal>;
  submitTx(signedXdr: string, options?: { submissionToken?: string }): Promise<Sent>;
}

export interface PollarOptions {
  network: SorobanNetwork;
  session: SessionStore;
  load: () => Promise<PollarSdk>;
  /** Whether the account is on the network. */
  exists(address: Address): Promise<boolean>;
  /** The account's own XLM, in stroops. */
  xlm(address: Address): Promise<bigint>;
  /** Whether this browser can use passkeys at all. */
  passkeys?: () => boolean;
  /** Pause between two looks at a wallet that is being made. */
  pollMs?: number;
}

/**
 * How long a transaction stays valid while it is signed. Pollar may ask the
 * person first, and a passkey asks for a finger: signatures took up to 12 s when this
 * was measured. The same five minutes as for a wallet of the visitor's.
 */
const VALID_SECS = 300;
/** How many looks at a wallet that Pollar is still making. */
const READY_TRIES = 30;

const STEPS: Record<string, PollarStep> = {
  creating_session: "opening",
  opening_oauth: "google",
  connecting_wallet: "wallet",
  signing_wallet_challenge: "signature",
  creating_passkey: "passkey",
  authenticating_wallet: "entering",
  authenticating: "entering",
};

/** Pollar's codes that have a sentence of their own. Any other code is a rule that said no. */
const KNOWN: Record<string, ErrorName> = {
  SDK_CONFIRMATION_DECLINED: "SignatureDeclined",
  SDK_PASSKEY_CANCELLED: "PasskeyCancelled",
  SDK_PASSKEY_SETUP_REQUIRED: "PasskeyNotAccepted",
  SDK_PASSKEY_SIGNATURE_REQUIRED: "PasskeyNotAccepted",
  SDK_PASSKEY_NOT_IN_WALLET: "PasskeyNotAccepted",
  SDK_PASSKEY_APPROVAL_INVALID: "PasskeyNotAccepted",
  PASSKEY_VERIFICATION_FAILED: "PasskeyNotAccepted",
  PASSKEY_CHALLENGE_MISSING: "PasskeyNotAccepted",
  PASSKEY_UNKNOWN_CREDENTIAL: "PasskeyAccountMissing",
  SDK_WALLET_NOT_READY: "AccountNotReady",
  WALLET_NOT_FOUND: "AccountNotReady",
  APP_WALLET_NOT_FOUND: "AccountNotReady",
  SDK_WALLET_PROVISIONING_DISABLED: "SignInRefused",
  SDK_WALLET_PROVISIONING_UNSUPPORTED: "SignInRefused",
  SDK_WALLET_REQUIRED: "SignInEnded",
  NO_SESSION: "SignInEnded",
  SESSION_EXPIRED: "SignInEnded",
  SESSION_INVALID: "SignInEnded",
  SPONSOR_NOT_FUNDED: "FeeNotCovered",
  TX_INSUFFICIENT_BALANCE: "FeeNotCovered",
  TX_INSUFFICIENT_FEE: "FeeNotCovered",
  TX_LOW_RESERVE: "FeeNotCovered",
  TX_SOURCE_NOT_FOUND: "AccountNotReady",
  SDK_NETWORK_TIMEOUT: "SignInUnavailable",
  TX_CONTRACT_FAILED: "TransactionRejected",
  TX_BAD_SEQUENCE: "TransactionRejected",
  TX_TOO_LATE: "TransactionRejected",
  TX_SUBMIT_FAILED: "TransactionRejected",
};
/** After these the transaction may still be applied. */
const UNKNOWN_END = ["TX_NOT_CONFIRMED", "TX_SUBMIT_UNCONFIRMED", "SDK_NETWORK_TIMEOUT"];

/** The code of a refusal. Some of Pollar's come only as the text of the error, such as a closed passkey prompt. */
const codeOf = ({ code, details }: Refusal): string | undefined => code ?? (details !== undefined && /^[A-Z][A-Z0-9_]+$/.test(details) ? details : undefined);

/** What a refusal means here. `uncoded` is what it means when Pollar gave no code. */
export function pollarError(refusal: Refusal, uncoded: ErrorName = "SignInUnavailable"): PotosiError {
  const code = codeOf(refusal);
  return new PotosiError(code === undefined ? uncoded : (KNOWN[code] ?? "SignInRefused"));
}

/** Something thrown: by Pollar with a code, or by the browser when there was no answer. */
const thrown = (error: unknown): PotosiError =>
  isPotosiError(error) ? error : pollarError(typeof error === "object" && error !== null ? { code: (error as Refusal).code } : {});

/** Why a sign-in ended in an error. */
function signInError({ previousStep, errorCode, code }: AuthNow): PotosiError {
  if (code !== undefined) return pollarError({ code });
  // Nobody finished it: Google's window was left, or the time to use it ended.
  if (errorCode === "LOGIN_TIMEOUT" || errorCode === "SESSION_EXPIRED") return new PotosiError("SignInCancelled");
  if (previousStep === "creating_passkey") return new PotosiError("PasskeyCancelled");
  if (errorCode === "WALLET_CONNECT_FAILED") return new PotosiError("WalletDeclined");
  return new PotosiError(errorCode === "WALLET_AUTH_FAILED" || errorCode === "AUTH_FAILED" ? "SignInRefused" : "SignInUnavailable");
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

/** Whether the signed envelope holds the transaction that was asked for, inside a fee bump or not. */
function signsTheSame(asked: Transaction, signedXdr: string, passphrase: string): boolean {
  try {
    const signed = TransactionBuilder.fromXdr(signedXdr, passphrase);
    return hex((signed instanceof FeeBumpTransaction ? signed.innerTransaction : signed).hash()) === hex(asked.hash());
  } catch {
    return false;
  }
}

export function pollarAccounts({
  network,
  session,
  load: loadSdk,
  exists,
  xlm,
  passkeys = () => typeof PublicKeyCredential !== "undefined",
  pollMs = 1_500,
}: PollarOptions): PollarAccess & { signers: Signers } {
  const askListeners = new Set<(asking: boolean) => void>();
  const endListeners = new Set<() => void>();
  const questionListeners = new Set<(question: PollarQuestion | null) => void>();
  let question: PollarQuestion | null = null;
  let loading: Promise<PollarSdk> | null = null;
  /** The sign-in under way: a new one, or giving it up, makes it stop. */
  let attempt: { stop: (error: PotosiError) => void; kept: boolean } | null = null;
  /** Signed in at Pollar by this page, while its wallet was not ready: trying again goes on from there. */
  let halfway: PollarWay | null = null;
  let leaving = false;

  const tell = (asking: boolean) => askListeners.forEach((listener) => listener(asking));

  function end() {
    if (session.pollar() === null) return;
    session.savePollar(null);
    session.clearHistory();
    endListeners.forEach((listener) => listener());
  }

  /** Pollar's session is another one, or none: it ended there, or in another tab. */
  function check(sdk: PollarSdk) {
    const saved = session.pollar();
    if (saved === null || attempt !== null || leaving) return;
    const { step } = sdk.getAuthState();
    if (step === "idle" || step === "error") end();
    else if (step === "authenticated" && sdk.getWallet() !== null && sdk.getWallet()!.address !== saved.address) end();
  }

  function sdkOnce(): Promise<PollarSdk> {
    loading ??= (async () => {
      const sdk = await loadSdk();
      await sdk.ready();
      sdk.onConfirmationRequest((pending) => {
        const [first] = pending;
        question = first === undefined ? null : { passkey: first.passkey === true, yes: () => first.confirm(), no: () => first.reject() };
        questionListeners.forEach((listener) => listener(question));
      });
      sdk.onAuthStateChange(() => check(sdk));
      return sdk;
    })().catch(() => {
      // The next try loads it again.
      loading = null;
      throw new PotosiError("SignInUnavailable");
    });
    return loading;
  }

  /** The client, with the session of this account in it. */
  async function signedIn(address: Address): Promise<PollarSdk> {
    const sdk = await sdkOnce();
    check(sdk);
    if (session.pollar()?.address !== address || sdk.getAuthState().step !== "authenticated") throw new PotosiError("SignInEnded");
    return sdk;
  }

  /** What went wrong, unless what went wrong is that nobody is signed in any more. */
  async function because(address: Address, error: PotosiError): Promise<PotosiError> {
    return signedIn(address).then(
      () => error,
      () => new PotosiError("SignInEnded"),
    );
  }

  function signerOf({ address, way }: PollarSession): TransactionSigner {
    const signed = new WeakMap<Transaction, { xdr: string; token?: string }>();
    return {
      address,
      validSecs: VALID_SECS,
      async sign(transaction) {
        const sdk = await signedIn(address);
        if (way === "wallet") tell(true);
        const outcome = await sdk
          .signTx(transaction.toXdr())
          .catch((error: unknown) => ({ status: "error" as const, ...(error as Refusal) }))
          .finally(() => tell(false));
        if (outcome.status === "cosign_pending") throw new PotosiError("SignInRefused");
        if (outcome.status === "error") {
          // A wallet of the visitor's says no without a code.
          throw await because(address, pollarError(outcome, way === "wallet" ? "WalletDeclined" : "SignInUnavailable"));
        }
        if (!signsTheSame(transaction, outcome.signedXdr, network.info.passphrase)) throw new PotosiError("SignInRefused", "What came back signed was not what was asked.");
        // Never paid for with money from somewhere else without saying so: the visitor would not know who paid.
        if (outcome.sponsored === false && !(await canPay(address, transaction))) throw new PotosiError("FeeNotCovered");
        signed.set(transaction, { xdr: outcome.signedXdr, token: outcome.submissionToken });
      },
      async submit(transaction) {
        const { xdr, token } = signed.get(transaction)!;
        const sdk = await signedIn(address);
        const sent = await sdk.submitTx(xdr, token === undefined ? undefined : { submissionToken: token }).catch((error: unknown) => ({ status: "error" as const, ...(error as Refusal) }) as Sent);
        // With a hash the ledger decides, also of a failure: it names the contract's own reason.
        if ("hash" in sent && sent.hash) return sent.hash;
        if (sent.status === "cosign_pending") throw new PotosiError("SignInRefused");
        const code = codeOf(sent);
        // No clear answer does not mean that it was not sent.
        if (sent.status !== "error" || code === undefined || UNKNOWN_END.includes(code)) throw new PotosiError("Unconfirmed", `Check it at ${network.transactionUrl(hex(transaction.hash()))} before trying again.`);
        throw await because(address, pollarError(sent));
      },
    };
  }

  /** Whether the account's own XLM covers the most this transaction may cost. Not knowing is not a no: the network decides. */
  const canPay = (address: Address, transaction: Transaction) =>
    xlm(address).then(
      (own) => own >= BigInt(transaction.fee),
      () => true,
    );

  /** Pollar adds the trustline and pays for it. Its answer may come without a hash. */
  async function trust(address: Address, asset: string) {
    const [code, issuer] = asset.split(":");
    const sdk = await signedIn(address);
    const outcome = await sdk.setTrustline({ code, issuer }).catch((error: unknown) => ({ status: "error" as const, ...(error as Refusal) }) as Sent);
    const now = await network.ledgerTime();
    if ("hash" in outcome && outcome.hash) return network.confirm(outcome.hash, now + VALID_SECS);
    if (outcome.status === "success") return { hash: "", time: now, events: [] };
    if (outcome.status === "pending") throw new PotosiError("Unconfirmed");
    if (outcome.status === "cosign_pending") throw new PotosiError("SignInRefused");
    throw await because(address, pollarError(outcome, session.pollar()?.way === "wallet" ? "WalletDeclined" : "SignInUnavailable"));
  }

  /** Goes through the sign-in itself. Ends when Pollar has a session. */
  function through(sdk: PollarSdk, what: PollarSignIn, onStep: (step: PollarStep) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      let started = false;
      let stop = () => {};
      const settle = (finish: () => void) => {
        stop();
        finish();
      };
      stop = sdk.onAuthStateChange((state) => {
        // The first call tells how things were before.
        if (!started) return;
        if (state.step === "authenticated") settle(resolve);
        else if (state.step === "error") settle(() => reject(signInError(state)));
        else if (state.step === "wallet_not_installed") settle(() => reject(new PotosiError("WalletMissing")));
        else if (state.step === "idle") settle(() => reject(new PotosiError("SignInCancelled")));
        else if (STEPS[state.step] !== undefined) onStep(STEPS[state.step]);
      });
      started = true;
      if (what.way === "google") sdk.login({ provider: "google" });
      else if (what.way === "wallet") sdk.login({ provider: what.id });
      else if (what.create) sdk.signUpWithPasskey();
      else sdk.loginWithPasskey();
    });
  }

  /** Waits until the account can be used: its wallet made, and on the network. */
  async function prepared(sdk: PollarSdk, onStep: (step: PollarStep) => void): Promise<Address> {
    onStep("creating");
    if (sdk.getWallet() === null) await sdk.createWallet();
    const wallet = sdk.getWallet();
    if (wallet === null) throw new PotosiError("AccountNotReady");
    const { address, custody } = wallet;
    if (custody === "external") {
      if (!(await exists(address))) {
        const created = await sdk.createAccount();
        if (created.status !== "success" && created.status !== "pending") throw pollarError(created, "WalletDeclined");
      }
    } else {
      let state: string | null = wallet.provisioning ?? "READY";
      for (let tries = 0; state !== "READY"; tries += 1) {
        if (state === "FAILED" || tries === READY_TRIES) throw new PotosiError("AccountNotReady");
        await sleep(pollMs);
        state = (await sdk.refreshWalletState()) ?? state;
      }
    }
    // The wallet can be ready before a node of the network shows its account.
    await network.waitForAccount(address).catch(() => {
      throw new PotosiError("AccountNotReady");
    });
    return address;
  }

  async function enter(sdk: PollarSdk, what: PollarSignIn, onStep: (step: PollarStep) => void): Promise<Address> {
    // A passkey that was just made has its account already: making another would open a second one.
    if (halfway !== what.way || sdk.getAuthState().step !== "authenticated") {
      halfway = null;
      await through(sdk, what, onStep);
      halfway = what.way;
    }
    return prepared(sdk, onStep);
  }

  return {
    load: async () => void (await sdkOnce()),
    async wallets() {
      const sdk = await sdkOnce();
      const listed = sdk.listWalletAdapters().filter(({ chain }) => chain === "STELLAR");
      const here = await Promise.all(listed.map(({ id }) => sdk.getWalletAdapter(id)!.isAvailable().catch(() => false)));
      const found = new Map<string, PollarWallet>();
      listed.forEach(({ id, meta }, index) => {
        // Pollar brings a few wallets itself and the kit brings them again, with their pictures.
        const name = meta.label.toLowerCase();
        if (here[index] && (!found.has(name) || !found.get(name)!.icon)) found.set(name, { id, name: meta.label, icon: meta.iconUrl ?? "" });
      });
      return [...found.values()];
    },
    async signIn(what, onStep = () => {}) {
      if (what.way === "passkey" && !passkeys()) throw new PotosiError("PasskeyUnsupported");
      attempt?.stop(new PotosiError("SignInCancelled"));
      const mine = { stop: (error: PotosiError) => void error, kept: true };
      const stopped = new Promise<never>((_, reject) => {
        mine.stop = (error) => {
          mine.kept = false;
          reject(error);
        };
      });
      attempt = mine;
      onStep("opening");
      try {
        const sdk = await Promise.race([sdkOnce(), stopped]);
        const address = await Promise.race([enter(sdk, what, (step) => mine.kept && onStep(step)), stopped]);
        halfway = null;
        // Another account's operations are not this one's.
        session.clearHistory();
        const wallet = what.way === "wallet" ? sdk.listWalletAdapters().find(({ id }) => id === what.id)?.meta.label : undefined;
        session.savePollar({ address, way: what.way, ...(wallet === undefined ? {} : { wallet }) });
        return address;
      } catch (error) {
        throw thrown(error);
      } finally {
        if (attempt === mine) attempt = null;
      }
    },
    cancel() {
      const given = attempt;
      if (given === null) return;
      halfway = null;
      void loading?.then((sdk) => (sdk.getAuthState().step === "authenticated" ? sdk.logout() : sdk.cancelLogin())).catch(() => {});
      given.stop(new PotosiError("SignInCancelled"));
    },
    async signOut() {
      leaving = true;
      session.savePollar(null);
      session.clearHistory();
      // This browser forgets the session also when Pollar does not answer.
      await sdkOnce()
        .then((sdk) => sdk.logout())
        .catch(() => {})
        .finally(() => {
          leaving = false;
        });
    },
    current: () => session.pollar(),
    onAsk(listener) {
      askListeners.add(listener);
      return () => void askListeners.delete(listener);
    },
    onQuestion(listener) {
      questionListeners.add(listener);
      listener(question);
      return () => void questionListeners.delete(listener);
    },
    onEnd(listener) {
      endListeners.add(listener);
      return () => void endListeners.delete(listener);
    },
    signers: (address) => {
      const saved = session.pollar();
      if (saved === null || saved.address !== address) return null;
      const signer = signerOf(saved);
      return {
        address,
        dryRun: (invocation) => network.dryRun(address, invocation),
        send: (invocation, beforeSending) => network.invoke(signer, invocation, beforeSending),
        trust: (asset) => trust(address, asset),
        classic: (operations) => network.classic(signer, operations),
      };
    },
  };
}
