/**
 * What the sponsor agrees to pay for: one call of the Potosí vault, PTSI or
 * bond contract, authorized by one passkey account; or the deployment of such
 * an account. Everything is read from the request itself. Nothing here talks to
 * a network.
 */
import { Address, Networks, StrKey, hash, xdr } from "@stellar/stellar-sdk";
import passkey from "../../deployments/passkey-testnet.json" with { type: "json" };
import potosi from "../../deployments/testnet.json" with { type: "json" };
import { Refusal } from "./refusal.ts";

/** The desk that sells test bonds, once one is recorded, and its test USDC. */
const desk = (potosi as { desk?: { contractId: string; usdc: { contractId: string } } }).desk;

/** What a visitor calls to buy bonds: nothing when there is no desk. */
export function deskCalls(recorded: typeof desk): Record<string, readonly string[]> {
  return recorded === undefined ? {} : { [recorded.contractId]: ["buy"], [recorded.usdc.contractId]: ["faucet"] };
}

/**
 * The calls a visitor makes. Nothing an administrator or an issuer does is here. `exit` and
 * `settle` are the ways out when the price sources fail or no PTSI is left to repay with: like
 * the rest they need the signature of the account whose dollars or bonds they use.
 * tests/unit/outside-sponsor.test.ts compares this list with every operation of the app.
 */
export const ALLOWED_CALLS: Record<string, readonly string[]> = {
  [potosi.vault.contractId]: [
    "deposit",
    "mint",
    "pay",
    "repay",
    "withdraw",
    "sell",
    "redeem",
    "redeem_from",
    "exit",
    "settle",
    "close",
    "set_agent",
    "revoke_agent",
    "agent_topup",
    "agent_repay",
  ],
  [potosi.bond.contractId]: ["faucet", "approve", "transfer"],
  [potosi.ptsi.contractId]: ["approve", "transfer"],
  ...deskCalls(desk),
};

export const ACCOUNT_WASM = passkey.accountWasmSha256;

/** Every contract a sponsored transaction may run or read, apart from the account itself. */
const KNOWN_CONTRACTS = new Set([
  potosi.vault.contractId,
  potosi.bond.contractId,
  potosi.ptsi.contractId,
  potosi.price.contractId,
  ...Object.keys(deskCalls(desk)),
  ...potosi.testOracles.map((oracle) => oracle.contractId),
  passkey.webauthnVerifier,
]);

const MAX_AUTH_DEPTH = 4;
const MAX_ITEM_CHARS = 16_000;
/** A P-256 public key comes first in a passkey signer's data; the credential id follows. */
const PUBLIC_KEY_BYTES = 65;

export interface Request {
  kind: "call" | "deploy";
  /** The smart account that the sponsorship counts against. */
  account: string;
  func: xdr.HostFunction;
  auth: xdr.SorobanAuthorizationEntry[];
  /** For the log: the method called, or "create account". */
  label: string;
}

const refuse = (message: string): never => {
  throw new Refusal(422, message);
};

const same = (a: { toXdr(format: "base64"): string }, b: { toXdr(format: "base64"): string }) => a.toXdr("base64") === b.toXdr("base64");

function decode<T>(value: unknown, read: (text: string) => T): T {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_ITEM_CHARS) {
    throw new Refusal(400, "The request is not readable.");
  }
  try {
    return read(value);
  } catch {
    throw new Refusal(400, "The request is not readable.");
  }
}

/** Whose signature an entry carries. An entry signed by the paying account itself is never accepted. */
function signer(entry: xdr.SorobanAuthorizationEntry): string {
  const { credentials } = entry;
  if (credentials.type === "sorobanCredentialsAddress") return Address.fromScAddress(credentials.address.address).toString();
  if (credentials.type === "sorobanCredentialsAddressV2") return Address.fromScAddress(credentials.addressV2.address).toString();
  return refuse("The authorization has to be signed by the account itself.");
}

/** Every call under the signed one has to stay within Potosí. */
function checkNested(invocations: readonly xdr.SorobanAuthorizedInvocation[], depth: number): void {
  for (const invocation of invocations) {
    if (depth > MAX_AUTH_DEPTH) refuse("The authorization is nested too deeply.");
    const { function: fn } = invocation;
    if (
      fn.type !== "sorobanAuthorizedFunctionTypeContractFn" ||
      !(Address.fromScAddress(fn.contractFn.contractAddress).toString() in ALLOWED_CALLS)
    ) {
      refuse("The authorization reaches outside Potosí.");
    }
    checkNested(invocation.subInvocations, depth + 1);
  }
}

function checkCall(func: xdr.HostFunction & { type: "hostFunctionTypeInvokeContract" }, auth: xdr.SorobanAuthorizationEntry[]): Request {
  const call = func.invokeContract;
  const contractId = Address.fromScAddress(call.contractAddress).toString();
  const method = call.functionName.toString();
  if (!(contractId in ALLOWED_CALLS)) refuse("This is not a Potosí contract.");
  if (!ALLOWED_CALLS[contractId].includes(method)) refuse("The sponsor does not pay for this function.");
  if (auth.length !== 1) refuse("Exactly one authorization is expected.");
  const [entry] = auth;
  const account = signer(entry);
  if (!StrKey.isValidContract(account)) refuse("Only passkey accounts are sponsored.");
  const root = entry.rootInvocation;
  if (root.function.type !== "sorobanAuthorizedFunctionTypeContractFn" || !same(root.function.contractFn, call)) {
    refuse("The authorization is not for this call.");
  }
  checkNested(root.subInvocations, 1);
  return { kind: "call", account, func, auth, label: method };
}

/** The signer the new account is created with: one passkey, checked by the known verifier. */
function credentialIdOf(signers: xdr.ScVal): Uint8Array {
  const list = signers.type === "scvVec" ? signers.vec : null;
  const only = list?.length === 1 && list[0].type === "scvVec" ? list[0].vec : null;
  if (only?.length !== 3) return refuse("A new account needs exactly one passkey signer.");
  const [kind, verifier, data] = only;
  if (
    kind.type !== "scvSymbol" ||
    kind.sym.toString() !== "External" ||
    verifier.type !== "scvAddress" ||
    Address.fromScAddress(verifier.address).toString() !== passkey.webauthnVerifier ||
    data.type !== "scvBytes" ||
    data.bytes.value.length <= PUBLIC_KEY_BYTES
  ) {
    return refuse("A new account needs exactly one passkey signer.");
  }
  return data.bytes.value.slice(PUBLIC_KEY_BYTES);
}

function accountAddress(salt: Uint8Array): string {
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(new TextEncoder().encode(Networks.TESTNET)),
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({ address: new Address(passkey.kitDeployer).toScAddress(), salt }),
      ),
    }),
  );
  return StrKey.encodeContract(hash(preimage.toXdr()));
}

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");

function checkDeploy(func: xdr.HostFunction & { type: "hostFunctionTypeCreateContractV2" }, auth: xdr.SorobanAuthorizationEntry[]): Request {
  const create = func.createContractV2;
  const { contractIdPreimage, executable, constructorArgs } = create;
  if (contractIdPreimage.type !== "contractIdPreimageFromAddress") return refuse("This is not a passkey account deployment.");
  const { address, salt } = contractIdPreimage.fromAddress;
  if (Address.fromScAddress(address).toString() !== passkey.kitDeployer) refuse("This is not a passkey account deployment.");
  if (executable.type !== "contractExecutableWasm" || hex(executable.wasmHash.value) !== ACCOUNT_WASM) {
    refuse("This is not the account contract Potosí uses.");
  }
  if (constructorArgs.length !== 2) refuse("This is not a passkey account deployment.");
  const [signers, policies] = constructorArgs;
  if (policies.type !== "scvMap" || policies.map?.length !== 0) refuse("A new account starts without policies.");
  // The address is derived from the credential, so nobody can take another passkey's place.
  if (hex(hash(credentialIdOf(signers))) !== hex(salt.value)) refuse("The account address does not belong to this passkey.");

  if (auth.length !== 1 || signer(auth[0]) !== passkey.kitDeployer) refuse("Exactly one authorization of the deployer is expected.");
  const root = auth[0].rootInvocation;
  if (
    root.function.type !== "sorobanAuthorizedFunctionTypeCreateContractV2HostFn" ||
    !same(root.function.createContractV2HostFn, create) ||
    root.subInvocations.length !== 0
  ) {
    refuse("The authorization is not for this deployment.");
  }
  return { kind: "deploy", account: accountAddress(salt.value), func, auth, label: "create account" };
}

/**
 * The first contract in a simulated transaction's footprint that is neither
 * Potosí's, the passkey verifier nor the account. The account's code hash does
 * not say what runs when it signs: its owner chooses the verifiers and policies
 * its rules call, and could have the sponsor pay for anything they do. A
 * contract cannot run unless its instance is in the footprint, and the network
 * holds a transaction to the footprint it was sent with.
 */
export function strangerIn(footprint: xdr.LedgerFootprint, account: string): string | undefined {
  for (const key of [...footprint.readOnly, ...footprint.readWrite]) {
    if (key.type !== "contractData") continue;
    const owner = Address.fromScAddress(key.contractData.contract).toString();
    // An account (G...) runs no code: its entry here is the nonce of its signature.
    if (StrKey.isValidContract(owner) && owner !== account && !KNOWN_CONTRACTS.has(owner)) return owner;
  }
  return undefined;
}

/** Reads `{ func, auth }`, both base64 XDR, and says what it is or why not. */
export function checkRequest(body: unknown): Request {
  if (typeof body !== "object" || body === null) throw new Refusal(400, "The request is not readable.");
  const { func, auth, ...rest } = body as Record<string, unknown>;
  if (Object.keys(rest).length > 0 || !Array.isArray(auth) || auth.length > 2) {
    throw new Refusal(400, "Send { func, auth }: one call and its authorization.");
  }
  const hostFunction = decode(func, (text) => xdr.HostFunction.fromXdr(text, "base64"));
  const entries = auth.map((item) => decode(item, (text) => xdr.SorobanAuthorizationEntry.fromXdr(text, "base64")));
  if (hostFunction.type === "hostFunctionTypeInvokeContract") return checkCall(hostFunction, entries);
  if (hostFunction.type === "hostFunctionTypeCreateContractV2") return checkDeploy(hostFunction, entries);
  return refuse("The sponsor pays for Potosí calls and passkey accounts only.");
}
