/** What the app decides by itself about bolivianos: the key, its one corridor, and how an order is told. Pollar does the rest. */
import type { RampDirection, RampOrder, RampQuote, RampRoute } from "@pollar/core";
import { SCALE } from "@/lib/potosi/units";

/** What every publishable key of a Pollar app on mainnet starts with. */
const MAINNET_KEY = "pub_mainnet_";

/**
 * The key of Pollar on mainnet, the same as the login's there (lib/potosi/entry.ts).
 * null: the screen says that it is not set up. A secret key or one of testnet
 * counts as none.
 */
export function cashKey(value: string | undefined = process.env.NEXT_PUBLIC_POLLAR_MAINNET_PUBLISHABLE_KEY): string | null {
  return value?.startsWith(MAINNET_KEY) ? value : null;
}

/** Circle's USDC on Stellar mainnet. */
export const USDC = { chain: "STELLAR", code: "USDC", issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN" } as const;

/** How bolivianos are paid, and how they are received. */
const RAIL: Record<RampDirection, string> = { ONRAMP: "QR", OFFRAMP: "ACH" };

/** Of the routes that Pollar offers, the ones between bolivianos and USDC on Stellar, with the expected way to pay first. */
export function bolivianRoutes(direction: RampDirection, routes: readonly RampRoute[]): RampRoute[] {
  const expected = ({ fiat }: RampRoute) => Number(fiat.rail === RAIL[direction]);
  return routes
    .filter(({ fiat, asset }) => fiat.country === "BO" && fiat.currency === "BOB" && asset.chain === USDC.chain && asset.code === USDC.code && asset.identifier === USDC.issuer)
    .sort((a, b) => expected(b) - expected(a));
}

export interface ChainHash {
  hash: string;
  /** The network it is of. null where its form does not say. */
  chain: "Stellar" | "Polygon" | null;
  /** null where the hash is of a network that this screen has no explorer for. */
  url: string | null;
}

/** A hash says by its form which network it is of. */
function whereIs(hash: string): Pick<ChainHash, "chain" | "url"> {
  if (/^[0-9a-f]{64}$/i.test(hash)) return { chain: "Stellar", url: `https://stellar.expert/explorer/public/tx/${hash}` };
  if (/^0x[0-9a-f]{64}$/i.test(hash)) return { chain: "Polygon", url: `https://polygonscan.com/tx/${hash}` };
  return { chain: null, url: null };
}

/** The first eight and the last six of a hash, to tell it apart from others. */
export const hashEnds = (hash: string): string => (hash.length <= 18 ? hash : `${hash.slice(0, hash.startsWith("0x") ? 10 : 8)}…${hash.slice(-6)}`);

type Leg = RampOrder["legs"][number];

const sideOf = (side: Leg["from"]) => (side.kind === "fiat" ? side.currency : `${side.code} (${side.chain})`);

/** One leg of an order, with the amounts as Pollar gives them. `settled` is false while they are only what was planned. */
export function legFacts(leg: Leg): { paid: string; received: string; settled: boolean; hashes: ChainHash[] } {
  const hashes = new Set([leg.onchainTxHash, ...leg.steps.map(({ hash }) => hash)].filter((hash) => hash !== null));
  return {
    paid: `${leg.amountInActual ?? leg.amountInPlanned} ${sideOf(leg.from)}`,
    received: `${leg.amountOutActual ?? leg.amountOutPlanned} ${sideOf(leg.to)}`,
    settled: leg.amountInActual !== null && leg.amountOutActual !== null,
    hashes: [...hashes].map((hash) => ({ hash, ...whereIs(hash) })),
  };
}

/** The most decimals of USDC on Polygon, where every order passes: one more could not be moved. */
const MOVED = 10n;
/** Of a balance, what an order can take. Under a millionth of a dollar stays. */
export const movable = (usdc: bigint): bigint => usdc - (usdc % MOVED);

/** An amount as Pollar takes it, an exact decimal: "50", "0.6". */
export function plainAmount(amount: bigint): string {
  const fraction = (amount % SCALE).toString().padStart(7, "0").replace(/0+$/, "");
  return `${amount / SCALE}${fraction === "" ? "" : `.${fraction}`}`;
}

/** Pollar's amount as the page's language writes it, with every digit. What is not a plain decimal is left as it came. */
export function localAmount(amount: string, locale: string): string {
  const [, whole, fraction] = /^(\d+)(?:\.(\d+))?$/.exec(amount) ?? [];
  if (whole === undefined) return amount;
  const grouped = BigInt(whole).toLocaleString(locale);
  return fraction === undefined || /^0*$/.test(fraction) ? grouped : `${grouped}${locale === "en" ? "." : ","}${fraction}`;
}

/** Whether every cost that the quote names is the app's and none the visitor's. With no cost named there is nothing to say. */
export function appPaysFees(quote: Pick<RampQuote, "legs">): boolean {
  const payers = quote.legs.flatMap(({ providerFees, fees }) => [...(providerFees ?? []), ...(fees ?? [])]).map((fee) => (typeof fee === "object" && fee !== null && "payer" in fee ? fee.payer : null));
  return payers.length > 0 && payers.every((payer) => payer === "APPLICATION");
}

const ENDED: readonly RampOrder["state"][] = ["completed", "failed", "refunded"];
/** Whether there is still something to do or to wait for. */
export const isOpen = ({ state }: Pick<RampOrder, "state">): boolean => !ENDED.includes(state);

/** Where an order is followed from the home: in the sheet of its side. */
export const orderPath = ({ id, direction }: Pick<RampOrder, "id" | "direction">): string => `/${direction === "ONRAMP" ? "receive" : "send"}/local/${encodeURIComponent(id)}`;

/** An amount for one line: two decimals, cut and not rounded. Under a cent, all of it. */
const brief = (amount: string): string => (Number(amount) < 0.01 ? amount : amount.replace(/(\.\d\d)\d+$/, "$1"));

/** The whole of an order in two short amounts: what is paid first and what arrives last. */
export function orderEnds({ legs }: RampOrder, locale = "en"): { paid: string; received: string } | null {
  const [first, last] = [legs[0], legs.at(-1)];
  if (first === undefined || last === undefined) return null;
  const unit = (side: Leg["from"]) => (side.kind === "fiat" ? side.currency : side.code);
  return { paid: `${localAmount(brief(first.amountInActual ?? first.amountInPlanned), locale)} ${unit(first.from)}`, received: `${localAmount(brief(last.amountOutActual ?? last.amountOutPlanned), locale)} ${unit(last.to)}` };
}

/** An order as text to keep: its number, its state, its amounts and its transactions. Nothing about who is paid. */
export function orderText(order: RampOrder): string {
  const legs = order.legs.flatMap((leg) => {
    const { paid, received, settled, hashes } = legFacts(leg);
    return [`${leg.index + 1}. ${leg.kind} ${leg.status}: ${paid} -> ${received}${settled ? "" : " (planned)"}`, ...hashes.map(({ hash, url }) => `   ${url ?? hash}`)];
  });
  return [`order ${order.id}`, `${order.direction} ${order.state}`, `created ${order.createdAt}, updated ${order.updatedAt}`, ...legs, ...(order.failure ? [`failure ${order.failure.code}`] : [])].join("\n");
}
