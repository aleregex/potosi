// @vitest-environment node
/** The sponsor through the app's route handlers, with a chain that sends nothing. */
import { Address, Keypair, Networks, StrKey, xdr } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import potosi from "../../deployments/testnet.json";
import { config as proxy } from "../../proxy.ts";
import type { Chain } from "./chain.ts";
import { ACCOUNT_WASM } from "./rules.ts";

const fake = vi.hoisted(() => ({ chain: null as unknown as Chain }));
vi.mock("./chain.ts", () => ({ testnetChain: () => fake.chain }));

const HOST = "potosi.example";
const ORIGIN = `https://${HOST}`;
const ACCOUNT = StrKey.encodeContract(new Uint8Array(32).fill(7));
const SECRET = Keypair.random().secret();

/** One vault call, authorized by the account. */
function call(method = "deposit") {
  const invoke = new xdr.InvokeContractArgs({
    contractAddress: new Address(potosi.vault.contractId).toScAddress(),
    functionName: method,
    args: [new Address(ACCOUNT).toScVal()],
  });
  const entry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(ACCOUNT).toScAddress(),
        nonce: 1n,
        signatureExpirationLedger: 100,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(invoke),
      subInvocations: [],
    }),
  });
  return { func: xdr.HostFunction.hostFunctionTypeInvokeContract(invoke).toXdr("base64"), auth: [entry.toXdr("base64")] };
}

/** Everything that left the route or reached the log, to look for the secret in. */
let said: string[] = [];

async function read(response: Response) {
  const text = await response.text();
  said.push(text, JSON.stringify([...response.headers]));
  return { status: response.status, headers: response.headers, body: text ? (JSON.parse(text) as Record<string, unknown>) : null };
}

async function post(body: unknown, headers: Record<string, string> = { origin: ORIGIN }) {
  const { POST } = await import("../../app/api/sponsor/route.ts");
  const request = new Request(`${ORIGIN}/api/sponsor`, {
    method: "POST",
    headers: { host: HOST, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return read(await POST(request));
}

async function health() {
  const { GET } = await import("../../app/api/sponsor/health/route.ts");
  return read(await GET(new Request(`${ORIGIN}/api/sponsor/health`, { headers: { host: HOST } })));
}

beforeEach(() => {
  vi.resetModules();
  said = [];
  vi.spyOn(console, "log").mockImplementation((line: string) => void said.push(line));
  vi.stubEnv("NEXT_PUBLIC_POTOSI_MODE", "testnet");
  vi.stubEnv("POTOSI_SPONSOR_SECRET", SECRET);
  vi.stubEnv("POTOSI_SPONSOR_ORIGINS", "");
  vi.stubEnv("POTOSI_SPONSOR_NETWORK_PASSPHRASE", "");
  fake.chain = {
    wasmHashOf: vi.fn(async () => ACCOUNT_WASM),
    send: vi.fn<Chain["send"]>(async (_func, _auth, _account, passed) => (passed(), { hash: "ab".repeat(32), validUntil: 123 })),
  };
});

afterEach(() => {
  vi.unstubAllEnvs();
  expect(said.join("\n")).not.toContain(SECRET);
});

describe("the sponsor inside the app", () => {
  it("says it is there, as the service does", async () => {
    expect(await health()).toMatchObject({ status: 200, body: { status: "ok", network: "testnet" } });
  });

  it("sends a call asked by its own pages, with nothing listed", async () => {
    expect(await post(call())).toMatchObject({ status: 200, body: { success: true, hash: "ab".repeat(32), validUntil: 123 } });
  });

  it("refuses another origin, and a POST without one", async () => {
    for (const headers of [{ origin: "https://other.test" }, { origin: "http://localhost:3000" }, { origin: "null" }, {}]) {
      expect((await post(call(), headers as Record<string, string>)).status).toBe(403);
    }
    expect(fake.chain.send).not.toHaveBeenCalled();
  });

  it("counts every spelling of an origin as one, whatever address it comes from", async () => {
    vi.stubEnv("POTOSI_SPONSOR_DAILY_PER_ACCOUNT", "100");
    const spellings = [`${ORIGIN}/1`, `${ORIGIN}/2`, `${ORIGIN}:443`, `https://${HOST.toUpperCase()}`, `https://someone@${HOST}`];
    let sent = 0;
    for (let i = 0; i < 100; i += 1) {
      const answer = await post(call(), { origin: spellings[i % spellings.length], "x-forwarded-for": `10.0.0.${i}` });
      if (answer.status === 200) sent += 1;
      else expect(answer.status).toBe(429);
    }
    // The origin's minute, which is three times the one of an address.
    expect(sent).toBe(60);
  });

  it("answers with the origin, not with what was sent, and takes web pages only", async () => {
    expect((await post(call(), { origin: `${ORIGIN}/path` })).headers.get("access-control-allow-origin")).toBe(ORIGIN);
    for (const origin of [`ftp://${HOST}`, `file://${HOST}`, HOST]) expect((await post(call(), { origin })).status).toBe(403);
  });

  it("keeps the visitors' allowance from requests it cannot read", async () => {
    for (let i = 0; i < 40; i += 1) {
      expect((await post("x", { origin: ORIGIN, "x-forwarded-for": `10.0.0.${i}` })).status).toBe(400);
    }
    expect((await post(call(), { origin: ORIGIN, "x-forwarded-for": "9.9.9.9" })).status).toBe(200);
  });

  it("stops reading from an address that keeps sending what it cannot read", async () => {
    const from = { origin: ORIGIN, "x-forwarded-for": "10.0.0.1" };
    for (let i = 0; i < 20; i += 1) expect((await post("x", from)).status).toBe(400);
    expect((await post("x", from)).status).toBe(429);
    expect((await post(call(), { origin: ORIGIN, "x-forwarded-for": "9.9.9.9" })).status).toBe(200);
  });

  it("lets a listed origin in, and answers its preflight", async () => {
    vi.stubEnv("POTOSI_SPONSOR_ORIGINS", "https://other.test");
    const accepted = await post(call(), { origin: "https://other.test" });
    expect(accepted.status).toBe(200);
    expect(accepted.headers.get("access-control-allow-origin")).toBe("https://other.test");

    const { OPTIONS } = await import("../../app/api/sponsor/route.ts");
    const preflight = await read(
      await OPTIONS(new Request(`${ORIGIN}/api/sponsor`, { method: "OPTIONS", headers: { host: HOST, origin: "https://other.test" } })),
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-headers")).toContain("x-client-name");
  });

  it("refuses a function it does not pay for", async () => {
    expect(await post(call("pause"))).toMatchObject({ status: 422, body: { success: false, error: "The sponsor does not pay for this function." } });
    expect(fake.chain.send).not.toHaveBeenCalled();
  });

  it("refuses a body that is too large", async () => {
    expect((await post("x".repeat(60_000))).status).toBe(413);
  });

  it("keeps its counts from one request to the next", async () => {
    vi.stubEnv("POTOSI_SPONSOR_DAILY_PER_ACCOUNT", "1");
    expect((await post(call())).status).toBe(200);
    expect((await post(call())).status).toBe(429);
  });

  it("says nothing of a failure underneath", async () => {
    fake.chain.send = vi.fn(async () => Promise.reject(new Error("socket hang up")));
    expect((await post(call())).status).toBe(502);
  });

  it.each([
    ["no secret is set", "POTOSI_SPONSOR_SECRET", ""],
    ["the app is simulated", "NEXT_PUBLIC_POTOSI_MODE", "mock"],
    ["the secret is not a key", "POTOSI_SPONSOR_SECRET", "not-a-key"],
    ["another network is named", "POTOSI_SPONSOR_NETWORK_PASSPHRASE", Networks.PUBLIC],
  ])("is off when %s", async (_case, name, value) => {
    vi.stubEnv(name, value);
    expect(await health()).toMatchObject({ status: 503, body: { status: "unavailable", error: "The fee sponsor is not set up on this site." } });
    expect(await post(call())).toMatchObject({ status: 503, body: { success: false } });
    expect(fake.chain.send).not.toHaveBeenCalled();
    expect(said.join("\n")).not.toContain("not-a-key");
  });

  it("is not rewritten to a language by the proxy", () => {
    const matches = (path: string) => new RegExp(`^${proxy.matcher[0]}$`).test(path);
    expect(matches("/vault")).toBe(true);
    expect(matches("/api/sponsor")).toBe(false);
    expect(matches("/api/sponsor/health")).toBe(false);
  });
});
