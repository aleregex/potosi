/**
 * The record of a `pnpm break-it --record` run (docs/evidence/break-it.json):
 * its types and the checks a file has to pass before anything of it is shown.
 *
 * No network and no value imports: the script, which `node` runs directly,
 * uses this file too. Amounts and prices are integers with 7 decimals, written
 * as strings.
 */
import type { AttackId } from "./break-it";

/** Where the record is kept, from the repository root. */
export const RECORD_PATH = "docs/evidence/break-it.json";

/** Not the February replay: it moves all three price sources, and `pnpm break-it` runs on the shared ones. */
export type RecordedAttackId = Exclude<AttackId, "february">;

export const ATTACK_IDS: readonly RecordedAttackId[] = ["over-mint", "lying-oracle", "frozen-collateral", "thieving-agent", "weekend"];

export type RecordedStep =
  | { label: string; kind: "tx"; hash: string }
  | { label: string; kind: "failed-tx"; hash: string; errorName: string }
  | { label: string; kind: "simulation"; errorCode: number; errorName: string };

export interface RecordedReading {
  name: string;
  price: string;
  counted: boolean;
}

export interface RecordedOracles {
  before: RecordedReading[];
  during: RecordedReading[];
  mintPriceBefore: string;
  /** null when the contract gave no price during the lie. */
  mintPriceDuring: string | null;
  medianBefore: string;
  medianDuring: string;
  /** The most that could be taken at the honest price, in PTSI. */
  honestLimit: string;
  /** What the lying price would have allowed, in PTSI. */
  lieAllowed: string;
}

export interface RecordedAttack {
  id: RecordedAttackId;
  status: "rejected" | "failed" | "skipped";
  detail: string;
  steps: RecordedStep[];
  /** Present for lying-oracle only. */
  oracles?: RecordedOracles;
}

export interface BreakItRecord {
  recordedAt: string;
  network: "testnet";
  vault: string;
  attacks: RecordedAttack[];
}

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const isUnits = (value: unknown) => typeof value === "string" && /^\d+$/.test(value);
const isHash = (value: unknown) => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);

function isStep(value: unknown): boolean {
  if (!isObject(value) || !isText(value.label)) return false;
  switch (value.kind) {
    case "tx":
      return isHash(value.hash);
    case "failed-tx":
      return isHash(value.hash) && isText(value.errorName);
    case "simulation":
      return Number.isInteger(value.errorCode) && isText(value.errorName) && value.hash === undefined;
    default:
      return false;
  }
}

function isReadings(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((row) => isObject(row) && isText(row.name) && isUnits(row.price) && typeof row.counted === "boolean")
  );
}

const ORACLE_AMOUNTS = ["mintPriceBefore", "medianBefore", "medianDuring", "honestLimit", "lieAllowed"];

function isOracles(value: unknown): boolean {
  return (
    isObject(value) &&
    isReadings(value.before) &&
    isReadings(value.during) &&
    ORACLE_AMOUNTS.every((name) => isUnits(value[name])) &&
    (value.mintPriceDuring === null || isUnits(value.mintPriceDuring))
  );
}

function isAttack(value: unknown): value is RecordedAttack {
  if (!isObject(value) || !ATTACK_IDS.includes(value.id as RecordedAttackId)) return false;
  if (!["rejected", "failed", "skipped"].includes(value.status as string)) return false;
  if (typeof value.detail !== "string" || !Array.isArray(value.steps) || !value.steps.every(isStep)) return false;
  // An attack that was rejected has something to show for it.
  if (value.status === "rejected" && value.steps.length === 0) return false;
  if (value.id !== "lying-oracle") return value.oracles === undefined;
  return value.oracles === undefined ? value.status !== "rejected" : isOracles(value.oracles);
}

/** The record in `value`, or `null` when it is not a complete, well formed one. */
export function parseBreakItRecord(value: unknown): BreakItRecord | null {
  if (!isObject(value) || value.network !== "testnet" || !isText(value.vault)) return null;
  if (!isText(value.recordedAt) || Number.isNaN(Date.parse(value.recordedAt))) return null;
  const attacks = value.attacks;
  if (!Array.isArray(attacks) || attacks.length !== ATTACK_IDS.length || !attacks.every(isAttack)) return null;
  if (new Set(attacks.map((attack) => attack.id)).size !== ATTACK_IDS.length) return null;
  return value as unknown as BreakItRecord;
}

export type LoadedRecord =
  | { record: BreakItRecord; problem: null }
  | { record: null; problem: "missing" | "malformed" | "other-vault" };

/** Reads the text of the file (`null` when there is none) against the deployed vault. */
export function loadBreakItRecord(text: string | null, vault: string): LoadedRecord {
  if (text === null) return { record: null, problem: "missing" };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { record: null, problem: "malformed" };
  }
  const record = parseBreakItRecord(value);
  if (record === null) return { record: null, problem: "malformed" };
  if (record.vault !== vault) return { record: null, problem: "other-vault" };
  return { record, problem: null };
}
