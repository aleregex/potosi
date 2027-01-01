import type { RampDirection, RampField, RampOrder, RampOrderLeg, RampQuote, RampQuoteRejection, RampQuoteRequest } from "@pollar/core";
import { Account, Asset, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { USDC } from "@/lib/cash";

/**
 * Pollar's ramps without Pollar: answers with the shape of the real ones, and
 * an order that goes on only when it is paid, signed or moved by the test. No
 * transaction is signed and nothing leaves the browser.
 */
const BOB = (rail: string) => ({ kind: "fiat", currency: "BOB", rail, country: "BO" });
const STELLAR = { kind: "asset", code: "USDC", identifier: USDC.issuer, chain: "STELLAR" };
const POLYGON = { kind: "asset", code: "USDC", identifier: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359", chain: "POLYGON" };
export const HASH = "ab".repeat(32);
/** The wallet of these tests: made from a phrase, with nothing in it. */
export const ADDRESS = "GAI2WAPUYVYB72ID4D5GDEEHRGOEJRXHCCDK45FBJYUPGDR24NBJI2KN";

/** A transaction that is never sent, from this account: the real client refuses to sign for another. */
const unsigned = (address: string): string =>
  new TransactionBuilder(new Account(address, "1"), { fee: "100", networkPassphrase: Networks.PUBLIC }).addOperation(Operation.payment({ destination: address, asset: Asset.native(), amount: "0.0000001" })).setTimeout(0).build().toXDR();

export const BANKS = [
  "BANCO BISA S.A.", "Banco Nacional de Bolivia S.A.", "Banco Mercantil Santa Cruz S.A.", "Banco de Crédito de Bolivia S.A.", "Banco Unión S.A.", "Banco Económico S.A.",
  "Banco Ganadero S.A.", "Banco Solidario S.A.", "Banco FIE S.A.", "Banco PYME Ecofuturo S.A.", "Cooperativa de Ahorro y Crédito Abierta Jesús Nazareno R.L.",
].map((label, index) => ({ value: String(1001 + index), label }));

export const FIELDS = [
  { key: "bankAccount", label: "Bank Account", type: "text", pattern: "^[0-9]{6,20}$" },
  { key: "bankCode", label: "Bank Code", type: "select", options: BANKS },
  { key: "firstName", label: "First Name", type: "text" },
  { key: "lastName", label: "Last Name", type: "text" },
  { key: "documentType", label: "Document Type", type: "select", options: ["National ID", "Tax ID", "Passport", "Foreign ID"].map((label, index) => ({ value: String(index + 1), label })) },
  { key: "accountHolderDocument", label: "Account Holder Document", type: "text", pattern: "^[0-9A-Za-z-]{4,20}$" },
] as RampField[];

/** Of nobody. */
export const PAYEE = { bankAccount: "1234567890", bankCode: "1002", firstName: "Juana", lastName: "Ejemplo", documentType: "1", accountHolderDocument: "7654321" };

const FEE = { payer: "APPLICATION", settlement: "CREDITS", amount: "0.02", currency: "USD" };
let quotes = 0;

export function quoteFor({ direction, amount }: Pick<RampQuoteRequest, "direction" | "amount">, { lasts = 120_000, payer = "APPLICATION" }: { lasts?: number; payer?: string } = {}): RampQuote {
  const buys = direction === "ONRAMP";
  const out = buys ? ((Number(amount.value) * 4.163197) / 50).toFixed(6) : (Number(amount.value) * 11.95).toFixed(2);
  const ends = new Date(Date.now() + lasts).toISOString();
  const leg = (index: number, kind: string, from: object, to: object, rest: object) => ({ index, kind, from, to, amountIn: amount.value, amountOut: out, providerFees: [{ ...FEE, payer }], fees: [], etaSeconds: 120, expiresAt: ends, wallet: null, requiredFields: [], ...rest });
  return {
    quoteId: `quote-${(quotes += 1)}`, expiresAt: ends, amountIn: amount.value, amountOut: out, etaSeconds: 240,
    legs: buys
      ? [leg(0, "PROVIDER_ONRAMP", BOB("QR"), POLYGON, {}), leg(1, "BRIDGE", POLYGON, STELLAR, {})]
      : [leg(0, "BRIDGE", STELLAR, POLYGON, { wallet: { chain: "STELLAR", address: "G", mode: "CUSTODIAL", signs: true }, amountOut: amount.value }), leg(1, "PROVIDER_OFFRAMP", POLYGON, BOB("ACH"), { amountIn: amount.value, requiredFields: FIELDS })],
  } as unknown as RampQuote;
}

/** A square that reads like a code and pays nobody. */
const PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21" shape-rendering="crispEdges"><rect width="21" height="21" fill="#fff"/>${Array.from({ length: 441 }, (_, at) => ((at * at + at * 7) % 5 < 2 ? `<path d="M${at % 21} ${Math.floor(at / 21)}h1v1h-1z"/>` : "")).join("")}</svg>`;

/** Each place where an order of this kind can be, in order. */
export const PLACES = { ONRAMP: ["pay", "bridge", "done"], OFFRAMP: ["approve", "burn", "bridge", "bank", "done"] } as const;
export type Place = "pay" | "approve" | "burn" | "bridge" | "bank" | "done";

export function orderAt(direction: RampDirection, place: Place, { id = "order-1", paid = direction === "ONRAMP" ? "50" : "1", received = direction === "ONRAMP" ? "4.163197" : "11.95", from = ADDRESS } = {}): RampOrder {
  const at = (PLACES[direction] as readonly Place[]).indexOf(place);
  const done = place === "done";
  const leg = (index: number, kind: string, from: object, to: object, amounts: [string, string], rest: object) => ({
    index, kind, from, to, amountInPlanned: amounts[0], amountOutPlanned: amounts[1], amountInActual: null, amountOutActual: null, onchainTxHash: null, signingMode: null, fundsLocation: null, failure: null,
    steps: [], paymentStatus: null, paymentReceivedAt: null, paymentRequest: null, etaSeconds: 120, startedAt: new Date().toISOString(), status: "PENDING", ...rest,
  });
  const step = (kind: string, signs: boolean, over: boolean, now: boolean) => ({ kind, signs, status: over ? "done" : now ? (signs ? "awaiting_approval" : "confirming") : "pending", hash: over ? HASH : null });
  const legs = direction === "ONRAMP"
    ? [
        leg(0, "PROVIDER_ONRAMP", BOB("QR"), POLYGON, [paid, received], place === "pay" ? { status: "AWAITING_ACTION", paymentStatus: "requested" } : { status: "COMPLETED", paymentStatus: "received", amountInActual: paid, amountOutActual: received, onchainTxHash: `0x${HASH}` }),
        leg(1, "BRIDGE", POLYGON, STELLAR, [received, received], { status: done ? "COMPLETED" : at === 1 ? "ACTIVE" : "PENDING", ...(done ? { amountInActual: received, amountOutActual: received, onchainTxHash: HASH } : {}) }),
      ]
    : [
        leg(0, "BRIDGE", STELLAR, POLYGON, [paid, paid], {
          signingMode: "USER", status: at < 2 ? "AWAITING_ACTION" : at === 2 ? "ACTIVE" : "COMPLETED",
          steps: [step("approve", true, at > 0, at === 0), step("burn", true, at > 1, at === 1), step("attestation", false, at > 2, at === 2), step("mint", false, at > 2, false)],
        }),
        leg(1, "PROVIDER_OFFRAMP", POLYGON, BOB("ACH"), [paid, received], { status: done ? "COMPLETED" : at === 3 ? "ACTIVE" : "PENDING", ...(done ? { amountInActual: paid, amountOutActual: received } : {}) }),
      ];
  const ends = new Date(Date.now() + 15 * 60_000).toISOString();
  const pendingAction =
    place === "pay"
      ? { kind: "FIAT_PAYMENT", actionId: "pay-1", legIndex: 0, expiresAt: ends, instructions: { kind: "qr", payload: "simulated-code-that-pays-nobody", amount: paid, currency: "BOB", scannable: { kind: "opaque", payload: "simulated-code-that-pays-nobody", payloadLabel: null, image: { mediaType: "image/svg+xml", encoding: "utf8", data: PICTURE, inlineSafe: true } } } }
      : place === "approve" || place === "burn"
        ? { kind: "SIGNATURE", actionId: `sign-${place}`, legIndex: 0, chain: "STELLAR", payload: { encoding: "xdr", value: unsigned(from) }, summary: place, expiresAt: ends }
        : null;
  return { id, direction, state: done ? "completed" : place === "pay" ? "awaiting_payment" : at === 0 ? "created" : "processing", createdAt: "2026-12-31T20:00:00Z", updatedAt: "2026-12-31T20:05:00Z", failure: null, nextPollAfter: null, legs: legs as unknown as RampOrderLeg[], pendingAction } as unknown as RampOrder;
}

interface Simulated {
  address?: string;
  /** What signs. It answers as the wallet does. */
  signTx?: (xdr: string) => Promise<unknown>;
  orders?: RampOrder[];
  rejected?: RampQuoteRejection[];
}

/** A client whose orders move when they are paid, signed, or told to. */
export function fakeRamps({ address = ADDRESS, signTx = async (xdr) => ({ status: "signed", signedXdr: `signed-${xdr}` }), orders = [], rejected = [] }: Simulated = {}) {
  const made = new Map(orders.map((order) => [order.id, order]));
  const offered = new Map<string, { direction: RampDirection; quote: RampQuote }>();
  const told = new Set<(order: RampOrder) => void>();
  let sign: ((action: unknown) => Promise<string>) | null = null;
  const read = (id: string): RampOrder => {
    const order = made.get(id);
    if (order === undefined) throw new Error("No such order.");
    return order;
  };
  const set = (order: RampOrder) => {
    made.set(order.id, order);
    told.forEach((tell) => tell(order));
    return order;
  };
  /** To the next place. */
  const move = (id: string): RampOrder => {
    const order = read(id);
    const places = PLACES[order.direction] as readonly Place[];
    const now = places.find((place) => JSON.stringify(shapeOf(orderAt(order.direction, place))) === JSON.stringify(shapeOf(order)))!;
    const next = places[Math.min(places.indexOf(now) + 1, places.length - 1)];
    return set(orderAt(order.direction, next, { id, paid: order.legs[0].amountInPlanned!, received: order.legs[1].amountOutPlanned!, from: address }));
  };
  const client = {
    ready: async () => {},
    getAuthState: () => ({ step: "authenticated" }),
    onAuthStateChange: () => () => {},
    getWallet: () => ({ address, custody: "CUSTODIAL", provisioning: "READY" }),
    getSupportContact: () => ({ email: "support@example.com" }),
    getRampRoutes: async (direction: RampDirection) => ({ routes: [{ fiat: { currency: "BOB", country: "BO", rail: direction === "ONRAMP" ? "QR" : "ACH" }, asset: { chain: USDC.chain, code: USDC.code, identifier: USDC.issuer }, legs: [] }] }),
    quoteRamp: async (request: RampQuoteRequest): Promise<{ quotes: RampQuote[]; rejected: RampQuoteRejection[] }> => {
      if (rejected.length > 0) return { quotes: [], rejected };
      const quote = quoteFor(request);
      offered.set(quote.quoteId, { direction: request.direction, quote });
      return { quotes: [quote], rejected: [] };
    },
    createRampOrder: async ({ quoteId }: { quoteId: string; payee?: Record<string, string> }) => {
      const { direction, quote } = offered.get(quoteId)!;
      return set(orderAt(direction, PLACES[direction][0], { id: `order-${made.size + 1}`, paid: quote.amountIn, received: quote.amountOut, from: address }));
    },
    getRampOrder: async (id: string) => read(id),
    pollRampOrder: (id: string, { signal, onUpdate }: { signal: AbortSignal; onUpdate: (order: RampOrder) => void }) =>
      new Promise<RampOrder>((resolve) => {
        const tell = (order: RampOrder) => {
          if (order.id === id) onUpdate(order);
        };
        told.add(tell);
        signal.addEventListener("abort", () => {
          told.delete(tell);
          resolve(read(id));
        });
        const order = made.get(id);
        if (order !== undefined) queueMicrotask(() => signal.aborted || tell(order));
      }),
    checkRampOrder: async (id: string) => read(id),
    retryRampOrder: async (id: string) => read(id),
    cancelRampOrder: async (id: string) => set({ ...read(id), state: "failed", pendingAction: null }),
    listRampOrders: async () => ({ orders: [...made.values()].reverse() }),
    registerRampSigningHandler: (_chain: string, _encoding: string, handler: (action: unknown) => Promise<string>) => {
      sign = handler;
      return () => {
        sign = null;
      };
    },
    signRampLeg: async (id: string, actionId: string) => {
      const action = read(id).pendingAction;
      if (action === null || !("actionId" in action) || action.actionId !== actionId || sign === null) throw new Error("Nothing to sign.");
      await sign(action);
      return move(id);
    },
    signTx,
    autoApproveSignIn: async () => false,
    setTrustline: async () => ({ status: "success" }),
    runRampWalletStep: async () => ({ recoveryRequired: false }),
    cosign: { recovery: { status: async () => ({ required: false, configured: false }) }, inspectQuorum: async () => ({ ok: false }), get: async () => ({ status: "PENDING" }), verify: async () => ({ ok: false }), approve: async () => ({}), settle: async () => ({}) },
    onConfirmationRequest: () => () => {},
  };
  return { client, move, set };
}

const shapeOf = ({ state, legs, pendingAction }: RampOrder) => [state, pendingAction?.kind, legs.map(({ status, steps }) => [status, steps.map((step) => step.status)])];
