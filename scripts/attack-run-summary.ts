/**
 * Turns the reports of `pnpm break-it --json` and `pnpm keeper --demo --json`
 * into the job summary of the Attack run workflow and one JSON file, and ends
 * the run: 1 when something did not end as it has to, 0 when it all did or
 * testnet did not answer (scripts/lib/attack-run.ts).
 *
 * Usage: node scripts/attack-run-summary.ts --break-it <file> --keeper <file> [--out <file>]
 *
 * The summary goes to the file GITHUB_STEP_SUMMARY names, or to stdout.
 * No network and no key.
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { exitCodeOf, markdown, verdict, type BreakItReport, type KeeperReport } from "./lib/attack-run.ts";

const { values } = parseArgs({
  options: { "break-it": { type: "string" }, keeper: { type: "string" }, out: { type: "string" } },
});

/** null when the script wrote no report, or half of one. */
function report<T>(path: string | undefined): T | null {
  try {
    return path === undefined ? null : (JSON.parse(readFileSync(path, "utf8")) as T);
  } catch {
    return null;
  }
}

const breakIt = report<BreakItReport>(values["break-it"]);
const keeper = report<KeeperReport>(values.keeper);
const time = new Date().toISOString();
const found = verdict(breakIt, keeper);
const summary = markdown(time, breakIt, keeper);

if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
else console.log(summary);
if (values.out) writeFileSync(values.out, `${JSON.stringify({ time, ...found, breakIt, keeper }, null, 2)}\n`);

if (found.outcome === "failed") console.log(`::error::Attack run failed: ${found.failed.join("; ")}`);
else if (found.outcome === "unanswered") console.log("::notice::Testnet did not answer: part of this run shows nothing.");
process.exitCode = exitCodeOf(found);
