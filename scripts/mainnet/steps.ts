/**
 * The small mainnet run: what is deployed, with which limits, and every
 * transaction in order. scripts/mainnet/plan.ts prices this list and
 * scripts/mainnet/rehearse.ts carries it out on testnet, so the two cannot
 * drift apart. Nothing here talks to a network. See docs/mainnet.md.
 */

/** One unit of an amount with 7 decimals. */
export const ONE = 10_000_000n;

/**
 * The price contract's parameters. The same as lib/potosi/params.ts except the
 * oracle age, one hour longer: the bond's official-value feed writes about every
 * 12 hours, and an hour covers the writes that come late (docs/freshness.md).
 */
export const PRICE_PARAMS = {
  ltv_fresh_bps: 9000,
  ltv_aged_bps: 8000,
  fresh_secs: 43_200,
  aged_secs: 259_200,
  pause_secs: 345_600,
  max_deviation_bps: 50,
  accrual_rate_per_day: "800",
  accrual_cap_secs: 604_800,
  oracle_max_age_secs: 46_800,
  oracle_range_bps: 500,
  min_oracles: 2,
  max_nav_jump_bps: 100,
  min_report_gap_secs: 3_600,
};

/** The vault's configuration. The caps are fixed at deployment. */
export const VAULT_CONFIG = {
  account_cap: `${35n * ONE}`,
  total_cap: `${60n * ONE}`,
  sell_fee_bps: 20,
  redeem_fee_bps: 10,
  redeem_from_min_ltv_bps: 8000,
  close_ltv_bps: 9200,
  close_bonus_bps: 200,
  close_delay_secs: 86_400,
};

/** Amounts of the run, with 7 decimals. */
export const AMOUNTS = {
  spendUsdc: 43n * ONE,
  firstDeposit: ONE,
  secondDeposit: 36n * ONE,
  sellBonds: 2n * ONE,
  mint: 30n * ONE,
  pay: 2n * ONE,
  poolPtsi: 30n * ONE,
  poolUsdc: 30n * ONE,
  /** What the swap takes out of the pool, exactly: it later pays a QR off chain. */
  swapUsdc: ONE,
  redeem: ONE,
};

/** An amount in the words of a step. Every amount of the run is whole. */
const units = (amount: bigint) => `${amount / ONE}`;

export type Role = "admin" | "user" | "reporter";

/** What each account keeps locked while it is open, in base reserves of 0.5 XLM. */
export const RESERVES: Record<Role, { units: number; why: string }> = {
  admin: { units: 4, why: "the account and two more signers" },
  user: { units: 4, why: "the account and trustlines for USDC and the bond" },
  reporter: { units: 2, why: "the account" },
};

export interface Step {
  id: string;
  signer: Role;
  does: string;
  /**
   * upload: priced by simulating it on mainnet. contract: estimated from the
   * rehearsal. classic: the network's base fee for each operation.
   */
  kind: "upload" | "contract" | "classic";
  /** Contract whose Wasm an upload carries. */
  crate?: "price" | "ptsi" | "vault";
  /** Operations of a classic transaction. */
  operations?: number;
}

export const STEPS: Step[] = [
  { id: "upload-price", signer: "admin", kind: "upload", crate: "price", does: "upload the price contract's Wasm" },
  { id: "upload-ptsi", signer: "admin", kind: "upload", crate: "ptsi", does: "upload PTSI's Wasm" },
  { id: "upload-vault", signer: "admin", kind: "upload", crate: "vault", does: "upload the vault's Wasm" },
  { id: "deploy-price", signer: "admin", kind: "contract", does: "deploy the price contract with its first official value" },
  { id: "deploy-ptsi", signer: "admin", kind: "contract", does: "deploy PTSI" },
  { id: "deploy-vault", signer: "admin", kind: "contract", does: "deploy the vault with both caps" },
  { id: "set-vault", signer: "admin", kind: "contract", does: "name the vault in PTSI, once and for good" },
  { id: "multisig", signer: "admin", kind: "classic", operations: 2, does: "add two signers and ask for 2 of 3" },
  { id: "trust-usdc", signer: "user", kind: "classic", operations: 1, does: "open the USDC trustline (then send the USDC)" },
  { id: "trust-bond", signer: "user", kind: "classic", operations: 1, does: "open the bond's trustline" },
  { id: "buy-bond", signer: "user", kind: "classic", operations: 1, does: `buy the bond with ${units(AMOUNTS.spendUsdc)} USDC on the exchange` },
  { id: "deposit-first", signer: "user", kind: "contract", does: `deposit ${units(AMOUNTS.firstDeposit)} bond, the smallest first operation` },
  { id: "deposit", signer: "user", kind: "contract", does: `deposit ${units(AMOUNTS.secondDeposit)} bonds` },
  { id: "sell", signer: "user", kind: "contract", does: `sell ${units(AMOUNTS.sellBonds)} bonds to the vault: the reserve that redeeming needs` },
  { id: "mint", signer: "user", kind: "contract", does: `mint ${units(AMOUNTS.mint)} PTSI` },
  { id: "pay", signer: "user", kind: "contract", does: `pay ${units(AMOUNTS.pay)} PTSI to the reporter's account` },
  { id: "seed-pool", signer: "user", kind: "contract", does: `create the PTSI/USDC pool with ${units(AMOUNTS.poolPtsi)} and ${units(AMOUNTS.poolUsdc)}` },
  { id: "swap", signer: "user", kind: "contract", does: `swap PTSI in the pool for exactly ${units(AMOUNTS.swapUsdc)} USDC` },
  { id: "redeem", signer: "user", kind: "contract", does: `redeem ${units(AMOUNTS.redeem)} PTSI for bonds` },
  { id: "pause", signer: "admin", kind: "contract", does: "pause issuance, signed by 2 of 3" },
  { id: "unpause", signer: "admin", kind: "contract", does: "resume issuance, signed by 2 of 3" },
  { id: "exit-only", signer: "admin", kind: "contract", does: "exit-only, signed by 2 of 3" },
  { id: "exit-only-off", signer: "admin", kind: "contract", does: "end exit-only, so others can use the vault, signed by 2 of 3" },
  { id: "empty-pool", signer: "user", kind: "contract", does: "take the liquidity back, with the PTSI the swap paid into the pool" },
  { id: "return-ptsi", signer: "reporter", kind: "contract", does: `send the ${units(AMOUNTS.pay)} PTSI back` },
  { id: "repay", signer: "user", kind: "contract", does: `repay the ${units(AMOUNTS.mint + AMOUNTS.pay)} PTSI owed` },
  { id: "withdraw", signer: "user", kind: "contract", does: `withdraw the ${units(AMOUNTS.firstDeposit + AMOUNTS.secondDeposit)} bonds` },
  { id: "redeem-rest", signer: "user", kind: "contract", does: "redeem the PTSI left" },
  { id: "sell-back", signer: "user", kind: "classic", operations: 1, does: "sell the bonds back for USDC" },
];

/** Flags that would mean signing or sending. None exists, and none may be added. */
const FORBIDDEN = /^--?(send|sign|submit|secret|seed|key|private|identity|broadcast|yes)/i;
const SECRET_KEY = /S[A-Z2-7]{55}/;

/** Refuses anything that asks to sign or send, before any other work. */
export function refuseToSend(args: string[]): void {
  if (args.some((arg) => SECRET_KEY.test(arg))) {
    throw new Error("an argument holds a secret key. This program never takes one. Treat that key as exposed");
  }
  const flag = args.find((arg) => FORBIDDEN.test(arg));
  if (flag) {
    throw new Error(`${flag.split("=")[0]} is refused: this program only reads and simulates. See docs/mainnet.md`);
  }
}
