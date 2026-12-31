/**
 * No unit test reaches a host other than this machine: localhost, 127.0.0.1
 * or ::1. tests/setup.ts imports this file into each test process and preloads
 * it, through NODE_OPTIONS, into the Node programs that a test starts.
 *
 * A connection or a name lookup for another host is refused before anything is
 * sent, and written to the file that POTOSI_NETWORK_LOG names. The setup fails
 * the test when that file is not empty, so a caller that swallows the error, as
 * the checks of `pnpm judge` do, hides nothing.
 *
 * Covered: TCP and TLS (so fetch, http, https, http2 and WebSocket), the
 * lookups and queries of node:dns, and UDP, in the test process and in Node
 * children that get its environment. git is limited to local repositories by
 * GIT_ALLOW_PROTOCOL.
 *
 * Not covered: any other program that a test starts (curl, stellar, cargo,
 * cast), a Node child given an environment without NODE_OPTIONS, a `dns.Resolver`
 * of its own, and native add-ons. A stubbed fetch never gets here, and needs not.
 */
import dgram from "node:dgram";
import dns from "node:dns";
import { appendFileSync, readFileSync, rmSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import net from "node:net";

const LOCAL = new Set(["localhost", "127.0.0.1", "::1"]);
const INSTALLED = Symbol.for("potosi.network-guard");

export const installed = () => net.Socket.prototype.connect[INSTALLED] === true;

function refuseUnlessLocal(host, how) {
  if (typeof host !== "string" || host === "" || LOCAL.has(host.toLowerCase())) return;
  const attempt = `${how} ${host}`;
  if (process.env.POTOSI_NETWORK_LOG) appendFileSync(process.env.POTOSI_NETWORK_LOG, `${attempt}\n`);
  throw new Error(`a unit test may not reach the network: ${attempt}`);
}

/** The attempts written down so far, which are then forgotten. */
export function takeAttempts() {
  const log = process.env.POTOSI_NETWORK_LOG;
  if (!log) return [];
  let text;
  try {
    text = readFileSync(log, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  rmSync(log, { force: true });
  return text.split("\n").filter(Boolean);
}

/** The host that the arguments of `socket.connect` name; "" for a pipe, which is local. */
function hostOf(args) {
  // net.connect hands its arguments over already gathered into an array.
  const [first, second] = Array.isArray(args[0]) ? args[0] : args;
  if (typeof first === "object" && first !== null) return first.path ? "" : first.host || "localhost";
  if (typeof first === "string" && Number.isNaN(Number(first))) return "";
  return typeof second === "string" ? second : "localhost";
}

function guard(object, name, host, how) {
  const real = object[name];
  if (typeof real !== "function") return;
  object[name] = function (...args) {
    refuseUnlessLocal(host(args), how);
    return real.apply(this, args);
  };
  object[name][INSTALLED] = true;
}

if (!installed()) {
  guard(net.Socket.prototype, "connect", hostOf, "connect to");
  for (const of of [dns, dns.promises]) {
    for (const name of Object.keys(of).filter((key) => /^(lookup|resolve|reverse)/.test(key))) guard(of, name, ([host]) => host, "look up");
  }
  // An address is the only string after the message: send(message, [offset, length,] port, address).
  guard(dgram.Socket.prototype, "send", (args) => args.slice(1).find((arg) => typeof arg === "string"), "send to");
  guard(dgram.Socket.prototype, "connect", ([, address]) => (typeof address === "string" ? address : ""), "connect to");
  syncBuiltinESMExports();
}
