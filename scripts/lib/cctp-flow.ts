/**
 * The steps of one transfer, resumable from any of them.
 *
 * A transaction on the EVM side is signed first, saved with its hash, and only
 * then sent. After an interruption the same signed bytes are sent again, which
 * can never burn twice: they share one nonce and one hash. A second mint is
 * refused by Stellar, and the transfer is marked done when the message's nonce
 * is already used.
 */
import { assertMessage, decodeMessage, formatUnits } from "./cctp.ts";

export type Step =
  | "created"
  | "approve-signed"
  | "approved"
  | "burn-signed"
  | "burned"
  | "attested"
  | "done"
  | "failed";

export interface Signed {
  hash: string;
  raw: string;
  nonce: number;
}

export interface Transfer {
  version: 1;
  id: string;
  createdAt: string;
  /** In millionths of a USDC. */
  amount: string;
  maxFee: string;
  finality: number;
  /** The EVM account that burns. */
  owner: string;
  /** The Stellar account or contract that receives. */
  destination: string;
  step: Step;
  approve?: Signed;
  burn?: Signed;
  message?: string;
  attestation?: string;
  mintHash?: string;
  note?: string;
}

export interface Attestation {
  status: "pending" | "complete";
  message?: string;
  attestation?: string;
  delayReason?: string;
  /** The mint, when Circle has seen it. */
  mintHash?: string;
}

export interface Ports {
  evm: {
    allowance(owner: string): Promise<bigint>;
    signApprove(transfer: Transfer): Promise<Signed>;
    signBurn(transfer: Transfer): Promise<Signed>;
    broadcast(raw: string): Promise<void>;
    receipt(hash: string): Promise<"success" | "reverted" | null>;
    /** How many transactions of the account are in blocks. */
    minedCount(owner: string): Promise<number>;
  };
  iris: {
    message(burnHash: string): Promise<Attestation | null>;
    reattest(nonce: string): Promise<void>;
  };
  stellar: {
    nonceUsed(nonce: string): Promise<boolean>;
    ledger(): Promise<number>;
    /** Makes sure the recipient can receive and the fee payer can pay. */
    prepare(destination: string): Promise<void>;
    mint(message: string, attestation: string): Promise<string>;
  };
  save(transfer: Transfer): void;
  log(line: string): void;
  sleep(ms: number): Promise<void>;
}

export interface Waits {
  pollMs: number;
  receiptPolls: number;
  attestationPolls: number;
}

export const WAITS: Waits = { pollMs: 5_000, receiptPolls: 60, attestationPolls: 360 };

/** Nothing went wrong: the transfer is waiting, and `resume` goes on from here. */
export class Waiting extends Error {}

export const isFinished = (transfer: Transfer) =>
  transfer.step === "done" || transfer.step === "failed";

/** Whether dropping the transfer cannot lose or repeat anything: nothing was sent that burns. */
export const nothingAtStake = (transfer: Transfer) =>
  transfer.step === "created" || transfer.step === "approved";

/** Moves a transfer as far as it can go. Throws `Waiting` when it has to wait. */
export async function advance(
  transfer: Transfer,
  ports: Ports,
  waits: Waits = WAITS,
): Promise<Transfer> {
  let reattested = false;
  const reach = (step: Step, change: Partial<Transfer> = {}) => {
    Object.assign(transfer, change, { step });
    ports.save(transfer);
  };

  while (!isFinished(transfer)) {
    switch (transfer.step) {
      case "created": {
        if ((await ports.evm.allowance(transfer.owner)) >= BigInt(transfer.amount)) {
          reach("approved");
          break;
        }
        reach("approve-signed", { approve: await ports.evm.signApprove(transfer) });
        break;
      }
      case "approve-signed": {
        const result = await settle(transfer, transfer.approve!, "approval", ports, waits);
        if (result === "success") {
          ports.log(`  approved  ${transfer.approve!.hash}`);
          reach("approved");
        } else if (result === "reverted") {
          reach("failed", { note: "the approval reverted; nothing was burned" });
        } else {
          // Approving again is harmless: it sets the same allowance.
          reach("created", { approve: undefined });
        }
        break;
      }
      case "approved": {
        reach("burn-signed", { burn: await ports.evm.signBurn(transfer) });
        break;
      }
      case "burn-signed": {
        const burn = transfer.burn!;
        const result = await settle(transfer, burn, "burn", ports, waits);
        if (result === "success") {
          ports.log(`  burned    ${burn.hash}`);
          reach("burned");
        } else if (result === "reverted") {
          reach("failed", { note: "the burn reverted; nothing was burned" });
        } else {
          throw new Error(
            `another transaction used nonce ${burn.nonce}, so the burn ${burn.hash} will not be mined. ` +
              "Nothing is signed again by itself: check that account on Sepolia Etherscan. If it sped up " +
              'the burn under a new hash, put that hash in "burn.hash" of the state file and resume.',
          );
        }
        break;
      }
      case "burned": {
        const found = await attestationOf(transfer, ports, waits);
        assertMessage(found.message, {
          amount: BigInt(transfer.amount),
          owner: transfer.owner,
          destination: transfer.destination,
        });
        reach("attested", { message: found.message, attestation: found.attestation });
        break;
      }
      case "attested": {
        const message = decodeMessage(transfer.message!);
        if (await ports.stellar.nonceUsed(message.nonce)) {
          await finishMinted(transfer, ports, reach);
          break;
        }
        const expiry = message.expirationLedger;
        if (expiry > 0n && BigInt(await ports.stellar.ledger()) >= expiry) {
          if (reattested) throw new Waiting("the new attestation is not there yet");
          ports.log("  the attestation expired: asking Circle to sign it again");
          await ports.iris.reattest(message.nonce);
          reattested = true;
          reach("burned", { message: undefined, attestation: undefined });
          await ports.sleep(waits.pollMs);
          break;
        }
        await ports.stellar.prepare(transfer.destination);
        let mintHash: string;
        try {
          mintHash = await ports.stellar.mint(transfer.message!, transfer.attestation!);
        } catch (error) {
          // It can fail to answer after the network has applied it.
          if (await ports.stellar.nonceUsed(message.nonce)) {
            await finishMinted(transfer, ports, reach);
            break;
          }
          const reason = error instanceof Error ? error.message : String(error);
          reach("attested", { note: `the mint failed: ${reason}` });
          throw new Error(`the mint on Stellar failed; the burn is safe, run resume.\n${reason}`);
        }
        reach("done", { mintHash, note: undefined });
        ports.log(`  minted    ${mintHash}`);
        break;
      }
    }
  }
  if (transfer.step === "done") {
    const fee = decodeMessage(transfer.message!).feeExecuted;
    const received = BigInt(transfer.amount) - fee;
    ports.log(`  ${transfer.destination} received ${formatUnits(received, 6)} USDC`);
  }
  return transfer;
}

async function finishMinted(
  transfer: Transfer,
  ports: Ports,
  reach: (step: Step, change: Partial<Transfer>) => void,
): Promise<void> {
  const found = transfer.mintHash
    ? undefined
    : await ports.iris.message(transfer.burn!.hash).catch(() => null);
  const mintHash = transfer.mintHash ?? found?.mintHash;
  reach("done", { mintHash, note: undefined });
  ports.log(`  already minted${mintHash ? ` ${mintHash}` : ""}: nothing sent`);
}

/** Sees a signed transaction into a block. `replaced`: it can never get there. */
async function settle(
  transfer: Transfer,
  signed: Signed,
  what: string,
  ports: Ports,
  waits: Waits,
): Promise<"success" | "reverted" | "replaced"> {
  const known = await ports.evm.receipt(signed.hash);
  if (known) return known;
  if ((await ports.evm.minedCount(transfer.owner)) > signed.nonce) {
    await ports.sleep(waits.pollMs);
    return (await ports.evm.receipt(signed.hash)) ?? "replaced";
  }
  let refused: unknown;
  try {
    await ports.evm.broadcast(signed.raw);
    ports.log(`  sent the ${what} ${signed.hash}`);
  } catch (error) {
    // "Already known" is normal for one sent before: the receipt decides.
    refused = error;
  }
  for (let poll = 0; poll < waits.receiptPolls; poll++) {
    const receipt = await ports.evm.receipt(signed.hash);
    if (receipt) return receipt;
    await ports.sleep(waits.pollMs);
  }
  const why = refused instanceof Error ? `\nThe node answered: ${refused.message}` : "";
  throw new Waiting(`the ${what} ${signed.hash} is not in a block yet${why}`);
}

async function attestationOf(
  transfer: Transfer,
  ports: Ports,
  waits: Waits,
): Promise<{ message: string; attestation: string }> {
  ports.log("  waiting for Circle's attestation (about 20 s with --fast, 15 to 19 min without)");
  let delay: string | undefined;
  for (let poll = 0; poll < waits.attestationPolls; poll++) {
    let found: Attestation | null = null;
    try {
      found = await ports.iris.message(transfer.burn!.hash);
    } catch (error) {
      ports.log(`  the attestation service did not answer: ${(error as Error).message}`);
    }
    if (found?.status === "complete" && found.message && found.attestation) {
      return { message: found.message, attestation: found.attestation };
    }
    if (found?.delayReason && found.delayReason !== delay) {
      delay = found.delayReason;
      ports.log(`  delayed: ${delay}`);
    }
    await ports.sleep(waits.pollMs);
  }
  throw new Waiting("the attestation is not ready yet");
}
