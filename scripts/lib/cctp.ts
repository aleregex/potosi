/**
 * The parts of `pnpm cctp` that touch nothing: addresses, amounts, the encoding
 * of the Stellar recipient, the checks on an attested message and the guards
 * that keep it on test networks. Sources: docs/cctp.md.
 */
import { StrKey } from "@stellar/stellar-sdk";

export const SEPOLIA = {
  chainId: 11155111,
  domain: 0,
  tokenMessenger: "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA",
  usdc: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
  defaultRpcUrl: "https://ethereum-sepolia-rpc.publicnode.com",
} as const;

export const STELLAR = {
  domain: 27,
  passphrase: "Test SDF Network ; September 2015",
  rpcUrl: "https://soroban-testnet.stellar.org",
  horizonUrl: "https://horizon-testnet.stellar.org",
  forwarder: "CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ",
  messageTransmitter: "CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY",
  tokenMessengerMinter: "CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP",
  usdcIssuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  usdcContract: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
} as const;

export const IRIS_URL = "https://iris-api-sandbox.circle.com";

/** `minFinalityThreshold` of a burn. */
export const STANDARD = 2000;
export const FAST = 1000;

export function assertSepolia(chainId: number): void {
  if (chainId !== SEPOLIA.chainId) {
    throw new Error(
      `refusing chain id ${chainId}: only Ethereum Sepolia (${SEPOLIA.chainId}) is allowed, never a mainnet`,
    );
  }
}

export function assertStellarTestnet(passphrase: string): void {
  if (passphrase !== STELLAR.passphrase) {
    throw new Error(`refusing the Stellar network "${passphrase}": only testnet is allowed`);
  }
}

/** A USDC amount with up to 6 decimals, in millionths: what CCTP carries. */
export function parseUsdc(text: string): bigint {
  const match = text.match(/^(\d{1,12})(?:\.(\d{1,6}))?$/);
  if (!match) throw new Error(`"${text}" is not a USDC amount with at most 6 decimals`);
  const amount = BigInt(match[1]) * 1_000_000n + BigInt((match[2] ?? "").padEnd(6, "0"));
  if (amount === 0n) throw new Error("the amount must be above zero");
  return amount;
}

export function formatUnits(amount: bigint, decimals: number): string {
  const unit = 10n ** BigInt(decimals);
  return `${amount / unit}.${String(amount % unit).padStart(decimals, "0")}`;
}

/** The most the burn may pay: the quoted basis points plus 20%, rounded up. */
export function maxFee(amount: bigint, basisPoints: number): bigint {
  if (!Number.isFinite(basisPoints) || basisPoints < 0) throw new Error("the fee quote is not usable");
  const thousandths = BigInt(Math.round(basisPoints * 1000));
  const divisor = 10_000n * 1000n * 10n;
  const fee = (amount * thousandths * 12n + divisor - 1n) / divisor;
  if (fee >= amount) throw new Error("the fee would take the whole amount");
  return fee;
}

/** The Stellar recipient: an account (`G...`) or a contract (`C...`). */
export function assertRecipient(address: string): void {
  if (!StrKey.isValidEd25519PublicKey(address) && !StrKey.isValidContract(address)) {
    throw new Error(`"${address}" is not a Stellar account (G...) or contract (C...) address`);
  }
}

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");

export const contractToBytes32 = (address: string) => `0x${hex(StrKey.decodeContract(address))}`;

export const evmToBytes32 = (address: string) =>
  `0x${address.slice(2).toLowerCase().padStart(64, "0")}`;

/** Tells `CctpForwarder` who receives: 24 zero bytes, version 0, the length, the address as text. */
export function forwardHookData(recipient: string): string {
  assertRecipient(recipient);
  const text = Buffer.from(recipient, "utf8");
  const data = Buffer.alloc(32 + text.length);
  data.writeUInt32BE(text.length, 28);
  text.copy(data, 32);
  return `0x${data.toString("hex")}`;
}

export interface BurnCall {
  signature: string;
  args: string[];
}

/** The only burn this tool makes: always to the forwarder, or the funds would be lost. */
export function burnCall(amount: bigint, fee: bigint, finality: number, recipient: string): BurnCall {
  const forwarder = contractToBytes32(STELLAR.forwarder);
  return {
    signature:
      "depositForBurnWithHook(uint256,uint32,bytes32,address,bytes32,uint256,uint32,bytes)",
    args: [
      String(amount),
      String(STELLAR.domain),
      forwarder,
      SEPOLIA.usdc,
      forwarder,
      String(fee),
      String(finality),
      forwardHookData(recipient),
    ],
  };
}

export interface Message {
  sourceDomain: number;
  destinationDomain: number;
  nonce: string;
  sender: string;
  recipient: string;
  destinationCaller: string;
  burnToken: string;
  mintRecipient: string;
  amount: bigint;
  messageSender: string;
  feeExecuted: bigint;
  /** Stellar ledger after which the mint is refused; 0 for never. */
  expirationLedger: bigint;
  hookData: string;
}

/** Reads a CCTP V2 burn message: a 148-byte header and a body with 228 fixed bytes. */
export function decodeMessage(message: string): Message {
  const bytes = Buffer.from(message.replace(/^0x/, ""), "hex");
  const body = 148;
  if (bytes.length < body + 228) throw new Error("the attested message is too short to be a burn");
  const word = (at: number) => `0x${bytes.subarray(at, at + 32).toString("hex")}`;
  return {
    sourceDomain: bytes.readUInt32BE(4),
    destinationDomain: bytes.readUInt32BE(8),
    nonce: word(12),
    sender: word(44),
    recipient: word(76),
    destinationCaller: word(108),
    burnToken: word(body + 4),
    mintRecipient: word(body + 36),
    amount: BigInt(word(body + 68)),
    messageSender: word(body + 100),
    feeExecuted: BigInt(word(body + 164)),
    expirationLedger: BigInt(word(body + 196)),
    hookData: `0x${bytes.subarray(body + 228).toString("hex")}`,
  };
}

/** Stops the mint unless the attested message is the burn that was asked for. */
export function assertMessage(
  message: string,
  expected: { amount: bigint; owner: string; destination: string },
): Message {
  const found = decodeMessage(message);
  const forwarder = contractToBytes32(STELLAR.forwarder);
  const checks: [string, unknown, unknown][] = [
    ["source domain", found.sourceDomain, SEPOLIA.domain],
    ["destination domain", found.destinationDomain, STELLAR.domain],
    ["sender", found.sender, evmToBytes32(SEPOLIA.tokenMessenger)],
    ["recipient", found.recipient, contractToBytes32(STELLAR.tokenMessengerMinter)],
    ["destination caller", found.destinationCaller, forwarder],
    ["burned token", found.burnToken, evmToBytes32(SEPOLIA.usdc)],
    ["mint recipient", found.mintRecipient, forwarder],
    ["amount", found.amount, expected.amount],
    ["burner", found.messageSender, evmToBytes32(expected.owner)],
    ["Stellar recipient", found.hookData, forwardHookData(expected.destination)],
  ];
  const wrong = checks.filter(([, a, b]) => a !== b).map(([name]) => name);
  if (wrong.length) {
    throw new Error(`the attested message does not match the transfer: ${wrong.join(", ")}`);
  }
  return found;
}

export const USAGE = `Usage: pnpm cctp status [--to <G...|C...|identity>]
       pnpm cctp send --amount <usdc> [--to <G...|C...|identity>] [--fast]
       pnpm cctp resume

Brings Circle's test USDC from Ethereum Sepolia to Stellar testnet with CCTP.
Settings: the EVM and CCTP variables of .env.example. Details: docs/cctp.md.`;

export type Command =
  | { command: "help" }
  | { command: "status"; to?: string }
  | { command: "send"; amount: bigint; to?: string; fast: boolean }
  | { command: "resume" };

export function parseCommand(args: string[]): Command {
  const [command, ...rest] = args;
  if (!command || command === "--help" || command === "-h" || command === "help") {
    return { command: "help" };
  }
  if (command !== "status" && command !== "send" && command !== "resume") {
    throw new Error(`unknown command ${command}\n${USAGE}`);
  }
  let to: string | undefined;
  let amount: bigint | undefined;
  let fast = false;
  for (let index = 0; index < rest.length; index++) {
    const name = rest[index];
    const value = rest[index + 1];
    if (name === "--fast" && command === "send") fast = true;
    else if (name === "--to" && command !== "resume" && value) to = rest[++index];
    else if (name === "--amount" && command === "send" && value) amount = parseUsdc(rest[++index]);
    else throw new Error(`unexpected argument ${name}\n${USAGE}`);
  }
  if (command === "resume") return { command };
  if (command === "status") return { command, to };
  if (amount === undefined) throw new Error(`send needs --amount\n${USAGE}`);
  return { command, amount, to, fast };
}
