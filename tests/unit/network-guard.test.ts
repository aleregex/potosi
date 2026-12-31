// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import dgram from "node:dgram";
import dns from "node:dns";
import { request } from "node:http";
import net, { type AddressInfo } from "node:net";
import os from "node:os";
import tls from "node:tls";
import { describe, expect, it } from "vitest";
import { installed, takeAttempts } from "../network-guard.mjs";

// A real host, on purpose. Every case first makes sure that the guard is there, so that none connects out without it.
const HOST = "api.github.com";
const REFUSED = "a unit test may not reach the network";

/** What `act` was refused with, thrown or handed to a callback, and what was written down. */
async function refused(act: () => unknown): Promise<{ message: string; attempts: string[] }> {
  expect(installed()).toBe(true);
  let message = "";
  try {
    await act();
  } catch (error) {
    const { message: said, cause } = error as Error;
    message = `${said} ${(cause as Error | undefined)?.message ?? ""}`;
  }
  // Taken here, so that the setup does not fail this test for what it tried on purpose.
  return { message, attempts: takeAttempts() };
}

describe("a host that is not this machine", () => {
  it.each<[what: string, act: () => unknown, attempt: string]>([
    ["fetch", () => fetch(`https://${HOST}/`), `connect to ${HOST}`],
    ["node:http", () => request({ host: HOST }).end(), `connect to ${HOST}`],
    ["TCP, with a port and a host", () => net.connect(443, HOST), `connect to ${HOST}`],
    ["TLS", () => tls.connect({ host: HOST, port: 443 }), `connect to ${HOST}`],
    ["an address", () => new net.Socket().connect({ host: "203.0.113.1", port: 80 }), "connect to 203.0.113.1"],
    ["a lookup", () => dns.promises.lookup(HOST), `look up ${HOST}`],
    ["a query", () => dns.resolve4(HOST, () => {}), `look up ${HOST}`],
    ["UDP", () => dgram.createSocket("udp4").send("x", 53, "203.0.113.1"), "send to 203.0.113.1"],
  ])("is refused before anything is sent: %s", async (_what, act, attempt) => {
    const { message, attempts } = await refused(act);
    expect(message).toContain(`${REFUSED}: ${attempt}`);
    expect(attempts).toContain(attempt);
  });

  it("is written down when the caller swallows the error, which is what fails the test", async () => {
    expect((await refused(() => fetch(`https://${HOST}/`).catch(() => "no answer"))).attempts).toEqual([`connect to ${HOST}`]);
  });

  it("is refused in a Node program that a test starts, and written down here", async () => {
    let child = { status: null as number | null, stderr: "" };
    const { attempts } = await refused(() => {
      child = spawnSync(process.execPath, ["--input-type=module", "--eval", `await fetch("https://${HOST}/").catch(() => {});`], { encoding: "utf8" });
    });
    expect(child).toMatchObject({ status: 0, stderr: "" });
    expect(attempts).toEqual([`connect to ${HOST}`]);
  });

  it("is not asked by git, which may only read repositories of this machine", () => {
    expect(() => execFileSync("git", ["ls-remote", `https://${HOST}/nothing`], { stdio: "pipe" })).toThrow("transport 'https' not allowed");
  });
});

// A machine without IPv6, as many containers are, cannot listen on ::1: there that case is skipped, and says so.
const HAS_IPV6 = Object.values(os.networkInterfaces()).flat().some((address) => address?.family === "IPv6" && address.internal);

describe("this machine", () => {
  const reach = async (host: string) => {
    const server = net.createServer((socket) => socket.end("here"));
    await new Promise<void>((ready, fail) => server.once("error", fail).listen(0, host, ready));
    try {
      const socket = net.connect((server.address() as AddressInfo).port, host);
      const said = await new Promise<string>((done, fail) => socket.on("data", (chunk) => done(String(chunk))).on("error", fail));
      expect(said).toBe("here");
      expect(takeAttempts()).toEqual([]);
    } finally {
      server.close();
    }
  };
  it.each(["127.0.0.1", "localhost"])("is reached as %s", reach);
  it.skipIf(!HAS_IPV6)("is reached as ::1", () => reach("::1"));
});
