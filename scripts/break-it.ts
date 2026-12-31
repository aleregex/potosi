/**
 * Runs the attacks of the app's Break It screen against the contracts deployed
 * on Stellar testnet, and exits 0 only if each was rejected for the expected
 * reason.
 *
 * Usage: pnpm break-it [--no-admin] [--record]
 *
 * With --record, a run in which all five attacks were rejected is written to
 * docs/evidence/break-it.json, which the app shows in testnet mode. Any other
 * run leaves that file as it was.
 *
 * Every attack creates and funds its own throwaway accounts. Two attacks need
 * the `potosi-issuer` identity of the CLI (the bond issuer and the admin of the
 * stand-in oracles); without it they are skipped. That account needs two
 * signatures since 2026-12-31 and this script gives one, so they fail: use
 * --no-admin, or see docs/running.md, "What stops working". Both undo what they change,
 * also when they fail. Contract IDs come from deployments/testnet.json.
 *
 * Testnet only. Signing is done by the `stellar` CLI; no secret passes through
 * this script.
 */
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseBreakItRecord, RECORD_PATH, type RecordedAttack } from "../lib/potosi/break-it-record.ts";
import {
  complete,
  exitCode,
  failures,
  parseBreakItArgs,
  summary,
  USAGE,
  type AttackId,
} from "./lib/break-it.ts";
import { health, issuer, PRICE, Run, VAULT, view, type Signer } from "./lib/break-it-net.ts";
import { thievingAgent } from "./lib/break-it-agent.ts";
import { frozenCollateral } from "./lib/break-it-frozen.ts";
import { lyingOracle, oraclesHonest } from "./lib/break-it-oracle.ts";
import { overMint } from "./lib/break-it-over-mint.ts";
import { weekend } from "./lib/break-it-weekend.ts";

interface Attack {
  id: AttackId;
  intent: string;
  needsIssuer: boolean;
  run(run: Run, admin: Signer | null): void | Promise<void>;
}

const ATTACKS: Attack[] = [
  {
    id: "over-mint",
    intent: "Mint the smallest possible amount of PTSI above the limit of a position.",
    needsIssuer: false,
    run: overMint,
  },
  {
    id: "lying-oracle",
    intent: "Make one oracle report 5% above the others, then mint what that would allow.",
    needsIssuer: true,
    run: lyingOracle,
  },
  {
    id: "frozen-collateral",
    intent: "Take value out of a position whose bond the issuer froze.",
    needsIssuer: true,
    run: frozenCollateral,
  },
  {
    id: "thieving-agent",
    intent: "Use the agent's key to take or create what the owner did not allow.",
    needsIssuer: false,
    run: thievingAgent,
  },
  {
    id: "weekend",
    intent: "Mint above the limit that the age of the official value leaves.",
    needsIssuer: false,
    run: weekend,
  },
];

async function attack(entry: Attack, admin: Signer | string): Promise<RecordedAttack> {
  const { id } = entry;
  console.log(`\n=== ${id}: ${entry.intent}`);
  if (entry.needsIssuer && typeof admin === "string") {
    console.log(`  skipped: needs the issuer identity (${admin})`);
    return { id, status: "skipped", detail: "needs the issuer identity", steps: [] };
  }
  const run = new Run();
  try {
    await entry.run(run, typeof admin === "string" ? null : admin);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.log(`  ERROR: ${message}`);
    const lines = message.split("\n");
    run.check(false, lines.find((line) => line.includes("error:"))?.trim() ?? lines[0]);
  }
  const wrong = failures(run.checks);
  const kept = { steps: run.steps, oracles: run.oracles };
  return wrong.length === 0
    ? { id, status: "rejected", detail: "as expected", ...kept }
    : { id, status: "failed", detail: wrong.join("; "), ...kept };
}

/** Writes the record the app shows. The old file stays unless the new one is whole. */
function writeRecord(attacks: RecordedAttack[]): void {
  const record = { recordedAt: new Date().toISOString(), network: "testnet", vault: VAULT, attacks };
  if (!parseBreakItRecord(JSON.parse(JSON.stringify(record)))) {
    throw new Error("the run does not make a well formed record: nothing was written");
  }
  const path = fileURLToPath(new URL(`../${RECORD_PATH}`, import.meta.url));
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.tmp`, `${JSON.stringify(record, null, 2)}\n`);
  renameSync(`${path}.tmp`, path);
  console.log(`\nrecorded in ${RECORD_PATH}`);
}

/** The attacks need a price: without one every mint fails for another reason. */
function requirePrice(): void {
  try {
    view(PRICE, "mint_price");
  } catch (error) {
    throw new Error(
      "the price contract gives no mint price. If the test oracle readings expired, " +
        `run node scripts/report-nav.ts --once\n${(error as Error).message}`,
    );
  }
}

/** The shared state the attacks touch, read back after them. */
function leftClean(): boolean {
  const found = health();
  const exitOnly = view(VAULT, "exit_only");
  console.log(`\nvault health ${JSON.stringify(found)}, exit_only ${exitOnly}`);
  const honest = oraclesHonest();
  return honest && found.shortfall === "0" && found.frozen === false && exitOnly === false;
}

// An interrupt stops before the next attack, never in the middle of one, so
// that an attack can undo what it changed. Ctrl+C also reaches the running
// `stellar` process, which makes the current step fail.
let interrupted = false;
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => {
    interrupted = true;
    console.error("\nbreak-it: interrupted, stopping after the current attack");
  });
}

async function main(): Promise<number> {
  const options = parseBreakItArgs(process.argv.slice(2));
  if (options.help) {
    console.log(USAGE);
    return 0;
  }
  console.log(`Break It on Stellar testnet, vault ${VAULT}`);
  requirePrice();
  const admin = options.noAdmin ? "--no-admin" : issuer();
  const results: RecordedAttack[] = [];
  for (const entry of ATTACKS) {
    // Lets a signal that arrived during the last attack be seen.
    await new Promise((resolve) => setImmediate(resolve));
    results.push(
      interrupted
        ? { id: entry.id, status: "failed", detail: "not run: interrupted", steps: [] }
        : await attack(entry, admin),
    );
  }

  const clean = leftClean();
  console.log(`\n${summary(results)}`);
  const code = exitCode(results, options.noAdmin, clean);
  if (results.some((result) => result.status === "skipped") && !options.noAdmin) {
    console.error(
      "\nbreak-it: attacks were skipped for lack of the potosi-issuer identity. " +
        "Pass --no-admin to run only the others.",
    );
  }
  console.log(code === 0 ? "\nEvery attack run was rejected as expected." : "\nbreak-it: FAILED");
  if (options.record) {
    if (complete(results, code)) writeRecord(results);
    else console.error(`\nbreak-it: the run is not complete, ${RECORD_PATH} was left as it was`);
  }
  return code;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(`break-it: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  },
);
