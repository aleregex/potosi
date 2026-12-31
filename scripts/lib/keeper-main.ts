/** The command line of scripts/keeper.ts. */
import { writeFileSync } from "node:fs";
import { stoppedBy, type KeeperReport } from "./attack-run.ts";
import { cli, returnFunds, VAULT, type Signer } from "./break-it-net.ts";
import { demo } from "./keeper-demo.ts";
import { logLine, parseKeeperArgs, USAGE } from "./keeper.ts";
import { check } from "./keeper-net.ts";

/** An identity of your own CLI config. */
function identity(name: string): Signer {
  const found = cli(["keys", "public-key", name]);
  if (!found.ok) throw new Error(`the CLI has no identity ${name}`);
  return { name, address: found.stdout, options: [] };
}

/**
 * Checks every `seconds`, or once. A signal stops it between two checks, never
 * inside one of them. Ctrl+C also reaches a running `stellar` process, which
 * makes that check fail and be logged as such.
 */
async function watch(user: string, helper: Signer, every: number | null): Promise<number> {
  let stopped = false;
  let wake = () => {};
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => {
      stopped = true;
      wake();
    });
  }
  for (;;) {
    const record = check(user, helper, (line) => console.error(line));
    console.log(logLine(record));
    if (every === null) return record.error === null ? 0 : 1;
    // Lets a signal that arrived during the check be seen.
    await new Promise((resolve) => setImmediate(resolve));
    if (!stopped) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, every * 1_000);
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
    if (stopped) {
      console.error("keeper: stopped");
      return 0;
    }
  }
}

/** The demo, then the funder's money back and the report --json asked for. */
async function reportedDemo(json: string | undefined): Promise<number> {
  const report: KeeperReport = { time: new Date().toISOString(), vault: VAULT, checks: [], failures: [], steps: [], stopped: null };
  try {
    return await demo(report);
  } catch (error) {
    report.stopped = stoppedBy(error);
    throw error;
  } finally {
    returnFunds();
    if (json !== undefined) writeFileSync(json, `${JSON.stringify(report, null, 2)}\n`);
  }
}

export async function main(): Promise<number> {
  const options = parseKeeperArgs(process.argv.slice(2));
  if (options.mode === "help") {
    console.log(USAGE);
    return 0;
  }
  if (options.mode === "demo") {
    console.log(`keeper --demo on Stellar testnet, vault ${VAULT}`);
    return reportedDemo(options.json);
  }
  console.error(`keeper on Stellar testnet, vault ${VAULT}`);
  return watch(options.user, identity(options.helper), options.every);
}
