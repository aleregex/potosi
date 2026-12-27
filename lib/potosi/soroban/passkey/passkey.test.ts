// @vitest-environment node
import { Address, Keypair, StrKey, xdr } from "@stellar/stellar-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PotosiError } from "../../errors";
import { testnetBackend } from "../backend";
import { TESTNET_DEPLOYMENT } from "../deployment";
import type { SorobanNetwork } from "../network";
import { fastOptions, recorded, stubNetwork } from "../testing";
import { memoryStore } from "../store";
import { passkeyAccounts, type PasskeyKit } from "./access";
import { sponsorUrl } from "./config";
import { passkeyError } from "./errors";
import { countContexts, passkeySigner } from "./signer";
import { SponsorClient } from "./sponsor";
import { PasskeyStore, type PasskeyRecord } from "./store";

const ACCOUNT = StrKey.encodeContract(new Uint8Array(32).fill(7));
const OTHER = StrKey.encodeContract(new Uint8Array(32).fill(8));
const VAULT = TESTNET_DEPLOYMENT.vault;
const RECORD: PasskeyRecord = { credentialId: "Y3JlZGVudGlhbA", contractId: ACCOUNT, deployed: true, ready: true, signedIn: true };

const domError = (name: string) => Object.assign(new Error("The operation either timed out or was not allowed."), { name });

async function errorName(promise: Promise<unknown>): Promise<string> {
  const error: unknown = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(PotosiError);
  return (error as PotosiError).errorName;
}

describe("error mapping", () => {
  it("reads a cancelled or timed out prompt as cancelled", () => {
    expect(passkeyError(domError("NotAllowedError")).errorName).toBe("PasskeyCancelled");
    expect(passkeyError(domError("AbortError")).errorName).toBe("PasskeyCancelled");
  });

  it("says when a passkey has no account", () => {
    const error = new Error("Smart account contract not found on-chain for credential abc. The wallet may not have been deployed yet.");
    expect(passkeyError(error).errorName).toBe("PasskeyAccountMissing");
  });

  it("says when passkeys cannot be used", () => {
    expect(passkeyError(domError("SecurityError")).errorName).toBe("PasskeyUnsupported");
    expect(passkeyError(new Error("WebAuthn is not supported in this browser")).errorName).toBe("PasskeyUnsupported");
  });

  it("keeps an error that already says more, and calls the rest a network failure", () => {
    expect(passkeyError(new PotosiError("AboveLimit")).errorName).toBe("AboveLimit");
    expect(passkeyError(new TypeError("boom")).errorName).toBe("NetworkUnavailable");
  });
});

describe("sponsor address", () => {
  it("is the configured one", () => {
    expect(sponsorUrl("https://fees.example/", "https://potosi.example")).toBe("https://fees.example");
  });

  it("is the app's own when none is configured, wherever it runs", () => {
    expect(sponsorUrl(undefined, "http://localhost:3000")).toBe("http://localhost:3000/api/sponsor");
    expect(sponsorUrl("", "https://potosi.example")).toBe("https://potosi.example/api/sponsor");
    expect(sponsorUrl(undefined, undefined)).toBeNull();
  });

  it("can be a path of the site itself", () => {
    expect(sponsorUrl("/api/sponsor/", "https://potosi.example")).toBe("https://potosi.example/api/sponsor");
    expect(sponsorUrl("/api/sponsor", undefined)).toBeNull();
  });
});

describe("what is remembered", () => {
  const storage = memoryStore();
  const store = new PasskeyStore(storage, VAULT);
  beforeEach(() => store.forget());

  it("is the credential id and the account address, and nothing else", () => {
    store.save({ ...RECORD, secret: "not to be kept" } as PasskeyRecord);
    expect(JSON.parse(storage.getItem(`potosi.testnet.passkey.${VAULT}`)!)).toEqual(RECORD);
    expect(store.read()).toEqual(RECORD);
  });

  it("survives signing out, as signed out", () => {
    store.save(RECORD);
    store.signOut();
    expect(store.read()).toEqual({ ...RECORD, signedIn: false });
  });

  it("ignores what it cannot read, and another deployment's account", () => {
    storage.setItem(`potosi.testnet.passkey.${VAULT}`, "{");
    expect(store.read()).toBeNull();
    store.save(RECORD);
    expect(new PasskeyStore(storage, OTHER).read()).toBeNull();
  });
});

describe("which account signs", () => {
  beforeEach(() => vi.stubGlobal("fetch", stubNetwork().fetch));

  function options(record: PasskeyRecord | null) {
    const passkeyStorage = memoryStore();
    if (record) new PasskeyStore(passkeyStorage, VAULT).save(record);
    return { ...fastOptions(), sponsorUrl: "https://sponsor.test", passkeyStorage };
  }

  it("opens the signed-in passkey account", () => {
    expect(testnetBackend(options(RECORD)).restore()).toBe(ACCOUNT);
  });

  it("does not open a signed-out or unfinished one", () => {
    expect(testnetBackend(options({ ...RECORD, signedIn: false })).restore()).toBeNull();
    expect(testnetBackend(options({ ...RECORD, ready: false })).restore()).toBeNull();
  });

  it("opens the tab's test account when no passkey account is signed in", async () => {
    const backend = testnetBackend(options({ ...RECORD, signedIn: false }));
    const address = await backend.enter(1_000n);
    expect(backend.restore()).toBe(address);
    expect(address).not.toBe(ACCOUNT);
  });

  it("has no passkey accounts without a sponsor", () => {
    const backend = testnetBackend({ ...options(RECORD), sponsorUrl: null });
    expect(backend.passkey).toBeNull();
    expect(backend.restore()).toBeNull();
  });

  it("cannot sign for an account that is neither", async () => {
    const backend = testnetBackend(options(RECORD));
    const client = backend.client(recorded.account);
    expect(await errorName(client.submit({ kind: "deposit", user: recorded.account, amount: 1n }))).toBe("NotAuthorized");
  });
});

describe("creating and signing in", () => {
  let storage: ReturnType<typeof memoryStore>;
  let kit: PasskeyKit;
  let healthy: boolean;
  let network: SorobanNetwork;

  function accounts() {
    const sponsor = new SponsorClient("https://sponsor.test");
    vi.spyOn(sponsor, "check").mockImplementation(async () => {
      if (!healthy) throw new PotosiError("SponsorUnavailable");
    });
    return passkeyAccounts({
      network,
      store: new PasskeyStore(storage, VAULT),
      sponsor,
      loadKit: async () => kit,
      onSignOut: () => {},
    });
  }

  beforeEach(() => {
    storage = memoryStore();
    healthy = true;
    network = {} as SorobanNetwork;
    kit = {
      contractId: undefined,
      createWallet: vi.fn(async () => Promise.reject(domError("NotAllowedError"))),
      credentials: { deploy: vi.fn() },
      connectWallet: vi.fn(async () => null),
      disconnect: vi.fn(async () => {}),
      signAuthEntry: vi.fn(),
    };
  });

  const stored = () => new PasskeyStore(storage, VAULT).read();

  it("keeps nothing when the passkey prompt is cancelled", async () => {
    expect(await errorName(accounts().create())).toBe("PasskeyCancelled");
    expect(stored()).toBeNull();
  });

  it("makes no passkey when nobody can pay for its account", async () => {
    healthy = false;
    expect(await errorName(accounts().create())).toBe("SponsorUnavailable");
    expect(kit.createWallet).not.toHaveBeenCalled();
  });

  it("remembers a passkey whose account failed to deploy, to try again with it", async () => {
    kit.createWallet = vi.fn(async () => ({
      credentialId: RECORD.credentialId,
      contractId: ACCOUNT,
      submitResult: { success: false, error: { message: "Over today's limit." } },
    }));
    const access = accounts();
    await expect(access.create()).rejects.toThrow("Over today's limit.");
    expect(stored()).toMatchObject({ contractId: ACCOUNT, deployed: false, signedIn: false });
    expect(access.current()).toBeNull();

    kit.credentials.deploy = vi.fn(async () => ({ contractId: ACCOUNT, submitResult: { success: false } }));
    expect(await errorName(access.create())).toBe("SponsorRefused");
    expect(kit.credentials.deploy).toHaveBeenCalledWith(RECORD.credentialId, { autoSubmit: true });
    expect(kit.createWallet).toHaveBeenCalledTimes(1);
  });

  it("asks once for a new account, and a second time only when it is to start with bonds", async () => {
    kit.createWallet = vi.fn(async () => ({ credentialId: RECORD.credentialId, contractId: ACCOUNT, submitResult: { success: true } }));
    const view = vi.fn(async () => 0n);
    network = {
      deployment: TESTNET_DEPLOYMENT,
      view,
      exclusively: async (_account: string, work: () => Promise<unknown>) => work(),
      record: async () => ({ auth: [], events: [] }),
      latestLedger: async () => Promise.reject(domError("NotAllowedError")),
    } as unknown as SorobanNetwork;
    const access = accounts();
    expect(await access.create()).toBe(ACCOUNT);
    expect(access.current()).toBe(ACCOUNT);
    expect(view).not.toHaveBeenCalled();

    // The second prompt is cancelled: the account waits, and what is left is asked for again.
    storage = memoryStore();
    const full = accounts();
    expect(await errorName(full.create(5n))).toBe("PasskeyCancelled");
    expect(full.current()).toBeNull();
    expect(stored()).toMatchObject({ deployed: true, ready: false });
    expect(await full.create()).toBe(ACCOUNT);
    expect(kit.createWallet).toHaveBeenCalledTimes(2);
  });

  it("reports a cancelled or a missing passkey on sign-in", async () => {
    kit.connectWallet = vi.fn(async () => Promise.reject(domError("NotAllowedError")));
    expect(await errorName(accounts().signIn())).toBe("PasskeyCancelled");
    kit.connectWallet = vi.fn(async () => null);
    expect(await errorName(accounts().signIn())).toBe("PasskeyAccountMissing");
    expect(stored()).toBeNull();
  });

  it("signs in to the account of the passkey, and out again", async () => {
    kit.connectWallet = vi.fn(async () => ({ credentialId: RECORD.credentialId, contractId: ACCOUNT }));
    const access = accounts();
    expect(await access.signIn()).toBe(ACCOUNT);
    expect(access.current()).toBe(ACCOUNT);
    expect(access.signers(ACCOUNT)?.address).toBe(ACCOUNT);
    expect(access.signers(OTHER)).toBeNull();
    await access.signOut();
    expect(access.current()).toBeNull();
    expect(kit.disconnect).toHaveBeenCalled();
  });
});

describe("signing a call", () => {
  const invocation = { contractId: VAULT, method: "deposit", args: [new Address(ACCOUNT).toScVal()] };

  function invoked(contractId: string, subInvocations: xdr.SorobanAuthorizedInvocation[] = []) {
    return new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({ contractAddress: new Address(contractId).toScAddress(), functionName: "f", args: [] }),
      ),
      subInvocations,
    });
  }

  function entry(address: string) {
    return new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
        new xdr.SorobanAddressCredentials({
          address: new Address(address).toScAddress(),
          nonce: 1n,
          signatureExpirationLedger: 0,
          signature: xdr.ScVal.scvVoid(),
        }),
      ),
      rootInvocation: invoked(VAULT, [invoked(TESTNET_DEPLOYMENT.bond)]),
    });
  }

  function setup(address: string, sign = vi.fn(async () => Promise.reject(domError("NotAllowedError")))) {
    const sponsor = new SponsorClient("https://sponsor.test");
    const submit = vi.spyOn(sponsor, "submit");
    const network = {
      record: async () => ({ auth: [entry(address)], events: [] }),
      latestLedger: async () => 1000,
    } as unknown as SorobanNetwork;
    return { sign, submit, signer: passkeySigner({ network, sponsor, contractId: ACCOUNT, connect: async () => sign }) };
  }

  it("names one rule for every call being authorized", () => {
    expect(countContexts(invoked(VAULT, [invoked(VAULT, [invoked(VAULT)]), invoked(VAULT)]))).toBe(4);
  });

  it("sends nothing when the prompt is cancelled", async () => {
    const { signer, sign, submit } = setup(ACCOUNT);
    expect(await errorName(signer.send(invocation))).toBe("PasskeyCancelled");
    expect(sign).toHaveBeenCalledWith(expect.anything(), { contextRuleIds: [0, 0], expiration: 1120 });
    expect(submit).not.toHaveBeenCalled();
  });

  it("asks for no passkey when the call needs someone else's signature", async () => {
    for (const address of [OTHER, Keypair.random().publicKey()]) {
      const { signer, sign } = setup(address);
      expect(await errorName(signer.send(invocation))).toBe("NotAuthorized");
      expect(sign).not.toHaveBeenCalled();
    }
  });
});
