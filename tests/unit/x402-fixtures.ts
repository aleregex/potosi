/** Signed payments and a stand-in RPC for the x402 tests. Nothing here touches a network. */
import {
  Account,
  Address,
  Keypair,
  Networks,
  Operation,
  SorobanDataBuilder,
  StrKey,
  TransactionBuilder,
  authorizeEntry,
  nativeToScVal,
  xdr,
} from "@stellar/stellar-sdk";
import { Facilitator, type FacilitatorOptions, type Rpc } from "../../services/x402-api/facilitator.ts";
import { buildRequirements } from "../../services/x402-api/protocol.ts";

const contract = (byte: number) => StrKey.encodeContract(new Uint8Array(32).fill(byte));

export const PTSI = contract(1);
export const OTHER_TOKEN = contract(2);
export const payer = Keypair.random();
export const recipient = Keypair.random().publicKey();
export const stranger = Keypair.random().publicKey();
export const facilitatorKey = Keypair.random();
export const requirements = buildRequirements(PTSI, recipient);
/** The latest ledger of the stand-in network. */
export const LEDGER = 1_000;

export interface Sign {
  from?: Keypair;
  to?: string;
  amount?: bigint;
  asset?: string;
  method?: string;
  expiration?: number;
  nonce?: bigint;
  source?: string;
  operationSource?: string;
  /** Leave the authorization unsigned. */
  unsigned?: boolean;
  /** No authorization entry at all. */
  noAuth?: boolean;
  subInvocation?: boolean;
  sourceAccountCredentials?: boolean;
  twice?: boolean;
}

/** The XDR of a payment transaction, signed like a client would, with any part changed. */
export async function signed(changes: Sign = {}): Promise<string> {
  const from = changes.from ?? payer;
  const asset = changes.asset ?? PTSI;
  const method = changes.method ?? "transfer";
  const args = [
    nativeToScVal(from.publicKey(), { type: "address" }),
    nativeToScVal(changes.to ?? recipient, { type: "address" }),
    nativeToScVal(changes.amount ?? BigInt(requirements.amount), { type: "i128" }),
  ];
  const invocation = new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: Address.fromString(asset).toScAddress(),
        functionName: method,
        args,
      }),
    ),
    subInvocations: [],
  });
  if (changes.subInvocation) {
    invocation.subInvocations.push(
      new xdr.SorobanAuthorizedInvocation({ function: invocation.function, subInvocations: [] }),
    );
  }
  const expiration = changes.expiration ?? LEDGER + 12;
  let entry = new xdr.SorobanAuthorizationEntry({
    credentials: changes.sourceAccountCredentials
      ? xdr.SorobanCredentials.sorobanCredentialsSourceAccount()
      : xdr.SorobanCredentials.sorobanCredentialsAddress(
          new xdr.SorobanAddressCredentials({
            address: Address.fromString(from.publicKey()).toScAddress(),
            nonce: changes.nonce ?? 7n,
            signatureExpirationLedger: expiration,
            signature: xdr.ScVal.scvVoid(),
          }),
        ),
    rootInvocation: invocation,
  });
  if (!changes.unsigned && !changes.sourceAccountCredentials) {
    entry = await authorizeEntry(entry, from, expiration, Networks.TESTNET);
  }
  const operation = () =>
    Operation.invokeContractFunction({
      contract: asset,
      function: method,
      args,
      auth: changes.noAuth ? [] : [entry],
      source: changes.operationSource,
    });
  const builder = new TransactionBuilder(new Account(changes.source ?? Keypair.random().publicKey(), "0"), {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  }).addOperation(operation());
  if (changes.twice) builder.addOperation(operation());
  return builder.setTimeout(60).build().toXdr();
}

export const payment = (transaction: string, accepted: object = requirements) => ({
  x402Version: 2,
  accepted,
  payload: { transaction },
});

function contractIdOf(address: string) {
  const scAddress = Address.fromString(address).toScAddress();
  if (scAddress.type !== "scAddressTypeContract") throw new Error("not a contract");
  return scAddress.contractId;
}

export function transferEvent(
  change: { from?: string; to?: string; amount?: bigint; asset?: string; name?: string } = {},
): xdr.DiagnosticEvent {
  const address = (value: string) => nativeToScVal(value, { type: "address" });
  return new xdr.DiagnosticEvent({
    inSuccessfulContractCall: true,
    event: new xdr.ContractEvent({
      ext: xdr.ExtensionPoint.v0(),
      contractId: contractIdOf(change.asset ?? PTSI),
      type: xdr.ContractEventType.contract,
      body: xdr.ContractEventBody.v0(
        new xdr.ContractEventV0({
          topics: [
            nativeToScVal(change.name ?? "transfer", { type: "symbol" }),
            address(change.from ?? payer.publicKey()),
            address(change.to ?? recipient),
          ],
          data: nativeToScVal(change.amount ?? BigInt(requirements.amount), { type: "i128" }),
        }),
      ),
    }),
  });
}

export interface Network {
  events: xdr.DiagnosticEvent[];
  simulationError: string | null;
  resourceFee: number;
  send: "PENDING" | "ERROR";
  status: "SUCCESS" | "FAILED" | "NOT_FOUND";
  sent: unknown[];
}

export function network(changes: Partial<Network> = {}): Network & { rpc: Rpc } {
  const state: Network = {
    events: [transferEvent()],
    simulationError: null,
    resourceFee: 80_000,
    send: "PENDING",
    status: "SUCCESS",
    sent: [],
    ...changes,
  };
  const rpc = {
    getLatestLedger: async () => ({ sequence: LEDGER }),
    simulateTransaction: async () =>
      state.simulationError === null
        ? {
            transactionData: new SorobanDataBuilder().setResourceFee(state.resourceFee),
            minResourceFee: String(state.resourceFee),
            events: state.events,
          }
        : { error: state.simulationError, events: [] },
    getAccount: async () => new Account(facilitatorKey.publicKey(), "1"),
    sendTransaction: async (transaction: unknown) => {
      state.sent.push(transaction);
      return { status: state.send, hash: "ab".repeat(32) };
    },
    getTransaction: async () => ({ status: state.status }),
  } as unknown as Rpc;
  return Object.assign(state, { rpc });
}

export function facilitator(chain = network(), changes: Partial<FacilitatorOptions> = {}) {
  return new Facilitator({
    rpc: chain.rpc,
    signer: facilitatorKey,
    offered: requirements,
    ledgerSeconds: async () => 5,
    pollMs: 0,
    ...changes,
  });
}
