/**
 * How the screens of app/cash talk to Pollar: a price, an order, and each
 * signature. Every amount, name of a step and reason to stop is Pollar's
 * answer, in the page's language. Loaded on demand with them.
 */
import {
  appUnavailableMessage,
  assertRampStellarSigner,
  isPollarApiError,
  isPollarNetworkError,
  rampLegStatus,
  rampLegTitle,
  rampStepTitle,
  type PollarClient,
  type PollarLanguage,
  type RampDirection,
  type RampOrder,
  type RampOrderLeg,
  type RampOrderLegStep,
  type RampQuote,
  type RampQuoteRejection,
  type RampQuoteRequest,
} from "@pollar/core";
import { agree, agreementEnds } from "@/app/first/agreed";
import type { Copy } from "@/lib/i18n";
import { fill } from "@/lib/i18n";
import { localAmount } from "@/lib/cash";

export type Ramps = Pick<
  PollarClient,
  | "ready" | "getAuthState" | "onAuthStateChange" | "getWallet" | "getSupportContact"
  | "getRampRoutes" | "quoteRamp" | "createRampOrder" | "getRampOrder" | "pollRampOrder" | "checkRampOrder" | "retryRampOrder" | "cancelRampOrder" | "listRampOrders"
  | "registerRampSigningHandler" | "signRampLeg" | "signTx" | "autoApproveSignIn" | "setTrustline" | "runRampWalletStep" | "cosign"
>;

/** What to do now, and only in Pollar's own window: an identity step, a way to recover the wallet, or a transaction that this device could not read whole. */
export type PollarTask = { kind: "verify"; requirement: NonNullable<RampQuoteRejection["requirement"]> } | { kind: "recovery" } | { kind: "approve" };

export interface Priced {
  quote: RampQuote | null;
  /** Why each way that there is cannot be taken. Empty with a price. */
  rejected: RampQuoteRejection[];
}

export const codeOf = (error: unknown): string | null => (isPollarApiError(error) ? error.code : null);

/** The best price there is now. No way at all is an answer too, with its reasons. */
export async function price(client: Ramps, request: RampQuoteRequest): Promise<Priced> {
  try {
    const { quotes, rejected } = await client.quoteRamp(request);
    return { quote: quotes[0] ?? null, rejected: quotes.length > 0 ? [] : rejected };
  } catch (error) {
    if (!isPollarApiError(error) || error.code !== "SDK_RAMPS_NO_ROUTE") throw error;
    return { quote: null, rejected: Array.isArray(error.body.rejected) ? (error.body.rejected as RampQuoteRejection[]) : [] };
  }
}

type Words = Copy["cash"]["flow"];

/** Why a call failed, in one sentence. Never Pollar's own text of an error, which can repeat what was typed. */
export function problemOf(error: unknown, t: Words, language: PollarLanguage): string {
  const unavailable = appUnavailableMessage(error, language);
  if (unavailable !== null) return unavailable;
  if (isPollarNetworkError(error)) return t.errors.noAnswer;
  const code = codeOf(error);
  const known: Record<string, string> = t.errors.known;
  if (code !== null && Object.hasOwn(known, code)) return known[code];
  return code === null ? t.errors.unknown : fill(t.errors.coded, { code });
}

/** The open order that this quote already made, where its answer was lost. null when that is not clear. */
export async function orderOf(client: Ramps, direction: RampDirection, quote: RampQuote): Promise<RampOrder | null> {
  const page = await client.listRampOrders({ open: "true", limit: 5 }).catch(() => null);
  const way = (legs: Array<Pick<RampOrderLeg, "kind" | "from" | "to">>) => JSON.stringify(legs.map(({ kind, from, to }) => [kind, from, to].map((part) => (typeof part === "string" ? part : Object.values(part).sort()))));
  const same = (page?.orders ?? []).filter((one) => one.direction === direction && way(one.legs) === way(quote.legs) && Number(one.legs[0]?.amountInPlanned) === Number(quote.amountIn));
  return same.length === 1 ? same[0] : null;
}

/** The wallet said no, or signed for somebody else. */
export class NotSigned extends Error {}

/**
 * Signs what the order waits for and sends it, after the press that says so.
 * The transaction may spend only from the wallet that is signed in, and the
 * press is the yes that Pollar asks for before it signs (app/first/agreed.ts).
 */
export async function sign(client: Ramps, orderId: string, actionId: string): Promise<RampOrder> {
  const release = client.registerRampSigningHandler("STELLAR", "xdr", async (action) => {
    const wallet = client.getWallet();
    if (wallet === null) throw new NotSigned();
    assertRampStellarSigner(action, wallet.address);
    const outcome = await client.signTx(action.payload.value);
    if (outcome.status !== "signed" || client.getWallet()?.address !== wallet.address) throw new NotSigned();
    return outcome.signedXdr;
  });
  agree(1);
  try {
    return await client.signRampLeg(orderId, actionId);
  } finally {
    agreementEnds();
    release();
  }
}

/**
 * Approves a step with the key of this device, after the press that says so.
 * False where it takes Pollar's window: this device is not one of the wallet's,
 * or it could not read all of what the transaction does, which that window shows.
 */
export async function approve(client: Ramps, requestId: string): Promise<boolean> {
  const quorum = await client.cosign.inspectQuorum();
  if (!quorum.ok) return false;
  const request = await client.cosign.get(requestId);
  if (request.status !== "PENDING") return true;
  const read = await client.cosign.verify(request);
  if (!read.ok || read.partial) return false;
  agree(1);
  try {
    await client.cosign.settle(await client.cosign.approve(request));
    return true;
  } finally {
    agreementEnds();
  }
}

/** One thing that happens in an order: what the visitor does, or what runs without them. */
export interface Stage {
  key: string;
  title: string;
  state: "done" | "now" | "next" | "failed";
  /** The visitor pays, signs or approves here. */
  acts: boolean;
  leg: RampOrderLeg;
}

type Following = Pick<RampOrder, "legs" | "state">;
const unitOf = (side: RampOrderLeg["from"]) => (side.kind === "fiat" ? side.currency : side.code);
const signed = (leg: RampOrderLeg): boolean => leg.signingMode !== null;

/** The order as a list, in the order that things happen. The first one that is not done is the one now. */
export function stagesOf(order: Following, t: Words, language: PollarLanguage): Stage[] {
  const parts: Array<Omit<Stage, "state"> & { done: boolean }> = [];
  for (const leg of order.legs) {
    const over = rampLegStatus(leg) === "done";
    const add = (key: string, title: string, acts: boolean, done: boolean) => parts.push({ key: `${leg.index}:${key}`, title, acts, done: over || done, leg });
    if (leg.steps.length > 0) {
      // What runs by itself between two signatures is one thing for whoever waits.
      let waiting: RampOrderLegStep[] = [];
      const together = () => {
        if (waiting.length > 0) add(waiting[0].kind, rampLegTitle(leg, language), false, waiting.every(({ status }) => status === "done"));
        waiting = [];
      };
      for (const step of leg.steps) {
        if (!step.signs) waiting.push(step);
        else {
          together();
          add(step.kind, rampStepTitle(step, leg, language), true, step.status === "done");
        }
      }
      together();
    } else if (leg.kind === "PROVIDER_ONRAMP" || leg.kind === "PROVIDER_OFFRAMP") {
      const comes = leg.kind === "PROVIDER_ONRAMP";
      const words = { amount: `${localAmount(leg.amountInPlanned, language)} ${unitOf(leg.from)}`, unit: unitOf(leg.to) };
      add("pay", fill(comes ? t.stages.pay : t.stages.send, words), comes || signed(leg), leg.paymentStatus === "received");
      add("deliver", fill(comes ? t.stages.delivered : t.stages.paidOut, words), false, false);
    } else add("", rampLegTitle(leg, language), signed(leg), false);
  }
  const stopped = order.state === "failed" || order.state === "refunded";
  const now = parts.findIndex(({ done }) => !done);
  return parts.map(({ done, ...stage }, index) => ({
    ...stage,
    state: done ? "done" : index > now ? "next" : stopped || rampLegStatus(stage.leg) === "failed" ? "failed" : "now",
  }));
}

/** How many signatures the order takes, and which one is now. A part that has not planned its steps yet counts once. */
export function signaturesOf(stages: readonly Stage[]): { now: number; total: number } {
  const all = stages.filter(({ acts, leg }) => acts && leg.kind !== "PROVIDER_ONRAMP");
  return { now: Math.min(all.filter(({ state }) => state === "done").length + 1, all.length), total: all.length };
}

/** Whether it can still be cancelled: nothing has moved, and no approval is open. */
export const canCancel = ({ legs, pendingAction }: RampOrder): boolean =>
  pendingAction?.kind !== "COSIGN_APPROVAL" && legs.every((leg) => leg.status !== "COMPLETED" && leg.status !== "HELD" && leg.paymentStatus !== "received" && leg.steps.every(({ hash }) => hash === null));
