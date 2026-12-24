/**
 * The command scripts/deploy-price.sh calls.
 *
 *   node scripts/lib/record-price.ts check <file> [--fresh]
 *     exits non-zero if recording would be refused, before anything is deployed
 *   node scripts/lib/record-price.ts merge <file> [--fresh] < entries.json
 *     merges the price entries read from stdin into the file
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { assertCanRecordPrice, mergePriceDeployment, type PriceEntries } from "./deployments.ts";

const [command, file, flag] = process.argv.slice(2);

try {
  if (!["check", "merge"].includes(command) || !file || (flag && flag !== "--fresh")) {
    throw new Error("usage: record-price.ts check|merge <file> [--fresh]");
  }
  const fresh = flag === "--fresh";
  const current = existsSync(file) ? readFileSync(file, "utf8") : undefined;
  if (command === "check") {
    assertCanRecordPrice(current, "testnet", fresh);
  } else {
    const entries = JSON.parse(readFileSync(0, "utf8")) as PriceEntries;
    mkdirSync(dirname(file), { recursive: true });
    // Written beside the file and renamed, so a failure leaves the old one whole.
    writeFileSync(`${file}.tmp`, mergePriceDeployment(current, entries, fresh));
    renameSync(`${file}.tmp`, file);
  }
} catch (error) {
  console.error(`record-price: ${file}: ${(error as Error).message}`);
  process.exit(1);
}
