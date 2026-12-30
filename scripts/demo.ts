/**
 * The one-command demo: checks the machine, builds the app, runs the whole user
 * path on Stellar testnet against the deployed contracts, then serves the app.
 *
 * Usage: pnpm demo [--check] [--no-testnet] [--mode mock|testnet]
 *
 * It asks for no key and reads no secret file. For testnet the `stellar` CLI
 * gets an empty temporary config directory, where throwaway accounts are
 * created, funded by Friendbot and deleted with the directory on exit.
 *
 * POTOSI_RPC_URL replaces the RPC address the preflight probes (used to
 * rehearse an outage). The transactions use the CLI's own testnet network.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  duration,
  exitCode,
  explorerLine,
  findFreePort,
  parseDemoArgs,
  preflight,
  priceProblem,
  USAGE,
  type DemoOptions,
  type Endpoint,
  type Outcome,
} from "./lib/demo.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const HORIZON = "https://horizon-testnet.stellar.org";
const RPC = "https://soroban-testnet.stellar.org";
const FRIENDBOT = "https://friendbot.stellar.org";
const DEFAULT_PORT = 3000;
const PROBE_TIMEOUT_MS = 10_000;
const CLI_TIMEOUT_MS = 90_000;
const BUILD_TIMEOUT_MS = 10 * 60_000;
const PATH_TIMEOUT_MS = 8 * 60_000;
const SERVER_TIMEOUT_MS = 60_000;

interface Run {
  ok: boolean;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

/** Process groups started by this script that are still running. */
const groups = new Set<number>();
let server: ChildProcess | undefined;
let configDir: string | undefined;

function killGroup(pid: number): void {
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // Already gone.
  }
}

process.on("exit", () => {
  groups.forEach(killGroup);
  server?.kill("SIGKILL");
  if (configDir) rmSync(configDir, { recursive: true, force: true });
});

/** Set while the app is served: Ctrl+C then means "stop", not "abort". */
let onStop: (() => void) | undefined;
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => (onStop ? onStop() : process.exit(130)));
}

/**
 * Runs a program in its own process group, which is killed after `timeoutMs`.
 * With `echo` its output goes to the terminal; otherwise it is returned, and
 * `onLine` sees each line of stdout as it arrives.
 */
function run(
  command: string[],
  options: {
    timeoutMs: number;
    env?: NodeJS.ProcessEnv;
    echo?: boolean;
    onLine?: (line: string) => void;
  },
): Promise<Run> {
  const [program, ...args] = command;
  return new Promise((resolve) => {
    const child = spawn(program, args, {
      cwd: ROOT,
      env: options.env ?? process.env,
      detached: true,
      stdio: options.echo ? ["ignore", "inherit", "inherit"] : ["ignore", "pipe", "pipe"],
    });
    if (child.pid) groups.add(child.pid);
    let stdout = "";
    let stderr = "";
    let partial = "";
    let timedOut = false;
    child.stdout?.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
      const lines = (partial + chunk).split("\n");
      partial = lines.pop() ?? "";
      lines.forEach((line) => options.onLine?.(line));
    });
    child.stderr?.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid) killGroup(child.pid);
    }, options.timeoutMs);
    const done = (ok: boolean, error = "") => {
      clearTimeout(timer);
      if (child.pid) groups.delete(child.pid);
      if (partial) options.onLine?.(partial);
      partial = "";
      resolve({ ok, stdout: stdout.trim(), stderr: stderr.trim() || error, timedOut });
    };
    child.on("error", (error) => done(false, error.message));
    child.on("close", (code) => done(code === 0));
  });
}

async function version(program: string): Promise<string | null> {
  const result = await run([program, "--version"], { timeoutMs: 30_000 });
  return result.ok ? result.stdout.split("\n")[0] : null;
}

async function reach({ url, kind }: Endpoint): Promise<string | null> {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      ...(kind === "rpc" && {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getHealth" }),
      }),
    });
    // Friendbot answers 400 to a request without an address: it is there.
    const answered = kind === "friendbot" ? response.status < 500 : response.ok;
    return answered ? null : `HTTP ${response.status}`;
  } catch (error) {
    const { name, message, cause } = error as Error;
    if (name === "TimeoutError") return `nothing within ${PROBE_TIMEOUT_MS / 1000} s`;
    return (cause as Error | undefined)?.message || message;
  }
}

const heading = (title: string) => console.log(`\n### ${title}`);

const skipped = (detail: string): Outcome => ({ state: "skipped", detail });
const failed = (detail: string): Outcome => ({ state: "failed", detail });

/** The scripted path, scripts/run-path.ts, with throwaway accounts only. */
async function testnetPath(): Promise<Outcome> {
  configDir = mkdtempSync(join(tmpdir(), "potosi-demo-"));
  const env: NodeJS.ProcessEnv = { ...process.env };
  // Testnet only. Drop any environment override that could point elsewhere.
  for (const name of Object.keys(env)) {
    if (name.startsWith("STELLAR_")) delete env[name];
  }
  // The CLI keeps identities and caches under these, here and in run-path.ts.
  env.XDG_CONFIG_HOME = configDir;
  env.XDG_DATA_HOME = configDir;
  const cli = (args: string[]) => run(["stellar", ...args], { env, timeoutMs: CLI_TIMEOUT_MS });

  // The two other parties of the path. run-path.ts creates the user itself.
  for (const name of ["potosi-bob", "potosi-alice"]) {
    console.log(`Creating a throwaway account "${name}" with Friendbot`);
    const made = await cli(["keys", "generate", name, "--fund", "--network", "testnet"]);
    const address = await cli(["keys", "public-key", name]);
    const unfunded = !made.ok || !address.ok
      ? made.stderr || address.stderr
      : await reach({ name, kind: "horizon", url: `${HORIZON}/accounts/${address.stdout}` });
    if (unfunded !== null) {
      return skipped(`Friendbot did not fund a test account (${unfunded.split("\n").at(-1)})`);
    }
  }

  const deployment = JSON.parse(readFileSync(join(ROOT, "deployments/testnet.json"), "utf8")) as {
    price?: { contractId?: string };
  };
  if (!deployment.price?.contractId) return skipped("deployments/testnet.json has no price contract");
  const call = ["contract", "invoke", "--id", deployment.price.contractId];
  const from = ["--source-account", "potosi-bob", "--network", "testnet", "--send=no"];
  const price = await cli([...call, ...from, "--", "mint_price"]);
  const problem = price.timedOut ? "testnet did not answer a simulated call" : priceProblem(price);
  if (problem) return skipped(problem);

  let sent = 0;
  const path = await run([process.execPath, "scripts/run-path.ts"], {
    env,
    timeoutMs: PATH_TIMEOUT_MS,
    onLine: (line) => {
      console.log(line);
      const link = explorerLine(line);
      if (link) {
        sent++;
        console.log(link);
      }
    },
  });
  if (path.ok) return { state: "ran", detail: `${sent} transactions, every step as expected` };
  if (path.stderr) console.log(path.stderr);
  const why = path.timedOut ? `stopped after ${duration(PATH_TIMEOUT_MS)}` : "see the error above";
  return failed(`the path did not finish (${why}); ${sent} transactions before it stopped`);
}

/** True when nothing listens on the port, on any of the usual addresses. */
async function isFree(port: number): Promise<boolean> {
  for (const host of ["0.0.0.0", "::", "127.0.0.1", "::1"]) {
    const free = await new Promise<boolean>((resolve) => {
      const probe = createServer();
      probe.once("error", (error: NodeJS.ErrnoException) =>
        // A machine without IPv6 has nothing listening there.
        resolve(error.code === "EADDRNOTAVAIL" || error.code === "EAFNOSUPPORT"),
      );
      probe.listen({ port, host }, () => probe.close(() => resolve(true)));
    });
    if (!free) return false;
  }
  return true;
}

/** Starts the production server and returns once the home page answers. */
async function startApp(env: NodeJS.ProcessEnv): Promise<{ url: string; output: string[] }> {
  const port = await findFreePort(DEFAULT_PORT, isFree);
  const url = `http://localhost:${port}`;
  const output: string[] = [];
  const next = join(ROOT, "node_modules/next/dist/bin/next");
  const child = spawn(process.execPath, [next, "start", "-p", `${port}`], {
    cwd: ROOT,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  server = child;
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8").on("data", (chunk: string) => {
      output.push(chunk);
      if (output.length > 50) output.shift();
    });
  }

  const deadline = Date.now() + SERVER_TIMEOUT_MS;
  while (Date.now() < deadline && child.exitCode === null && child.signalCode === null) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
      const body = await response.text();
      if (response.status === 200 && body.includes("Potosí")) return { url, output };
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`the app did not answer at ${url}:\n${output.join("")}`);
}

async function stopApp(): Promise<void> {
  const child = server;
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const closed = new Promise((resolve) => child.once("close", resolve));
  child.kill("SIGTERM");
  const timer = setTimeout(() => child.kill("SIGKILL"), 10_000);
  await closed;
  clearTimeout(timer);
}

async function demo(options: DemoOptions): Promise<number> {
  const started = Date.now();

  heading("Preflight");
  const endpoints: Endpoint[] = [
    { name: "Testnet RPC", kind: "rpc", url: process.env.POTOSI_RPC_URL || RPC },
    { name: "Friendbot", kind: "friendbot", url: FRIENDBOT },
    { name: "Horizon", kind: "horizon", url: HORIZON },
  ];
  const probes = { nodeVersion: process.version, version, reach };
  const verdicts = await preflight(probes, options.testnet, endpoints);
  for (const { ok, name, detail } of verdicts) {
    console.log(`${ok ? "ok     " : "MISSING"} ${name}: ${detail}`);
  }
  if (verdicts.some((verdict) => !verdict.ok && verdict.fatal)) return 1;

  const env: NodeJS.ProcessEnv = { ...process.env, NEXT_PUBLIC_POTOSI_MODE: options.mode };
  heading("Install and build");
  if (!existsSync(join(ROOT, "node_modules"))) {
    const install = await run(["pnpm", "install", "--frozen-lockfile"], {
      echo: true,
      timeoutMs: BUILD_TIMEOUT_MS,
    });
    if (!install.ok) throw new Error("pnpm install failed, see above");
  }
  if (options.mode === "testnet") {
    console.log("Building for testnet mode. A version of the app without a testnet client");
    console.log('still shows simulated data, even where the page says "testnet".');
  }
  const build = await run(["pnpm", "build"], { env, echo: true, timeoutMs: BUILD_TIMEOUT_MS });
  if (!build.ok) throw new Error("pnpm build failed, see above");

  heading("Stellar testnet");
  const unmet = verdicts.filter((verdict) => !verdict.ok);
  let testnet: Outcome;
  if (!options.testnet) testnet = skipped("--no-testnet");
  else if (unmet.length > 0) testnet = skipped(unmet.map((v) => `${v.name}: ${v.detail}`).join("; "));
  else testnet = await testnetPath().catch((error: Error) => failed(error.message));
  if (testnet.state !== "ran") {
    console.log(`Testnet path ${testnet.state.toUpperCase()}: ${testnet.detail}`);
    console.log("Continuing with the web app.");
  }

  heading("Web app");
  const { url, output } = await startApp(env);
  console.log(`The home page answers with HTTP 200 at ${url}`);
  if (options.check) await stopApp();

  heading("Summary");
  console.log(`build       ran (${options.mode} mode)`);
  console.log(`testnet     ${testnet.state}: ${testnet.detail}`);
  console.log(`web app     ${options.check ? "started, checked and stopped" : "running"}`);
  console.log(`total time  ${duration(Date.now() - started)}`);
  const code = exitCode(testnet, options.testnet);
  if (code !== 0 && testnet.state === "skipped") {
    console.log("\nThe testnet part was asked for and did not run, so the exit status is 1. --no-testnet leaves it out.");
  }
  if (options.check) return code;

  console.log(`\nOpen ${url} and press "Start with a test account". Ctrl+C stops the server.`);
  let asked = false;
  await new Promise<void>((resolve) => {
    onStop = () => {
      asked = true;
      resolve();
    };
    server?.once("close", () => resolve());
  });
  // Ctrl+C reaches the server too: give the signal a moment to arrive here.
  if (!asked) await new Promise((resolve) => setTimeout(resolve, 200));
  if (!asked) throw new Error(`the server stopped by itself:\n${output.join("")}`);
  await stopApp();
  console.log("\nServer stopped.");
  return code;
}

async function main(): Promise<number> {
  let options: DemoOptions;
  try {
    options = parseDemoArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`demo: ${(error as Error).message}\n${USAGE}`);
    return 2;
  }
  if (options.help) {
    console.log(USAGE);
    return 0;
  }
  if (options.fresh) {
    console.error(
      "demo: --fresh is not implemented: deploying needs the admin identities. Run by hand:\n" +
        "  scripts/deploy-bond.sh            (then record the bond in deployments/testnet.json)\n" +
        "  scripts/deploy-price.sh --fresh\n" +
        "  scripts/deploy-vault.sh --fresh",
    );
    return 2;
  }
  return demo(options);
}

main().then(
  (code) => process.exit(code),
  (error: Error) => {
    console.error(`demo: ${error.message}`);
    process.exit(1);
  },
);
