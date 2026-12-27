/**
 * Ties docs/evidence/february-2026.json to the moment its numbers were last
 * compared with their sources. Without a network nobody can tell whether a price
 * is the one that was traded, but anybody can tell that the file is still the
 * one that was compared. No network and no process, so `pnpm judge` uses it.
 */
import { createHash } from "node:crypto";

export const FEBRUARY_FILE = "docs/evidence/february-2026.json";

export interface Compared {
  /** When `pnpm february` found every number at its source. */
  at: string;
  /** SHA-256 of the rest of the file. */
  sha256: string;
}

export interface FebruaryRecord {
  facts: { id: string }[];
  compared?: Compared;
}

export function digestOfRecord(record: FebruaryRecord): string {
  // A field without a value is left out of the text.
  return createHash("sha256").update(JSON.stringify({ ...record, compared: undefined })).digest("hex");
}

export function comparedProblems(record: FebruaryRecord): string[] {
  const { compared } = record;
  if (!compared || Number.isNaN(Date.parse(compared.at))) return [`${FEBRUARY_FILE} does not say when it was compared with its sources. Run pnpm february`];
  if (compared.sha256 === digestOfRecord(record)) return [];
  return [`${FEBRUARY_FILE} changed after ${compared.at.slice(0, 10)}, when it was compared with its sources. Run pnpm february, which needs a network`];
}

export function withCompared<T extends FebruaryRecord>(record: T, at: string): T {
  return { ...record, compared: { at, sha256: digestOfRecord(record) } };
}
