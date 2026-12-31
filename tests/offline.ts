/**
 * The setup of `pnpm test` alone: no unit test reaches a host other than this
 * machine. The suite that sends testnet transactions (vitest.testnet.config.mts)
 * does not load this file.
 */
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, afterEach } from "vitest";
import { takeAttempts } from "./network-guard.mjs";

// No test reaches a host other than this machine: tests/network-guard.mjs says how and how far.
// Each test file has its own record of the attempts, which its Node children write to as well.
process.env.POTOSI_NETWORK_LOG = join(tmpdir(), `potosi-network-${process.pid}-${Math.random().toString(36).slice(2)}`);
process.env.GIT_ALLOW_PROTOCOL = "file";
const preload = `--import=${pathToFileURL(resolve(import.meta.dirname, "network-guard.mjs")).href}`;
if (!process.env.NODE_OPTIONS?.includes(preload)) process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ""} ${preload}`.trim();

function noAttempts(): void {
  const attempts = takeAttempts();
  if (attempts.length > 0) throw new Error(`a unit test tried to reach the network: ${[...new Set(attempts)].join(", ")}`);
}
afterEach(noAttempts);
// For what was tried in a beforeAll or an afterAll.
afterAll(noAttempts);
