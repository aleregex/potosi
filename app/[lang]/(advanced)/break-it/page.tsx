import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Metadata } from "next";
import { resolveMode } from "@/lib/potosi/config";
import { loadBreakItRecord } from "@/lib/potosi/break-it-record";
import { TESTNET_DEPLOYMENT } from "@/lib/potosi/soroban/deployment";
import { BreakItScreen } from "@/app/break-it/break-it-screen";

export const metadata: Metadata = { title: "Break It" };

/** The text of the recorded run, or `null` when there is none. */
function recordText(): string | null {
  try {
    // The path of RECORD_PATH, written out so that the build can see which file is read.
    return readFileSync(join(process.cwd(), "docs", "evidence", "break-it.json"), "utf8");
  } catch {
    return null;
  }
}

// Read once, when the page is built. Every mode shows it in brief, and only testnet mode in full.
const loaded = loadBreakItRecord(recordText(), TESTNET_DEPLOYMENT.vault);
const recorded = resolveMode() === "testnet" ? loaded : undefined;

export default function Page() {
  return <BreakItScreen recorded={recorded} summary={loaded.record} />;
}
