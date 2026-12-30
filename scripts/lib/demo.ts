/**
 * The parts of scripts/demo.ts that can be tested without a network: arguments,
 * preflight verdicts, port choice and reading the CLI's answers.
 */
import { parseArgs } from "node:util";
import { NODE_REQUIREMENT, nodeIsSupported } from "./node-version.mjs";

export const EXPLORER = "https://stellar.expert/explorer/testnet";

export const USAGE = `Usage: pnpm demo [--check] [--no-testnet] [--mode mock|testnet]
  --check        start the app, check the home page, stop it and exit
  --no-testnet   leave out the transactions on Stellar testnet
  --mode         what the web app is built for (default mock, the simulated app)
  --fresh        not implemented: prints how to deploy new contracts by hand
Exit status 0 only when the app answered and the testnet transactions ran, or --no-testnet left them out.`;

export interface DemoOptions {
  check: boolean;
  testnet: boolean;
  mode: "mock" | "testnet";
  fresh: boolean;
  help: boolean;
}

export function parseDemoArgs(argv: string[]): DemoOptions {
  // `pnpm demo -- --check` passes the separator through.
  const args = argv[0] === "--" ? argv.slice(1) : argv;
  const { values } = parseArgs({
    args,
    options: {
      check: { type: "boolean", default: false },
      "no-testnet": { type: "boolean", default: false },
      mode: { type: "string", default: "mock" },
      fresh: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const { mode } = values;
  if (mode !== "mock" && mode !== "testnet") {
    throw new Error(`--mode must be mock or testnet, not "${mode}"`);
  }
  return {
    check: values.check,
    testnet: !values["no-testnet"],
    mode,
    fresh: values.fresh,
    help: values.help,
  };
}

export interface Probes {
  nodeVersion: string;
  /** The version a program reports, `null` when it cannot be run. */
  version(program: string): Promise<string | null>;
  /** `null` when the endpoint answered, otherwise why it did not. */
  reach(endpoint: Endpoint): Promise<string | null>;
}

export interface Endpoint {
  name: string;
  url: string;
  kind: "rpc" | "friendbot" | "horizon";
}

export interface Verdict {
  name: string;
  ok: boolean;
  /** A failed fatal check stops the demo; the others only skip testnet. */
  fatal: boolean;
  detail: string;
}

export async function preflight(
  probes: Probes,
  testnet: boolean,
  endpoints: Endpoint[],
): Promise<Verdict[]> {
  const node = nodeIsSupported(probes.nodeVersion);
  const pnpm = await probes.version("pnpm");
  const verdicts: Verdict[] = [
    {
      name: "Node",
      ok: node,
      fatal: true,
      detail: node
        ? probes.nodeVersion
        : `${probes.nodeVersion} is too old: install ${NODE_REQUIREMENT}`,
    },
    {
      name: "pnpm",
      ok: pnpm !== null,
      fatal: true,
      detail: pnpm ?? "not found: install it with `corepack enable` or see https://pnpm.io/installation",
    },
  ];
  if (!testnet) return verdicts;

  const stellar = await probes.version("stellar");
  verdicts.push({
    name: "stellar CLI",
    ok: stellar !== null,
    fatal: false,
    detail:
      stellar ??
      "not found: install it to run the testnet transactions " +
        "(https://developers.stellar.org/docs/tools/cli/install-cli)",
  });
  const reached = await Promise.all(endpoints.map((endpoint) => probes.reach(endpoint)));
  endpoints.forEach(({ name, url }, index) => {
    const reason = reached[index];
    verdicts.push({
      name,
      ok: reason === null,
      fatal: false,
      detail:
        reason === null
          ? `answers at ${url}`
          : `no answer from ${url} (${reason}): check your connection and try again`,
    });
  });
  return verdicts;
}

export interface Outcome {
  state: "ran" | "skipped" | "failed";
  detail: string;
}

/** What was asked for and did not run is a failure, whatever the reason. `wanted` is false with --no-testnet. */
export const exitCode = ({ state }: Outcome, wanted: boolean): 0 | 1 => (state === "ran" || (state === "skipped" && !wanted) ? 0 : 1);

/** The first port from `start` that `isFree` accepts. */
export async function findFreePort(
  start: number,
  isFree: (port: number) => Promise<boolean>,
  attempts = 100,
): Promise<number> {
  for (let port = start; port < start + attempts; port++) {
    if (await isFree(port)) return port;
  }
  throw new Error(`no free port between ${start} and ${start + attempts - 1}`);
}

/**
 * Why the testnet path cannot run, given the simulated `price.mint_price` call,
 * or `null` when it can.
 */
export function priceProblem(result: { ok: boolean; stderr: string }): string | null {
  if (result.ok) return null;
  // 7 is NotEnoughOracles: the price contract drops readings older than 12 hours.
  if (/Error\(Contract, #7\)/.test(result.stderr)) {
    return (
      "the test oracle readings on testnet are older than 12 hours. Only the project's " +
      "price reporter can refresh them (scripts/report-nav.ts, which needs its identities)"
    );
  }
  const reason =
    result.stderr.match(/Error\(Contract, #\d+\)/)?.[0] ??
    result.stderr.trim().split("\n")[0] ??
    "";
  return `the deployed price contract did not give a mint price (${reason || "no reason given"})`;
}

/** The explorer link for a `tx <hash>` line of scripts/run-path.ts. */
export function explorerLine(line: string): string | null {
  const hash = line.match(/^\s*tx ([0-9a-f]{64})$/)?.[1];
  return hash ? `   ${EXPLORER}/tx/${hash}` : null;
}

export function duration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}
