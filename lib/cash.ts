/** What the /cash screen decides by itself: its key, its one corridor, and how an order is told. Pollar does the rest. */
import type { RampDirection, RampOrder, RampRoute } from "@pollar/core";

/** What every publishable key of a Pollar app on mainnet starts with. */
const MAINNET_KEY = "pub_mainnet_";

/**
 * The one setting of /cash, apart from the key of the login, which is for testnet.
 * null: the screen says that it is not set up, and nothing leads to it. A secret
 * key or one of testnet counts as none.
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
  /** null where the hash is of a network that this screen has no explorer for. */
  url: string | null;
}

/** A hash says by its form which network it is of. */
function explorerOf(hash: string): string | null {
  if (/^[0-9a-f]{64}$/i.test(hash)) return `https://stellar.expert/explorer/public/tx/${hash}`;
  if (/^0x[0-9a-f]{64}$/i.test(hash)) return `https://polygonscan.com/tx/${hash}`;
  return null;
}

type Leg = RampOrder["legs"][number];

const sideOf = (side: Leg["from"]) => (side.kind === "fiat" ? side.currency : `${side.code} (${side.chain})`);

/** One leg of an order, with the amounts as Pollar gives them. `settled` is false while they are only what was planned. */
export function legFacts(leg: Leg): { paid: string; received: string; settled: boolean; hashes: ChainHash[] } {
  const hashes = new Set([leg.onchainTxHash, ...leg.steps.map(({ hash }) => hash)].filter((hash) => hash !== null));
  return {
    paid: `${leg.amountInActual ?? leg.amountInPlanned} ${sideOf(leg.from)}`,
    received: `${leg.amountOutActual ?? leg.amountOutPlanned} ${sideOf(leg.to)}`,
    settled: leg.amountInActual !== null && leg.amountOutActual !== null,
    hashes: [...hashes].map((hash) => ({ hash, url: explorerOf(hash) })),
  };
}

/** An order as text to keep: its number, its state, its amounts and its transactions. Nothing about who is paid. */
export function orderText(order: RampOrder): string {
  const legs = order.legs.flatMap((leg) => {
    const { paid, received, settled, hashes } = legFacts(leg);
    return [`${leg.index + 1}. ${leg.kind} ${leg.status}: ${paid} -> ${received}${settled ? "" : " (planned)"}`, ...hashes.map(({ hash, url }) => `   ${url ?? hash}`)];
  });
  return [`order ${order.id}`, `${order.direction} ${order.state}`, `created ${order.createdAt}, updated ${order.updatedAt}`, ...legs, ...(order.failure ? [`failure ${order.failure.code}`] : [])].join("\n");
}
