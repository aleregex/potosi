// @vitest-environment node
import { readFileSync } from "node:fs";
import { Keypair, scValToNative } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import deployment from "../../../../deployments/testnet.json";
import { DEFAULT_PARAMS, LIVE_PARAMS } from "../../params";
import { TESTNET_DEPLOYMENT } from "../deployment";
import { FAUCET_CAP, FIRST_NAV, FIRST_PRICE_WASM, ORACLES, constructorArgs, encodePriceParams, encodeVaultConfig, oraclePrice, wasmOf } from "./plan";

const script = (name: string) => readFileSync(new URL(`../../../../scripts/${name}`, import.meta.url), "utf8");
/** The JSON a deploy script passes in a variable, with every number as text. */
const passed = (text: string, name: string) => {
  const json = text.match(new RegExp(`^${name}='(.*)'$`, "m"))![1];
  return Object.fromEntries(Object.entries(JSON.parse(json) as Record<string, unknown>).map(([key, value]) => [key, String(value)]));
};
const native = (value: ReturnType<typeof encodePriceParams>) =>
  Object.fromEntries(Object.entries(scValToNative(value) as Record<string, unknown>).map(([key, item]) => [key, String(item)]));

const owner = Keypair.random().publicKey();
const { bond, ptsi, price, oracles } = TESTNET_DEPLOYMENT;
const contracts = {
  reflector: oracles[0].contractId,
  redstone: oracles[1].contractId,
  chainlink: oracles[2].contractId,
  bond,
  ptsi,
  price,
};
const args = (contract: Parameters<typeof constructorArgs>[0]) =>
  constructorArgs(contract, { owner, contracts, now: 1_798_000_000 }).map((value) => scValToNative(value) as unknown);

describe("the visitor's contracts are created like the shared ones", () => {
  it("passes the parameters of deploy-price.sh", () => {
    const text = script("deploy-price.sh");
    const { min_report_gap_secs: gap, ...older } = passed(text, "PARAMS");
    expect(native(encodePriceParams(DEFAULT_PARAMS, "a later build"))).toEqual({ ...older, min_report_gap_secs: gap });
    // The contracts on testnet were created with the same: a reading counts for 12 hours.
    expect(native(encodePriceParams(LIVE_PARAMS, "a later build"))).toEqual({ ...older, min_report_gap_secs: gap, oracle_max_age_secs: "43200" });
    // The first contract refuses the field it does not know.
    expect(native(encodePriceParams(DEFAULT_PARAMS, FIRST_PRICE_WASM))).toEqual(older);
    expect(`${FIRST_NAV}`).toBe(text.match(/^NAV=(\d+)$/m)![1]);
    expect(ORACLES.map(({ name }) => name).join(" ")).toBe(text.match(/^ORACLE_NAMES=\((.*)\)$/m)![1]);
    expect(ORACLES.map(({ decimals }) => decimals).join(" ")).toBe(text.match(/^ORACLE_DECIMALS=\((.*)\)$/m)![1]);
    expect(ORACLES.map(({ spreadBps }) => spreadBps).join(" ")).toBe(text.match(/^ORACLE_SPREADS=\((.*)\)$/m)![1]);
  });

  it("passes the caps and fees of deploy-vault.sh and the faucet cap of deploy-bond.sh", () => {
    expect(native(encodeVaultConfig(DEFAULT_PARAMS))).toEqual(passed(script("deploy-vault.sh"), "CONFIG"));
    expect(`${FAUCET_CAP}`).toBe(script("deploy-bond.sh").match(/^FAUCET_CAP=(\d+)$/m)![1]);
  });

  it("gives each constructor its arguments in order, with the visitor in every role", () => {
    expect(args("redstone")).toEqual([owner, 8]);
    const [admin, reporter, , sources, asset, nav, timestamp] = args("price");
    expect([admin, reporter]).toEqual([owner, owner]);
    expect(sources).toEqual(oracles.map(({ contractId }) => contractId));
    expect([asset, nav, timestamp]).toEqual([["Other", "TBOND"], FIRST_NAV, 1_798_000_000n]);
    expect(args("bond")).toEqual([owner, "Potosi Test Bond", "TBOND", false, true, FAUCET_CAP]);
    expect(args("ptsi")).toEqual([owner]);
    expect(args("vault").slice(0, 4)).toEqual([owner, bond, ptsi, price]);
  });

  it("does not make a contract before the ones it needs", () => {
    expect(() => constructorArgs("vault", { owner, contracts: {}, now: 1 })).toThrow("the bond contract does not exist yet");
  });

  it("creates them from the recorded code", () => {
    expect(wasmOf("vault")).toBe(deployment.vault.wasmSha256);
    expect(new Set(["reflector", "redstone", "chainlink"].map((name) => wasmOf(name as "reflector"))).size).toBe(1);
    for (const contract of ["reflector", "price", "bond", "ptsi", "vault"] as const) expect(wasmOf(contract)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("prices each source in its own decimals", () => {
    expect(ORACLES.map((oracle) => oraclePrice(FIRST_NAV, oracle))).toEqual([10_847_830n, 108_500_000n, 108_532_550_000_000n]);
  });
});
