/**
 * Passkey accounts: create one, sign in to it, sign out, and sign with it. The
 * account contract and everything WebAuthn are Smart Account Kit's.
 */
import type { PasskeyAccess } from "../../backend";
import type { Address } from "../../client";
import { PotosiError } from "../../errors";
import { encodeAddress, encodeAmount, readAmount } from "../codec";
import type { SorobanNetwork } from "../network";
import type { Signers } from "../signer";
import { passkeyError } from "./errors";
import { passkeySigner, type SignAuthEntry } from "./signer";
import type { SponsorClient } from "./sponsor";
import type { PasskeyRecord, PasskeyStore } from "./store";

const APP_NAME = "Potosí";
const USER_NAME = "Potosí test account";

interface Deployed {
  success: boolean;
  hash?: string;
  error?: { message: string };
}

/** What is used of Smart Account Kit. `SmartAccountKit` satisfies it. */
export interface PasskeyKit {
  readonly contractId: string | undefined;
  createWallet(
    appName: string,
    userName: string,
    options: { autoSubmit: true; authenticatorSelection: { residentKey: "required" } },
  ): Promise<{ credentialId: string; contractId: string; submitResult?: Deployed }>;
  credentials: {
    deploy(credentialId: string, options: { autoSubmit: true }): Promise<{ contractId: string; submitResult?: Deployed }>;
  };
  connectWallet(
    options: { prompt: true; fresh: true } | { credentialId: string; contractId: string },
  ): Promise<{ credentialId: string; contractId: string } | null>;
  disconnect(): Promise<void>;
  signAuthEntry: SignAuthEntry;
}

export interface PasskeyOptions {
  network: SorobanNetwork;
  store: PasskeyStore;
  sponsor: SponsorClient;
  /** Loaded only when somebody uses a passkey. */
  loadKit: () => Promise<PasskeyKit>;
  /** Forgets what the tab holds about the account that leaves. */
  onSignOut: () => void;
}

export function passkeyAccounts(options: PasskeyOptions): PasskeyAccess & { signers: Signers } {
  const { network, store, sponsor, loadKit, onSignOut } = options;
  let kit: Promise<PasskeyKit> | null = null;
  const load = () => {
    kit ??= loadKit().catch((error: unknown) => {
      kit = null;
      throw passkeyError(error);
    });
    return kit;
  };

  function signerFor({ credentialId, contractId }: PasskeyRecord) {
    return passkeySigner({
      network,
      sponsor,
      contractId,
      connect: async () => {
        const loaded = await load();
        if (loaded.contractId !== contractId) await loaded.connectWallet({ credentialId, contractId });
        return (entry, signOptions) => loaded.signAuthEntry(entry, signOptions);
      },
    });
  }

  /** Waits until the app's own reads have seen the new account contract. */
  async function deployed(result: Deployed | undefined): Promise<void> {
    if (!result?.success) throw new PotosiError("SponsorRefused", result?.error?.message);
    if (result.hash) await network.confirm(result.hash, Number.MAX_SAFE_INTEGER);
  }

  /** Signs the account in. With `bonds` it first takes that many test bonds, signed with the passkey. */
  async function finish(record: PasskeyRecord, bonds: bigint): Promise<Address> {
    const { contractId } = record;
    if (bonds > 0n) await fill(contractId, record, bonds);
    store.save({ ...record, ready: true, signedIn: true });
    return contractId;
  }

  async function fill(contractId: Address, record: PasskeyRecord, bonds: bigint): Promise<void> {
    const { bond } = network.deployment;
    const held = readAmount(await network.view(bond, "balance", [encodeAddress(contractId)]));
    if (held < bonds) {
      await network.exclusively(contractId, () =>
        signerFor(record).send({ contractId: bond, method: "faucet", args: [encodeAddress(contractId), encodeAmount(bonds - held)] }),
      );
    }
  }

  /** Takes up an account left half made by a failure. null if there is nothing to take up. */
  async function resume(): Promise<PasskeyRecord | null> {
    const record = store.read();
    if (record === null || record.ready) return null;
    if (record.deployed) return record;
    const loaded = await load();
    // The kit may no longer hold this credential: then a new passkey is made.
    const retried = await loaded.credentials.deploy(record.credentialId, { autoSubmit: true }).catch(() => null);
    if (retried === null) {
      store.forget();
      return null;
    }
    await deployed(retried.submitResult);
    const next = { ...record, deployed: true };
    store.save(next);
    return next;
  }

  async function create(bonds: bigint): Promise<Address> {
    await sponsor.check();
    const pending = await resume();
    if (pending !== null) return finish(pending, bonds);
    const loaded = await load();
    const { credentialId, contractId, submitResult } = await loaded.createWallet(APP_NAME, USER_NAME, {
      autoSubmit: true,
      // Kept on the authenticator, so that signing in can find it without being told which.
      authenticatorSelection: { residentKey: "required" },
    });
    const record = { credentialId, contractId, deployed: false, ready: false, signedIn: false };
    store.save(record);
    await deployed(submitResult);
    store.save({ ...record, deployed: true });
    return finish({ ...record, deployed: true }, bonds);
  }

  async function signIn(bonds: bigint): Promise<Address> {
    const loaded = await load();
    const found = await loaded.connectWallet({ prompt: true, fresh: true });
    if (found === null) throw new PotosiError("PasskeyAccountMissing");
    const { credentialId, contractId } = found;
    const known = store.read();
    const record = { credentialId, contractId, deployed: true, ready: true, signedIn: true };
    // An account left without the bonds it was going to start with gets them now.
    if (known?.contractId === contractId && !known.ready) return finish({ ...record, ready: false, signedIn: false }, bonds);
    store.save(record);
    return contractId;
  }

  const asPotosi = async <T>(work: () => Promise<T>): Promise<T> => {
    try {
      return await work();
    } catch (error) {
      throw passkeyError(error);
    }
  };

  let entering: Promise<Address> | null = null;
  /** One prompt at a time, however many clicks. */
  const once = (work: () => Promise<Address>) => {
    entering ??= asPotosi(work).finally(() => {
      entering = null;
    });
    return entering;
  };

  return {
    create: (bonds = 0n) => once(() => create(bonds)),
    signIn: (bonds = 0n) => once(() => signIn(bonds)),
    current: () => {
      const record = store.read();
      return record?.signedIn && record.ready ? record.contractId : null;
    },
    known: () => store.read()?.ready === true,
    offered: () => sponsor.offered(),
    async signOut() {
      store.signOut();
      onSignOut();
      // Only forgets the kit's session; the passkey stays on the device.
      await (await kit?.catch(() => null))?.disconnect();
    },
    signers: (address) => {
      const record = store.read();
      return record?.contractId === address && record.deployed ? signerFor(record) : null;
    },
  };
}
