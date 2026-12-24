/**
 * Creates and seeds the PTSI/USDC pool on Soroswap, on Stellar testnet.
 *
 * Usage: pnpm markets:setup
 *
 * A dedicated market-maker account gets PTSI the way any user does (test bonds,
 * locked in the vault) and test USDC from Soroswap's faucet, then puts 500 of
 * each into the pool. Its key is a `stellar` CLI identity kept only in
 * .potosi/stellar, which git ignores. Your own identities are not used.
 *
 * Running it again changes nothing on testnet. It says so. After a new PTSI is
 * deployed, it creates the pair of the new one and keeps the old entry under
 * `superseded.markets`.
 */
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { balance, cli, must, PTSI, type Signer } from "./lib/break-it-net.ts";
import { borrow } from "./lib/markets-borrow.ts";
import {
  addLiquidity,
  assertSoroswap,
  findPair,
  mintUsdc,
  record,
  recordedMarket,
  reserves,
  usdcBalance,
} from "./lib/markets-net.ts";
import { ONE, pegReport, show } from "./lib/peg.ts";

const SEED = 500n * ONE;
const NAME = "potosi-market-maker";
const CONFIG = join(fileURLToPath(new URL("..", import.meta.url)), ".potosi", "stellar");

/** The market maker's identity, created and funded on first use. */
function marketMaker(): Signer {
  const options = ["--config-dir", CONFIG];
  if (!cli(["keys", "public-key", NAME, ...options]).ok) {
    must(["keys", "generate", NAME, "--network", "testnet", ...options]);
  }
  // Friendbot refuses an account it has already funded, which is fine here.
  const funded = cli(["keys", "fund", NAME, "--network", "testnet", ...options]);
  const address = must(["keys", "public-key", NAME, ...options]).stdout;
  console.log(`market maker ${address}${funded.ok ? "" : " (already funded)"}`);
  return { name: NAME, address, options };
}

async function main(): Promise<void> {
  assertSoroswap();
  const existing = findPair();
  const found = existing ? reserves(existing) : null;

  if (existing && found && found.ptsi > 0n && found.usdc > 0n) {
    const before = recordedMarket();
    if (before?.pair !== existing || before.ptsi !== PTSI) {
      record({ pair: existing });
      console.log("The pool already had liquidity: recorded it, sent nothing.");
    } else {
      console.log("Nothing to change: the pool is already seeded and recorded.");
    }
    console.log(JSON.stringify(pegReport(existing, found), null, 2));
    return;
  }

  const stale = recordedMarket();
  if (stale?.pair && stale.ptsi !== PTSI) {
    console.log(`The recorded pair ${stale.pair} is for another PTSI: it moves to superseded.`);
  }
  const maker = marketMaker();
  record({ marketMaker: maker.address });

  const ptsi = balance(PTSI, maker.address);
  if (ptsi < SEED) {
    record({ transactions: await borrow("market maker", maker, SEED - ptsi) });
  }
  if (usdcBalance(maker.address) < SEED) {
    record({ transactions: { usdcFaucet: await mintUsdc(maker.address) } });
    if (usdcBalance(maker.address) < SEED) throw new Error("the faucet gave too little USDC");
  }

  const label = `market maker: seed the pool with ${show(SEED)} PTSI and ${show(SEED)} USDC`;
  const hash = addLiquidity(label, maker, SEED, SEED);
  // Recorded before the next read, so that a node that fails to answer it loses nothing.
  record({ seeded: { ptsi: show(SEED), usdc: show(SEED) }, transactions: { addLiquidity: hash } });
  const pair = findPair();
  if (!pair) throw new Error("the pair does not exist after adding liquidity");
  record({ pair });
  console.log("Recorded under markets.soroswap in deployments/testnet.json.");
  console.log(JSON.stringify(pegReport(pair, reserves(pair)), null, 2));
}

main().catch((error: unknown) => {
  console.error(`markets:setup: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
