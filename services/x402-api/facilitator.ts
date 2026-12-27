/**
 * The facilitator of the `exact` scheme on Stellar testnet: verifies a payment
 * and settles it, paying the network fee. It only serves the terms this service
 * offers, so nobody can make it sponsor anything else.
 */
import {
  Networks,
  Operation,
  Transaction,
  TransactionBuilder,
  humanizeEvents,
  rpc,
  type Keypair,
} from "@stellar/stellar-sdk";
import { SendBudget } from "./budget.ts";
import {
  NETWORK,
  SCHEME,
  X402_VERSION,
  isRecord,
  parsePaymentPayload,
  sameTerms,
  type PaymentRequirements,
  type SettlementResponse,
  type VerifyResponse,
} from "./protocol.ts";
import { ReplayStore } from "./replay.ts";
import { checkEvents, checkExpiration, inspectTransfer, type Refusal, type Transfer } from "./transfer.ts";

/** The part of the RPC client that is used, so that tests can stand in for it. */
export type Rpc = Pick<
  rpc.Server,
  "getLatestLedger" | "simulateTransaction" | "getAccount" | "sendTransaction" | "getTransaction"
>;

export interface FacilitatorOptions {
  rpc: Rpc;
  signer: Keypair;
  offered: PaymentRequirements;
  /** Current estimate of the seconds between ledgers. */
  ledgerSeconds: () => Promise<number>;
  /** Ceiling of the fee paid for one settlement, in stroops. */
  maxFeeStroops?: number;
  /** Settlements sent in a day (UTC) for one payer, and for all of them. Failed ones count. */
  dailyPerPayer?: number;
  dailyTotal?: number;
  now?: () => number;
  /** Pause between two looks at a transaction in flight. */
  pollMs?: number;
}

/**
 * The most paid for one settlement, the scheme's `maxTransactionFeeStroops`.
 * The scheme's default is 50,000; a PTSI transfer costs more than that (about
 * 89,000 on testnet for a recipient's first payment, mostly rent), so this
 * service overrides it.
 */
export const DEFAULT_MAX_FEE_STROOPS = 200_000;
/** Inclusion buffer on top of the resource fee; the scheme's minimum. */
const INCLUSION_FEE_STROOPS = 100;

interface Verified {
  ok: true;
  transfer: Transfer;
  key: string;
  /** What the client signed. */
  transaction: Transaction;
}

interface Simulated {
  ok: true;
  simulation: rpc.Api.SimulateTransactionSuccessResponse;
}

const no = (reason: string, message?: string, payer?: string): Refusal => ({ ok: false, reason, message, payer });

export class Facilitator {
  private readonly options: FacilitatorOptions;
  private readonly replay = new ReplayStore();
  private readonly budget: SendBudget;
  /** Settlements are sent one at a time: they share the account's sequence number. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(options: FacilitatorOptions) {
    this.options = options;
    this.budget = new SendBudget(options.dailyPerPayer, options.dailyTotal, options.now);
  }

  supported() {
    const extra = { areFeesSponsored: true };
    return {
      kinds: [{ x402Version: X402_VERSION, scheme: SCHEME, network: NETWORK, extra }],
      extensions: [],
      signers: { "stellar:*": [this.options.signer.publicKey()] },
    };
  }

  private async check(paymentPayload: unknown, requirements: unknown): Promise<Verified | Refusal> {
    const parsed = parsePaymentPayload(paymentPayload);
    if ("reason" in parsed) return no(parsed.reason);
    const { accepted, payload } = parsed.payload;
    const { offered } = this.options;
    if (!isRecord(requirements)) return no("invalid_payment_requirements");
    if (accepted.scheme !== SCHEME || requirements.scheme !== SCHEME) return no("unsupported_scheme");
    if (accepted.network !== requirements.network) {
      return no("network_mismatch", `the payment is for ${accepted.network}; only ${NETWORK} is served`);
    }
    if (requirements.network !== NETWORK) return no("invalid_network", `only ${NETWORK} is served`);
    if (!sameTerms(requirements, offered) || !sameTerms(accepted, offered)) {
      return no("invalid_payment_requirements", "the terms are not the ones this service offers");
    }

    const transfer = inspectTransfer(payload.transaction, offered, this.options.signer.publicKey());
    if (!transfer.ok) return transfer;
    const { payer } = transfer;
    const key = `${payer}:${transfer.nonce}`;
    if (this.replay.has(key)) return no("duplicate_settlement", "this payment was already used", payer);

    const { sequence } = await this.options.rpc.getLatestLedger();
    this.replay.prune(sequence);
    const expired = checkExpiration(transfer, sequence, offered.maxTimeoutSeconds, await this.options.ledgerSeconds());
    if (expired) return expired;

    const transaction = new Transaction(payload.transaction, Networks.TESTNET);
    const simulated = await this.simulate(transaction, payer);
    if (!simulated.ok) return simulated;
    return { ok: true, transfer, key, transaction };
  }

  /** What the network says of the payment as the ledger stands now. */
  private async simulate(transaction: Transaction, payer: string): Promise<Simulated | Refusal> {
    const { offered } = this.options;
    // With signed entries the simulation enforces them: signatures, nonce and balance.
    const simulation = await this.options.rpc.simulateTransaction(transaction);
    if (!rpc.Api.isSimulationSuccess(simulation) || rpc.Api.isSimulationRestore(simulation)) {
      const error = "error" in simulation ? simulation.error.split("\n")[0] : "an entry needs restoring";
      return no("invalid_exact_stellar_payload_simulation_failed", error, payer);
    }
    const fee = Number(simulation.minResourceFee) + INCLUSION_FEE_STROOPS;
    const maxFee = this.options.maxFeeStroops ?? DEFAULT_MAX_FEE_STROOPS;
    if (!(fee <= maxFee)) {
      return no("invalid_exact_stellar_payload_fee_exceeds_maximum", `${fee} stroops, over ${maxFee}`, payer);
    }
    const unexpected = checkEvents(humanizeEvents(simulation.events), payer, offered);
    if (unexpected) return unexpected;
    return { ok: true, simulation };
  }

  /** `POST /verify`: changes nothing. */
  async verify(paymentPayload: unknown, requirements: unknown): Promise<VerifyResponse> {
    try {
      const result = await this.check(paymentPayload, requirements);
      return result.ok
        ? { isValid: true, payer: result.transfer.payer }
        : { isValid: false, invalidReason: result.reason, invalidMessage: result.message, payer: result.payer };
    } catch (error) {
      console.error("verify:", error);
      return { isValid: false, invalidReason: "unexpected_verify_error" };
    }
  }

  /** `POST /settle`: verifies again, then submits and waits for the network's answer. */
  async settle(paymentPayload: unknown, requirements: unknown): Promise<SettlementResponse> {
    const failed = (errorReason: string, errorMessage?: string, payer?: string, transaction = "") => ({
      success: false,
      errorReason,
      errorMessage,
      payer,
      transaction,
      network: NETWORK,
    });
    let result: Verified | Refusal;
    try {
      result = await this.check(paymentPayload, requirements);
    } catch (error) {
      console.error("settle:", error);
      return failed("unexpected_settle_error");
    }
    if (!result.ok) return failed(result.reason, result.message, result.payer);

    const { transfer, key } = result;
    const { payer } = transfer;
    // Two requests can both have passed the checks above. Only one gets past this line.
    if (!this.replay.claim(key, transfer.expiration)) {
      return failed("duplicate_settlement", "this payment is already being settled", payer);
    }

    let hash = "";
    try {
      const sent = await this.submit(result);
      if ("reason" in sent) return failed(sent.reason, sent.message, payer);
      if (sent.status !== "PENDING") {
        this.replay.release(key);
        return failed("settle_exact_stellar_transaction_submission_failed", `sendTransaction: ${sent.status}`, payer);
      }
      hash = sent.hash;
      const status = await this.waitFor(hash);
      if (status === "SUCCESS") return { success: true, payer, transaction: hash, network: NETWORK };
      if (status === "FAILED") return failed("settle_exact_stellar_transaction_failed", undefined, payer, hash);
      return failed("settlement_pending", "not confirmed in time; check the hash", payer, hash);
    } catch (error) {
      console.error("settle:", error);
      // It may or may not have been sent: the key stays taken.
      return failed("unexpected_settle_error", undefined, payer, hash);
    }
  }

  /**
   * In its turn: simulates the payment again, rebuilds the transaction around
   * the client's call and authorization, and signs and sends it. A refusal
   * means nothing was sent and no fee paid.
   */
  private submit(verified: Verified) {
    const run = this.queue.then(async () => {
      const { key } = verified;
      // Whatever goes wrong before sending leaves the payment free to be used.
      const prepared = await this.prepare(verified).catch((error: unknown) => {
        this.replay.release(key);
        throw error;
      });
      if ("reason" in prepared) {
        this.replay.release(key);
        return prepared;
      }
      const sent = await this.options.rpc.sendTransaction(prepared);
      // Held in the queue until applied, so that the next one reads a new sequence number.
      if (sent.status === "PENDING") await this.waitFor(sent.hash);
      return sent;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** The signed transaction to send now, or why not to send one. */
  private async prepare({ transfer, transaction }: Verified): Promise<Transaction | Refusal> {
    const { signer, offered } = this.options;
    const { payer } = transfer;
    const source = await this.options.rpc.getAccount(signer.publicKey());
    // Payments that waited ahead may have spent what this one was verified with.
    const simulated = await this.simulate(transaction, payer);
    if (!simulated.ok) return simulated;
    const reached = this.budget.take(payer);
    if (reached === "payer") {
      return no("settle_exact_stellar_payer_daily_limit", "no more settlements for this payer today (UTC)", payer);
    }
    if (reached === "total") {
      return no("settle_exact_stellar_daily_limit", "the facilitator has sent all it will today (UTC)", payer);
    }
    const { func, auth } = transfer.operation;
    const built = new TransactionBuilder(source, {
      // The inclusion fee only; the builder adds the resource fee of `sorobanData`.
      fee: String(INCLUSION_FEE_STROOPS),
      networkPassphrase: Networks.TESTNET,
      sorobanData: simulated.simulation.transactionData.build(),
    })
      .addOperation(Operation.invokeHostFunction({ func, auth }))
      .setTimeout(offered.maxTimeoutSeconds)
      .build();
    built.sign(signer);
    return built;
  }

  private async waitFor(hash: string): Promise<"SUCCESS" | "FAILED" | "NOT_FOUND"> {
    const pollMs = this.options.pollMs ?? 1_000;
    for (let attempt = 0; attempt < this.options.offered.maxTimeoutSeconds; attempt++) {
      const found = await this.options.rpc.getTransaction(hash).catch(() => null);
      if (found && found.status !== "NOT_FOUND") return found.status;
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
    return "NOT_FOUND";
  }
}
