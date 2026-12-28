/**
 * Runs the one-tap test against a deployed site and writes what happened in
 * docs/evidence/live-site-run.json: each run's result and times, and how old the
 * three stand-in price sources were on testnet before and after. The test
 * creates throwaway testnet accounts through the site. This script only reads
 * testnet itself.
 *
 * Usage: pnpm record:site-run -- --site <https url> --local-processes-stopped-at <ISO time> [--times <n>]
 *
 * Stop whatever you run locally for the site first (a dev server, the price job
 * by hand, a sponsor) and say when you did: the record keeps your word for it.
 *
 * Exit status: 0 when every run passed, 1 when one did not or the sources could
 * not be read afterwards, 2 when nothing was run.
 */
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { xdr } from "@stellar/stellar-sdk";
import deployment from "../deployments/testnet.json" with { type: "json" };
import claims from "../docs/claims.json" with { type: "json" };
import { rpcCall, simulate } from "./lib/judge-net.ts";
import { reasonOf } from "./lib/reason.ts";
import { optionsOf, requireTestnetSite, runOf, siteRun, sourceAge, type Run, type SourceAge, type Sources } from "./lib/site-run.ts";

const RECORD = "docs/evidence/live-site-run.json";
const ROOT = new URL("../", import.meta.url);

/** `lastprice` of each source, asked of the RPC server. */
async function readSources(): Promise<Sources> {
  const ask = (contractId: string, name: string, values?: xdr.ScVal[]) => simulate(contractId, name, claims.sourceAccount, values);
  // `asset()` answers Other(symbol): the name and its content.
  const [kind, symbol] = (await ask(deployment.price.contractId, "asset")) as [string, string];
  const asset = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(kind), xdr.ScVal.scvSymbol(symbol)]);
  const sources: SourceAge[] = [];
  let now = 0;
  for (const source of deployment.testOracles) {
    const reading = (await ask(source.contractId, "lastprice", [asset])) as { timestamp: number } | null;
    now = Number((await rpcCall<{ closeTime: string }>("getLatestLedger")).closeTime);
    sources.push(sourceAge(source, reading?.timestamp ?? null, now));
  }
  return { readAt: new Date(now * 1000).toISOString(), sources };
}

/** One run of the test, shown as it goes and kept to read its times. */
function runTest(site: string): Promise<Run> {
  const startedAt = new Date();
  const env: NodeJS.ProcessEnv = { ...process.env, E2E_SITE: site, FORCE_COLOR: "0" };
  return new Promise((resolve, reject) => {
    // No retries, whatever CI says: a run that only passed the second time did not pass.
    const child = spawn("pnpm", ["test:e2e:site", "--retries=0"], { cwd: ROOT, env, stdio: ["ignore", "pipe", "inherit"] });
    let output = "";
    child.stdout.setEncoding("utf8").on("data", (part: string) => {
      output += part;
      process.stdout.write(part);
    });
    child.on("error", reject);
    child.on("close", (code) => resolve(runOf(code, output, startedAt, new Date())));
  });
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    // pnpm hands the `--` of its own command line on.
    args: process.argv.slice(2).filter((word) => word !== "--"),
    options: { site: { type: "string" }, "local-processes-stopped-at": { type: "string" }, times: { type: "string" } },
  });
  const startedAt = new Date();
  const options = optionsOf(values, startedAt);
  await requireTestnetSite(options.site);
  const before = await readSources();
  const runs: Run[] = [];
  for (let run = 1; run <= options.times; run += 1) {
    console.log(`run ${run} of ${options.times} against ${options.site}`);
    runs.push(await runTest(options.site));
  }
  const after = await readSources().catch((error: unknown) => ({ error: reasonOf(error) }));
  writeFileSync(new URL(RECORD, ROOT), `${JSON.stringify(siteRun(options, before, runs, after, startedAt, new Date()), null, 2)}\n`);
  const passed = runs.filter(({ result }) => result === "passed").length;
  console.log(`${passed} of ${runs.length} runs passed. Written: ${RECORD}`);
  if ("error" in after) console.error(`the sources could not be read after the runs: ${after.error}`);
  return passed === runs.length && !("error" in after) ? 0 : 1;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(`site run: ${reasonOf(error)}`);
  process.exitCode = 2;
}
