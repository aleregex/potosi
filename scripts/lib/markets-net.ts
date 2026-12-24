/**
 * How the market scripts talk to Soroswap on testnet. Calls, signatures and
 * submissions go through the `stellar` CLI, as in break-it.
 *
 * The router, factory and USDC addresses are Soroswap's own: see
 * docs/markets.md for where each was taken from.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { amountOf, deployment, PTSI, send, view, type Signer } from "./break-it-net.ts";
import { readMarket, mergeMarket, type SoroswapMarket } from "./markets.ts";
import type { Reserves } from "../../lib/potosi/pool.ts";

/** github.com/soroswap/core, public/testnet.contracts.json */
export const ROUTER = "CCJUD55AG6W5HAI5LRVNKAE5WDP5XGZBUDS5WNTIVDU7O264UZZE7BRD";
/** The same file. */
export const FACTORY = "CDP3HMUH6SMS3S7NPGNDJLULCOXXEPSHY4JKUKMBNQMATHDHWXRRJTBY";
/** github.com/soroswap/core, public/tokens.json: the test USDC of the faucet. */
export const USDC = "CB3TLW74NBIOT3BUWOZ3TUM6RFDF6A4GVIRUQRQZABG5KPOUL4JJOV2F";
/** github.com/soroswap/faucet */
const USDC_FAUCET = "https://api.soroswap.finance/api/faucet";

const FILE = new URL("../../deployments/testnet.json", import.meta.url);

export const recordedMarket = () => readMarket(readFileSync(FILE, "utf8"));

/** Merges into the `markets.soroswap` entry of deployments/testnet.json. */
export function record(entry: Partial<SoroswapMarket> = {}): void {
  const market = { router: ROUTER, factory: FACTORY, usdc: USDC, ptsi: PTSI, transactions: {} };
  writeFileSync(FILE, mergeMarket(readFileSync(FILE, "utf8"), { ...market, ...entry }));
}

/** Stops unless the router and the token on testnet are the ones written here. */
export function assertSoroswap(): void {
  const factory = view(ROUTER, "get_factory");
  if (factory !== FACTORY) throw new Error(`the router names another factory: ${String(factory)}`);
  const token = `${String(view(USDC, "symbol"))} ${String(view(USDC, "decimals"))}`;
  if (token !== "USDC 7") throw new Error(`the test USDC is now "${token}"`);
}

/** Soroswap's test token takes `--id` where SEP-41 tokens of ours take `--account`. */
export const usdcBalance = (account: string) => amountOf(USDC, "balance", "--id", account);

const tokens = (a: string, b: string) => ["--token_a", a, "--token_b", b];

/** The PTSI/USDC pair, or `null` when nobody has created it. */
export function findPair(): string | null {
  if (view(FACTORY, "pair_exists", ...tokens(PTSI, USDC)) !== true) return null;
  return view(FACTORY, "get_pair", ...tokens(PTSI, USDC)) as string;
}

export function reserves(pair: string): Reserves {
  const [first, second] = (view(pair, "get_reserves") as [string, string]).map(BigInt);
  return view(pair, "token_0") === PTSI
    ? { ptsi: first, usdc: second }
    : { ptsi: second, usdc: first };
}

/** A time a little ahead, after which the router refuses the call. */
const deadline = () => `${Math.floor(Date.now() / 1000) + 600}`;

/** What the router says a swap of `amountIn` would pay now. */
export function quote(amountIn: bigint, from: string, to: string): bigint {
  const path = JSON.stringify([from, to]);
  const amounts = view(ROUTER, "router_get_amounts_out", "--amount_in", `${amountIn}`, "--path", path);
  return BigInt((amounts as string[])[1]);
}

/** Swaps exactly `amountIn`, refused if it would pay less than `minimum`. */
export function swap(
  label: string,
  signer: Signer,
  from: string,
  to: string,
  amountIn: bigint,
  minimum: bigint,
): string {
  return send(label, ROUTER, signer, [
    "swap_exact_tokens_for_tokens",
    ...["--amount_in", `${amountIn}`, "--amount_out_min", `${minimum}`],
    ...["--path", JSON.stringify([from, to]), "--to", signer.address, "--deadline", deadline()],
  ]);
}

/** Puts exactly these amounts into the pool, which the router creates if absent. */
export function addLiquidity(label: string, signer: Signer, ptsi: bigint, usdc: bigint): string {
  return send(label, ROUTER, signer, [
    "add_liquidity",
    ...tokens(PTSI, USDC),
    ...["--amount_a_desired", `${ptsi}`, "--amount_b_desired", `${usdc}`],
    ...["--amount_a_min", `${ptsi}`, "--amount_b_min", `${usdc}`],
    ...["--to", signer.address, "--deadline", deadline()],
  ]);
}

/**
 * Asks Soroswap's faucet for test USDC. Returns the transaction hash. The
 * amount is the faucet's choice: read the balance to know it.
 */
export async function mintUsdc(address: string): Promise<string> {
  const url = `${USDC_FAUCET}?address=${address}&contract=${USDC}`;
  const response = await fetch(url, { method: "POST", signal: AbortSignal.timeout(90_000) }).catch(
    (error: Error) => {
      throw new Error(`Soroswap's faucet did not answer: ${error.message}`);
    },
  );
  if (!response.ok) throw new Error(`Soroswap's faucet answered ${response.status}`);
  const body = (await response.json()) as { status?: string; txHash?: string };
  if (body.status !== "SUCCESS" || !body.txHash) {
    throw new Error(`Soroswap's faucet did not mint: status ${String(body.status)}`);
  }
  console.log(`  Soroswap faucet: test USDC to ${address.slice(0, 4)}…\n    tx ${body.txHash}`);
  return body.txHash;
}

/** The price contract's terms, or `null` while it gives none. */
export function mintTerms(): { price: bigint; ltv: bigint } | null {
  try {
    return {
      price: amountOf(deployment.price.contractId, "mint_price"),
      ltv: amountOf(deployment.price.contractId, "max_ltv_bps"),
    };
  } catch (error) {
    if (error instanceof Error && /Error\(Contract, #\d+\)/.test(error.message)) return null;
    throw error;
  }
}
