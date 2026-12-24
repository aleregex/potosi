/**
 * How the Blend scripts talk to Blend v2 on testnet, through the `stellar` CLI.
 *
 * The addresses are Blend's own, from blend-capital/blend-utils
 * `testnet.contracts.json`: see docs/markets.md. The one contract that is ours
 * is the pool's price feed, a second use of contracts/test-oracle.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  amountOf,
  cli,
  deployment,
  must,
  PTSI,
  send,
  view,
  type Signer,
} from "./break-it-net.ts";
import {
  checkFaucet,
  fromBTokens,
  fromDTokens,
  mergeBlend,
  ONE,
  readBlend,
  supersededBlend,
  type BlendMarket,
  type Comet,
} from "./blend.ts";
import { show } from "./peg.ts";

export const POOL_FACTORY = "CDV6RX4CGPCOKGTBFS52V3LMWQGZN3LCQTXF5RVPOOCG4XVMHXQ4NTF6";
export const BACKSTOP = "CBDVWXT433PRVTUNM56C3JREF3HIZHRBA64NB2C3B2UNCKIS65ZYCLZA";
/** The BLND:USDC pool; its own token is what the backstop takes. */
export const COMET = "CA5UTUUPHYL5K22UBRUVC37EARZUGYOSGK3IKIXG2JLCC5ZZLI4BDWDM";
export const BLND = "CB22KRA3YZVCNCQI64JQ5WE7UY2VAV7WFLK6A2JN3HEX56T2EDAFO7QF";
/** Blend's test USDC. Not the one of the Soroswap pool. */
export const BLEND_USDC = "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU";
/** The classic issuer behind Blend's test USDC and BLND. */
const ISSUER = "GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56";
/** github.com/blend-capital/blend-ui, .env.testnet */
const FAUCET = "https://ewqw4hx7oa.execute-api.us-east-1.amazonaws.com/getAssets";

const NETWORK = ["--network", "testnet"];
export const NAME = "potosi-market-maker";
export const CONFIG = join(fileURLToPath(new URL("../..", import.meta.url)), ".potosi", "stellar");
const FILE = new URL("../../deployments/testnet.json", import.meta.url);

export const deploymentFile = () => readFileSync(FILE, "utf8");

export const recordedBlend = () => readBlend(deploymentFile());

/** Merges into the `markets.blend` entry of deployments/testnet.json. */
export function record(entry: Partial<BlendMarket> = {}): void {
  const market = {
    poolFactory: POOL_FACTORY,
    backstop: BACKSTOP,
    backstopToken: COMET,
    blnd: BLND,
    usdc: BLEND_USDC,
    ptsi: PTSI,
    transactions: {},
  };
  writeFileSync(FILE, mergeBlend(deploymentFile(), { ...market, ...entry }));
}

/** The market maker of the Soroswap section, or why it cannot sign here. */
export function marketMaker(): Signer | string {
  const options = ["--config-dir", CONFIG];
  const found = cli(["keys", "public-key", NAME, ...options]);
  if (!found.ok) {
    return `the identity "${NAME}" is missing from ${CONFIG} (copy .potosi/ from the checkout that ran the setup)`;
  }
  const recorded = (
    JSON.parse(readFileSync(FILE, "utf8")) as {
      markets?: { soroswap?: { marketMaker?: string } };
    }
  ).markets?.soroswap?.marketMaker;
  if (recorded && recorded !== found.stdout) {
    return `the identity "${NAME}" in ${CONFIG} is ${found.stdout}, not the recorded ${recorded}`;
  }
  return { name: NAME, address: found.stdout, options };
}

/** Stops unless Blend's contracts on testnet are wired as written here. */
export function assertBlend(): void {
  const token = view(BACKSTOP, "backstop_token");
  if (token !== COMET) throw new Error(`the backstop takes another token: ${String(token)}`);
  const tokens = JSON.stringify(view(COMET, "get_tokens"));
  if (tokens !== JSON.stringify([BLND, BLEND_USDC])) {
    throw new Error(`the BLND:USDC pool holds other tokens: ${tokens}`);
  }
}

// -------------------------------------------------------------------- reading

export const held = (token: string, account: string) => amountOf(token, "balance", "--id", account);

export const lpBalance = (account: string) => amountOf(COMET, "balance", "--id", account);

export function comet(): Comet {
  return {
    blnd: amountOf(COMET, "get_balance", "--token", BLND),
    usdc: amountOf(COMET, "get_balance", "--token", BLEND_USDC),
    supply: amountOf(COMET, "get_total_supply"),
    swapFee: amountOf(COMET, "get_swap_fee"),
  };
}

export function backstopData(pool: string) {
  const raw = view(BACKSTOP, "pool_data", "--pool", pool) as Record<string, string>;
  return { tokens: BigInt(raw.tokens), blnd: BigInt(raw.blnd), usdc: BigInt(raw.usdc) };
}

export const isPool = (pool: string) => view(POOL_FACTORY, "is_pool", "--pool_address", pool);

export function poolConfig(pool: string) {
  return view(pool, "get_config") as { status: number; oracle: string };
}

export const reserveList = (pool: string) => view(pool, "get_reserve_list") as string[];

export const poolAdmin = (pool: string) => view(pool, "get_admin") as string;

export interface ReserveState {
  /** As the pool stores it, with the index it gave the reserve. */
  config: Record<string, number | string | boolean>;
  data: { b_rate: string; d_rate: string; b_supply: string; d_supply: string };
}

export const reserveState = (pool: string, asset: string) =>
  view(pool, "get_reserve", "--asset", asset) as ReserveState;

export interface Position {
  collateral: bigint;
  supplied: bigint;
  debt: bigint;
}

/** What `user` has in the pool, in underlying tokens of the two reserves. */
export function positionIn(pool: string, user: string) {
  const list = reserveList(pool);
  const raw = view(pool, "get_positions", "--address", user) as Record<
    "collateral" | "liabilities" | "supply",
    Record<string, string>
  >;
  const of = (asset: string): Position => {
    // The pool keys positions by the reserve's index.
    const index = list.indexOf(asset);
    const { data } = reserveState(pool, asset);
    return {
      collateral: fromBTokens(BigInt(raw.collateral[index] ?? 0), BigInt(data.b_rate)),
      supplied: fromBTokens(BigInt(raw.supply[index] ?? 0), BigInt(data.b_rate)),
      debt: fromDTokens(BigInt(raw.liabilities[index] ?? 0), BigInt(data.d_rate)),
    };
  };
  return { ptsi: of(PTSI), usdc: of(BLEND_USDC) };
}

/** Lets `signer` hold one of the faucet's classic assets, if it cannot yet. */
export function ensureTrustline(signer: Signer, code: "USDC" | "BLND"): void {
  const token = code === "USDC" ? BLEND_USDC : BLND;
  const args = ["contract", "invoke", "--id", token, "--source-account", signer.address];
  const read = cli([...args, ...NETWORK, "--send=no", "--", "balance", "--id", signer.address]);
  if (read.ok) return;
  must([
    ...["tx", "new", "change-trust", "--line", `${code}:${ISSUER}`],
    ...["--source-account", signer.name, ...signer.options, ...NETWORK],
  ]);
}

// --------------------------------------------------------------------- oracle

/** The price is 1 with the decimals the oracle was deployed with. */
export const ORACLE_DECIMALS = 7;
/** The pool refuses a price older than a day; refresh well before. */
export const REFRESH_AFTER_SECS = 12 * 60 * 60;

export function oracleAge(oracle: string): number | null {
  const found = view(
    oracle,
    "lastprice",
    "--asset",
    JSON.stringify({ Stellar: PTSI }),
  ) as { price: string; timestamp: number } | null;
  if (!found) return null;
  if (BigInt(found.price) !== ONE) throw new Error(`the oracle's price is ${found.price}, not 1`);
  return Math.floor(Date.now() / 1000) - Number(found.timestamp);
}

export function setPrice(oracle: string, admin: Signer): string {
  // A little behind, so that it is never ahead of the ledger.
  const time = Math.floor(Date.now() / 1000) - 30;
  return send("market maker: set the pool's test price to 1", oracle, admin, [
    ...["set_price", "--price", `${ONE}`, "--timestamp", `${time}`],
  ]);
}

export const saltOf = (what: string) =>
  createHash("sha256").update(`potosi-blend-${what}:${PTSI}`).digest("hex");

/** The wasm the recorded stand-in oracles run: contracts/test-oracle. */
export function testOracleWasm(): string {
  const found = deployment.testOracles[0].contractId;
  return must(["contract", "info", "hash", "--id", found, ...NETWORK]).stdout;
}

/** Whether this is an instance of our test oracle that still answers. */
export function oracleAnswers(oracle: string): boolean {
  const hash = cli(["contract", "info", "hash", "--id", oracle, ...NETWORK]);
  if (!hash.ok || hash.stdout !== testOracleWasm()) return false;
  return cli([
    ...["contract", "invoke", "--id", oracle, "--source-account", deployment.accounts.admin],
    ...[...NETWORK, "--send=no", "--", "decimals"],
  ]).stdout === `${ORACLE_DECIMALS}`;
}

/** The price feed of the current pool, or of one it replaced: any asset gets 1. */
export function knownOracle(): string | undefined {
  const file = deploymentFile();
  const listed = [recordedBlend(), ...supersededBlend(file).reverse()];
  return listed.map((entry) => entry?.oracle).find((id) => id && oracleAnswers(id));
}

/** Deploys the pool's own instance of the test oracle, if it is not there. */
export function ensureOracle(admin: Signer) {
  const salt = saltOf("oracle");
  const source = ["--source-account", admin.name, ...admin.options];
  const id = must(["contract", "id", "wasm", "--salt", salt, ...source, ...NETWORK]).stdout;
  if (cli(["contract", "info", "hash", "--id", id, ...NETWORK]).ok) return { id, hash: null };
  const args = ["contract", "deploy", "--wasm-hash", testOracleWasm(), "--salt", salt];
  const result = must([
    ...args,
    ...source,
    ...NETWORK,
    ...["--", "--admin", admin.address, "--decimals", `${ORACLE_DECIMALS}`],
  ]);
  const hash = result.stderr.match(/Signing transaction: ([0-9a-f]{64})/)?.[1] ?? null;
  console.log(`  market maker: deploy the pool's test oracle ${id}${hash ? `\n    tx ${hash}` : ""}`);
  return { id, hash };
}

// --------------------------------------------------------------------- faucet

/**
 * Asks Blend's testnet faucet for its test assets: USDC and BLND, with the
 * trustlines. The faucet builds and signs a transaction; ours is added only
 * after checking all it does.
 *
 * It asks once. Anything but a payment that lands on the ledger is an error,
 * and there is no second try: a refusal or a limit stops the setup.
 */
export async function blendFaucet(signer: Signer) {
  const response = await fetch(`${FAUCET}?userId=${signer.address}`, {
    signal: AbortSignal.timeout(90_000),
  }).catch((error: Error) => {
    throw new Error(`Blend's faucet did not answer: ${error.message}`);
  });
  if (!response.ok) throw new Error(`Blend's faucet answered ${response.status}`);
  const xdr = (await response.text()).trim();
  const paid = checkFaucet(JSON.parse(must(["tx", "decode", xdr]).stdout), {
    issuer: ISSUER,
    account: signer.address,
    codes: ["USDC", "BLND", "wETH", "wBTC"],
  });
  const key = ["--sign-with-key", signer.name, ...NETWORK, ...signer.options];
  const signed = must(["tx", "sign", ...key, xdr]).stdout;
  const hash = must(["tx", "hash", ...NETWORK, signed]).stdout;
  const sent = cli(["tx", "send", ...NETWORK, signed]);
  if (!sent.ok || !/"status":\s*"SUCCESS"/.test(sent.stdout)) {
    throw new Error(`Blend's faucet transaction was not applied:\n${sent.stderr || sent.stdout}`);
  }
  const amounts = { usdc: paid.USDC ?? 0n, blnd: paid.BLND ?? 0n };
  console.log(
    `  Blend faucet: ${show(amounts.usdc)} USDC and ${show(amounts.blnd)} BLND to ` +
      `${signer.address.slice(0, 4)}…\n    tx ${hash}`,
  );
  return { hash, ...amounts };
}
