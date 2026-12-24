/**
 * The signer of a passkey smart account. The account is a contract, so it
 * cannot be the source of a transaction: the passkey signs the authorization
 * of each call, and the fee sponsor sends it and pays.
 */
import { Address, StrKey, xdr } from "@stellar/stellar-sdk";
import { PotosiError } from "../../errors";
import type { Invocation, Recorded, SorobanNetwork } from "../network";
import type { AccountSigner } from "../signer";
import { passkeyError } from "./errors";
import type { SponsorClient } from "./sponsor";

/** How long a signature can be used: about ten minutes of ledgers. */
const SIGNATURE_LEDGERS = 120;
/** The rule a new account is created with: its passkey may authorize anything. */
const DEFAULT_RULE = 0;

/** The part of Smart Account Kit that signs, once it is connected to the account. */
export type SignAuthEntry = (
  entry: xdr.SorobanAuthorizationEntry,
  options: { contextRuleIds: number[]; expiration: number },
) => Promise<xdr.SorobanAuthorizationEntry>;

function addressOf(entry: xdr.SorobanAuthorizationEntry): string | null {
  const { credentials } = entry;
  if (credentials.type === "sorobanCredentialsAddress") return Address.fromScAddress(credentials.address.address).toString();
  if (credentials.type === "sorobanCredentialsAddressV2") return Address.fromScAddress(credentials.addressV2.address).toString();
  return null;
}

/** One rule has to be named for each call in the tree being authorized. */
export function countContexts(invocation: xdr.SorobanAuthorizedInvocation): number {
  return invocation.subInvocations.reduce((total, sub) => total + countContexts(sub), 1);
}

export function hostFunction({ contractId, method, args }: Invocation): xdr.HostFunction {
  return xdr.HostFunction.hostFunctionTypeInvokeContract(
    new xdr.InvokeContractArgs({
      contractAddress: new Address(contractId).toScAddress(),
      functionName: method,
      args,
    }),
  );
}

export function passkeySigner(options: {
  network: SorobanNetwork;
  sponsor: SponsorClient;
  contractId: string;
  /** Connects the kit to the account if needed. Asks for nothing by itself. */
  connect: () => Promise<SignAuthEntry>;
}): AccountSigner {
  const { network, sponsor, contractId, connect } = options;
  if (!StrKey.isValidContract(contractId)) throw new PotosiError("NotAuthorized");

  /** The dry run, refused if it needs any signature but this account's. */
  async function record(invocation: Invocation): Promise<Recorded> {
    const recorded = await network.record(invocation);
    if (recorded.auth.some((entry) => addressOf(entry) !== contractId)) throw new PotosiError("NotAuthorized");
    return recorded;
  }

  return {
    address: contractId,
    dryRun: async (invocation) => (await record(invocation)).events,
    async send(invocation, beforeSending) {
      const { auth, events } = await record(invocation);
      beforeSending?.(events);
      let signed: string[];
      try {
        const [sign, ledger] = await Promise.all([connect(), network.latestLedger()]);
        signed = [];
        // One prompt per authorization. Every call of this app needs exactly one.
        for (const entry of auth) {
          const contextRuleIds = Array<number>(countContexts(entry.rootInvocation)).fill(DEFAULT_RULE);
          signed.push((await sign(entry, { contextRuleIds, expiration: ledger + SIGNATURE_LEDGERS })).toXdr("base64"));
        }
      } catch (error) {
        throw passkeyError(error);
      }
      const { hash, validUntil } = await sponsor.submit(hostFunction(invocation).toXdr("base64"), signed);
      return network.confirm(hash, validUntil);
    },
  };
}
