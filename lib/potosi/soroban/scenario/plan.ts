/**
 * What the visitor's contracts are created with: the same arguments, parameters
 * and caps as scripts/deploy-bond.sh, deploy-price.sh and deploy-vault.sh. Only
 * the addresses differ. Pure: no network.
 */
import { nativeToScVal, xdr } from "@stellar/stellar-sdk";
import deployment from "../../../../deployments/testnet.json";
import type { ScenarioContract } from "../../break-it-live";
import type { Address } from "../../client";
import { CLOSE_BONUS_BPS } from "../../close-line";
import { LIVE_PARAMS, type Params } from "../../params";
import { SCALE } from "../../units";
import { encodeAddress, encodeAmount, encodeAsset } from "../codec";

/** First official value: 1.0850000 dollars per bond. */
export const FIRST_NAV = 10_850_000n;
/** The asset the sources are asked about, as `encodeAsset` takes it. */
export const ASSET = ["Other", "TBOND"];
export const FAUCET_CAP = 10_000n * SCALE;

export interface OraclePlan {
  contract: Extract<ScenarioContract, "reflector" | "redstone" | "chainlink">;
  /** The feed it stands in for. */
  name: string;
  decimals: number;
  spreadBps: number;
}

/** The three stand-ins, with the decimals and spreads of the recorded deployment. */
export const ORACLES: readonly OraclePlan[] = deployment.testOracles.map(({ standsFor, decimals, spreadBps }) => ({
  contract: standsFor.toLowerCase() as OraclePlan["contract"],
  name: standsFor,
  decimals,
  spreadBps,
}));

/** An official value in a source's own decimals, moved by its spread, as deploy-price.sh does it. */
export function oraclePrice(nav: bigint, { decimals, spreadBps }: Pick<OraclePlan, "decimals" | "spreadBps">): bigint {
  return (nav * 10n ** BigInt(decimals - 7) * BigInt(10_000 + spreadBps)) / 10_000n;
}

/**
 * The code already on testnet that each contract is created from. The stand-in
 * source of the lending pool runs the same Wasm as the three of the price
 * contract, and it is the entry that records its hash.
 */
export const WASM = {
  oracle: deployment.markets.blend.oracleWasmHash,
  price: deployment.price.wasmSha256,
  bond: deployment.bond.wasmSha256,
  ptsi: deployment.ptsi.wasmSha256,
  vault: deployment.vault.wasmSha256,
} as const;

export function wasmOf(contract: ScenarioContract): string {
  return contract === "reflector" || contract === "redstone" || contract === "chainlink" ? WASM.oracle : WASM[contract];
}

type Field = [value: bigint | number, type: "u32" | "u64" | "i128"];

/** A contract struct: a map with its field names as symbols, sorted by the SDK. */
function struct(fields: Record<string, Field>): xdr.ScVal {
  const entries = Object.entries(fields);
  return nativeToScVal(Object.fromEntries(entries.map(([name, [value]]) => [name, value])), {
    type: Object.fromEntries(entries.map(([name, [, type]]) => [name, ["symbol", type]])),
  });
}

/**
 * The first price contract, on testnet since 2026-12-24. It has no
 * `min_report_gap_secs`, and a contract refuses a struct with a field it does
 * not know. Every later one needs it.
 */
export const FIRST_PRICE_WASM = "e1ce1fbe02115c4bd0bb76a06dd3782ada4718e0cb79b727a5ed873b1a35fcdc";

export function encodePriceParams(params: Params, wasm: string = WASM.price): xdr.ScVal {
  const gap: Record<string, Field> = wasm === FIRST_PRICE_WASM ? {} : { min_report_gap_secs: [params.minReportGapSecs, "u64"] };
  return struct({
    ltv_fresh_bps: [params.ltvFreshBps, "u32"],
    ltv_aged_bps: [params.ltvAgedBps, "u32"],
    fresh_secs: [params.freshSecs, "u64"],
    aged_secs: [params.agedSecs, "u64"],
    pause_secs: [params.pauseSecs, "u64"],
    max_deviation_bps: [params.maxDeviationBps, "u32"],
    accrual_rate_per_day: [params.accrualRatePerDay, "i128"],
    accrual_cap_secs: [params.accrualCapSecs, "u64"],
    oracle_max_age_secs: [params.oracleMaxAgeSecs, "u64"],
    oracle_range_bps: [params.oracleRangeBps, "u32"],
    min_oracles: [params.minOracles, "u32"],
    max_nav_jump_bps: [params.maxNavJumpBps, "u32"],
    ...gap,
  });
}

/** 100,000 PTSI per account and 10,000,000 in total, as deploy-vault.sh sets them. */
export function encodeVaultConfig(params: Params): xdr.ScVal {
  return struct({
    account_cap: [100_000n * SCALE, "i128"],
    total_cap: [10_000_000n * SCALE, "i128"],
    sell_fee_bps: [params.sellFeeBps, "u32"],
    redeem_fee_bps: [params.redeemFeeBps, "u32"],
    redeem_from_min_ltv_bps: [params.redeemFromMinLtvBps, "u32"],
    close_ltv_bps: [params.closeLtvBps, "u32"],
    close_bonus_bps: [CLOSE_BONUS_BPS, "u32"],
    close_delay_secs: [params.closeDelaySecs, "u64"],
  });
}

export const u64 = (value: number) => nativeToScVal(BigInt(value), { type: "u64" });
export const u32 = (value: number) => nativeToScVal(value, { type: "u32" });

/** The address of a contract created by an earlier step. */
export function need(contracts: Partial<Record<ScenarioContract, Address>>, name: ScenarioContract): Address {
  const found = contracts[name];
  if (found === undefined) throw new Error(`the ${name} contract does not exist yet`);
  return found;
}

/**
 * Constructor arguments, in the order the contracts declare them. `owner` is
 * the admin, issuer and reporter; `now` is the time of the latest ledger.
 */
export function constructorArgs(
  contract: ScenarioContract,
  { owner, contracts, now }: { owner: Address; contracts: Partial<Record<ScenarioContract, Address>>; now: number },
): xdr.ScVal[] {
  const oracle = ORACLES.find((plan) => plan.contract === contract);
  if (oracle) return [encodeAddress(owner), u32(oracle.decimals)];
  switch (contract) {
    case "price":
      return [
        encodeAddress(owner),
        encodeAddress(owner),
        encodePriceParams(LIVE_PARAMS),
        xdr.ScVal.scvVec(ORACLES.map((plan) => encodeAddress(need(contracts, plan.contract)))),
        encodeAsset(ASSET),
        encodeAmount(FIRST_NAV),
        u64(now),
      ];
    case "bond":
      return [
        encodeAddress(owner),
        nativeToScVal("Potosi Test Bond", { type: "string" }),
        nativeToScVal("TBOND", { type: "string" }),
        nativeToScVal(false),
        nativeToScVal(true),
        encodeAmount(FAUCET_CAP),
      ];
    case "ptsi":
      return [encodeAddress(owner)];
    case "vault":
      return [
        encodeAddress(owner),
        encodeAddress(need(contracts, "bond")),
        encodeAddress(need(contracts, "ptsi")),
        encodeAddress(need(contracts, "price")),
        encodeVaultConfig(LIVE_PARAMS),
      ];
    default:
      throw new Error(`no plan for ${contract}`);
  }
}
