/**
 * The record of 22 February 2026 and its replay. See docs/february.md.
 *
 * Usage: pnpm february [--offline]
 *
 *   (nothing)   read every number of the record again from its source, then replay
 *   --offline   only the replay, no network
 *
 * Exit status: 0 when everything matches, 1 when it does not, 2 on an error.
 * Mainnet is only read: no key, nothing signed, nothing sent.
 */
import "./lib/keeper-resolve.ts";
import "./lib/json-modules.ts";

// After the hooks above, which let lib/potosi load.
const { main } = await import("./lib/february-main.ts");
try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error(`february: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 2;
}

export {};
