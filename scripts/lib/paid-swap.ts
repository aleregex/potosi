/** The payee's step: a swap of PTSI for the pool's test USDC, signed by a `stellar` CLI identity. */
import { parseAmount, formatAmount } from "../../lib/potosi/units.ts";
import { balance, cli, PTSI, type Signer } from "./break-it-net.ts";
import { assertSoroswap, quote, recordedMarket, swap, USDC, usdcBalance } from "./markets-net.ts";

/** The smallest amount accepted below the router's quote: 0.5%. */
const SLIPPAGE_BPS = 50n;

/**
 * The name of an identity and nothing else: the CLI would also take a secret key
 * or a seed phrase in its place, and this script must not see one.
 */
export function identityName(given: string): string {
  if (!/^[A-Za-z0-9_-]{1,50}$/.test(given)) throw new Error("--identity takes the name of a stellar CLI identity, never a key or a seed phrase");
  return given;
}

/** `name` as a signer, with its public address. `options` say where the CLI keeps it. */
export function signerNamed(name: string, options: string[] = []): Signer {
  const found = cli(["keys", "public-key", identityName(name), ...options]);
  if (!found.ok) throw new Error(`the stellar CLI has no identity ${name}: make one with stellar keys generate ${name} --network testnet --fund`);
  return { name, address: found.stdout, options };
}

/** Swaps `amount` PTSI of `signer` for test USDC and says what arrived. Returns the transaction hash. */
export function swapPtsi(signer: Signer, amount: string): string {
  const units = parseAmount(amount);
  if (units === null || units <= 0n) throw new Error("--amount takes a number of PTSI above zero, with a dot and at most 7 decimals");
  assertSoroswap();
  if (recordedMarket()?.ptsi !== PTSI) throw new Error("no pool for this PTSI: run pnpm markets:setup");
  const held = balance(PTSI, signer.address);
  const show = (value: bigint) => formatAmount(value, { maxDecimals: 7 });
  if (held < units) throw new Error(`${signer.address} holds ${show(held)} PTSI, less than ${show(units)}`);
  const expected = quote(units, PTSI, USDC);
  const minimum = (expected * (10_000n - SLIPPAGE_BPS)) / 10_000n;
  const before = usdcBalance(signer.address);
  const hash = swap(`swap ${show(units)} PTSI for test USDC`, signer, PTSI, USDC, units, minimum);
  console.log(`    received ${show(usdcBalance(signer.address) - before)} test USDC (quoted ${show(expected)})`);
  return hash;
}
