/**
 * The rules of scripts/deploy-desk.ts: whether the desk can be deployed, and
 * what deployments/testnet.json records afterwards. No network.
 */
import { recordedDesk, type DeskRecord } from "../../lib/potosi/soroban/deployment.ts";

/** The identity of the `stellar` CLI that owns the desk, by name: no secret passes through the script. */
export const OWNER = "potosi-issuer";
/** The one a rehearsal uses, so that the two can never be mistaken. */
export const REHEARSAL_OWNER = "rehearsal-owner";

/** The stand-in for USDC: the bond's own code under another name. Its faucet gives this much to one account in all. */
export const USDC = { name: "Potosi Test USDC", symbol: "TUSDC", faucetCap: 10_000 } as const;

/** Bonds the desk opens with. */
export const DEFAULT_BONDS = 100_000;

/** What was found before anything is sent. */
export interface Facts {
  network: string;
  /** The bond's issuer, who creates the desk's bonds, and the address of the CLI's identity. null when it has none. */
  issuer: string;
  identity: string | null;
  /** Whether a desk for this bond and this price contract is already recorded, and `--fresh` was given. */
  hasDesk: boolean;
  fresh: boolean;
  /** `max_ltv_bps` of the price contract. Zero while its official value is too old to sell at. */
  maxLtvBps: number;
  bonds: number;
}

/** Every reason not to go on, in words. Empty when there is none. */
export function problems(facts: Facts): string[] {
  const found: string[] = [];
  if (facts.network !== "testnet") found.push(`the deployment file is for ${facts.network}, not for testnet`);
  if (facts.identity === null || facts.identity !== facts.issuer) found.push("the CLI's identity is not the issuer of the bond");
  if (facts.hasDesk && !facts.fresh) found.push("a desk for this bond is already recorded: --fresh replaces it. The old one keeps its bonds until its admin withdraws them");
  if (facts.maxLtvBps === 0) found.push("the official value is too old, and the desk would sell nothing: run node scripts/report-nav.ts --once first");
  if (!Number.isSafeInteger(facts.bonds) || facts.bonds < 1 || facts.bonds > 1_000_000) found.push("--bonds needs a whole number from 1 to 1000000");
  return found;
}

export interface RecordedDesk extends DeskRecord {
  wasmSha256: string;
  usdc: DeskRecord["usdc"] & typeof USDC & { wasmSha256: string };
}

type Deployment = Parameters<typeof recordedDesk>[0] & Record<string, unknown>;

export const hasDesk = (text: string): boolean => recordedDesk(JSON.parse(text) as Deployment) !== null;

/** deployments/testnet.json with the desk in it, after the vault. The app offers to sell bonds as soon as it is built with that. */
export function recordDesk(text: string, desk: RecordedDesk): string {
  const found = JSON.parse(text) as Deployment;
  delete found.desk;
  if (recordedDesk({ bond: found.bond, price: found.price, desk }) === null) throw new Error("the desk sells another bond or reads another price contract");
  const entries = Object.entries(found);
  const after = entries.findIndex(([name]) => name === "vault") + 1;
  entries.splice(after, 0, ["desk", desk]);
  return `${JSON.stringify(Object.fromEntries(entries), null, 2)}\n`;
}
