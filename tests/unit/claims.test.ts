// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  checkClaims,
  compare,
  judge,
  NoAnswer,
  parseClaims,
  renderTable,
  summarize,
  type Claim,
  type Observation,
  type Probe,
  type Result,
} from "../../scripts/lib/claims";

const ACCOUNT = `G${"A".repeat(55)}`;
const CONTRACT = `C${"A".repeat(55)}`;
const HASH = "ab".repeat(32);

const tx: Claim = { id: "t", statement: "A tx.", kind: "tx", hash: HASH, successful: true };
const wasm: Claim = { id: "w", statement: "A wasm.", kind: "wasm", contractId: CONTRACT, sha256: HASH };
const view: Claim = {
  id: "v",
  statement: "A view.",
  kind: "view",
  contractId: CONTRACT,
  function: "decimals",
  args: {},
  operator: "equals",
  expected: 7,
};

const file = (...claims: unknown[]) => JSON.stringify({ sourceAccount: ACCOUNT, claims });
const rawView = { id: "v", statement: "s", kind: "view", contractId: CONTRACT, function: "f" };

describe("parseClaims", () => {
  it("accepts every kind", () => {
    const parsed = parseClaims(
      file(
        tx,
        wasm,
        { ...rawView, field: "nav", atLeast: "5" },
        { id: "c", statement: "s", kind: "command", command: ["true"], timeoutSecs: 5 },
      ),
    );
    expect(parsed.claims.map((c) => c.kind)).toEqual(["tx", "wasm", "view", "command"]);
    expect(parsed.claims[2]).toMatchObject({ operator: "atLeast", expected: "5", args: {} });
  });

  it.each<[string, unknown, RegExp]>([
    ["no statement", { ...tx, statement: " " }, /claim "t": "statement"/],
    ["no id", { ...tx, id: undefined }, /claim #1: "id"/],
    ["unknown kind", { ...tx, kind: "email" }, /claim "t": "kind"/],
    ["short hash", { ...tx, hash: HASH.slice(1) }, /claim "t": "hash"/],
    ["string boolean", { ...tx, successful: "true" }, /claim "t": "successful"/],
    ["misspelt field", { ...tx, succesful: true }, /claim "t": unknown field "succesful"/],
    ["bad contract", { ...wasm, contractId: ACCOUNT }, /claim "w": "contractId"/],
    ["bad sha", { ...wasm, sha256: "xyz" }, /claim "w": "sha256"/],
    ["no operator", rawView, /claim "v": needs exactly one of/],
    ["two operators", { ...rawView, equals: 1, atMost: 2 }, /claim "v": needs exactly one of/],
    ["fractional bound", { ...rawView, atMost: 1.5 }, /claim "v": "atMost"/],
    ["empty oneOf", { ...rawView, oneOf: [] }, /claim "v": "oneOf"/],
    ["option as function", { ...rawView, function: "--send=yes", equals: 1 }, /"function"/],
    ["shell string", { id: "c", statement: "s", kind: "command", command: "ls", timeoutSecs: 1 }, /"command"/],
    ["no timeout", { id: "c", statement: "s", kind: "command", command: ["ls"] }, /"timeoutSecs"/],
  ])("rejects %s and names the claim", (_name, claim, message) => {
    expect(() => parseClaims(file(claim))).toThrow(message);
  });

  it("rejects duplicate ids", () => {
    expect(() => parseClaims(file(tx, { ...wasm, id: "t" }))).toThrow('claim "t": duplicate id');
  });

  it("rejects bad JSON, an empty list and a secret key as source", () => {
    expect(() => parseClaims("{")).toThrow(/not valid JSON/);
    expect(() => parseClaims(file())).toThrow(/non-empty "claims"/);
    const bad = JSON.stringify({ sourceAccount: "potosi-issuer", claims: [tx] });
    expect(() => parseClaims(bad)).toThrow(/sourceAccount/);
  });

  it("reads docs/claims.json", () => {
    const text = readFileSync("docs/claims.json", "utf8");
    expect(parseClaims(text).claims.length).toBeGreaterThan(0);
  });
});

describe("compare", () => {
  it("equals keeps types, and ignores the order of object keys", () => {
    expect(compare("equals", 7, 7)).toBe(true);
    expect(compare("equals", 7, "7")).toBe(false);
    expect(compare("equals", { a: 1, b: [2] }, { b: [2], a: 1 })).toBe(true);
    expect(compare("equals", { a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(compare("equals", [1, 2], [2, 1])).toBe(false);
  });

  it.each([
    ["atLeast", "99", false],
    ["atLeast", "100", true],
    ["atLeast", "101", true],
    ["atMost", "99", true],
    ["atMost", "100", true],
    ["atMost", "101", false],
  ] as const)("%s 100 against %s is %s", (operator, found, expected) => {
    expect(compare(operator, 100, found)).toBe(expected);
  });

  it("compares integers past 2^53 exactly", () => {
    expect(compare("atLeast", "9007199254740993", "9007199254740992")).toBe(false);
    expect(compare("atMost", "9007199254740992", "9007199254740993")).toBe(false);
  });

  it("never passes a bound on something that is not a whole number", () => {
    expect(compare("atMost", 100, null)).toBe(false);
    expect(compare("atLeast", 0, "")).toBe(false);
    expect(compare("atLeast", 0, undefined)).toBe(false);
  });

  it("oneOf needs an exact member", () => {
    expect(compare("oneOf", [8000, 9000], 8000)).toBe(true);
    expect(compare("oneOf", [8000, 9000], 9000)).toBe(true);
    expect(compare("oneOf", [8000, 9000], 8500)).toBe(false);
  });
});

describe("judge", () => {
  it("fails a tx with the wrong outcome or no tx at all", () => {
    const wrong = judge(tx, { kind: "tx", found: true, successful: false });
    expect(wrong).toEqual({ pass: false, detail: "expected successful=true, found successful=false" });
    const missing = judge(tx, { kind: "tx", found: false });
    expect(missing.pass).toBe(false);
    expect(missing.detail).toContain("no such transaction");
  });

  it("passes a recorded failed attempt only when it did fail", () => {
    const failed: Claim = { ...tx, successful: false };
    expect(judge(failed, { kind: "tx", found: true, successful: false }).pass).toBe(true);
    expect(judge(failed, { kind: "tx", found: true, successful: true }).pass).toBe(false);
  });

  it("fails a wasm hash with one character changed, showing both", () => {
    const other = `b${HASH.slice(1)}`;
    const verdict = judge(wasm, { kind: "wasm", sha256: other });
    expect(verdict).toEqual({ pass: false, detail: `expected Wasm ${HASH}, found ${other}` });
    expect(judge(wasm, { kind: "wasm", sha256: HASH }).pass).toBe(true);
  });

  it("reads a field of a view result", () => {
    const claim: Claim = { ...view, field: "nav", operator: "atLeast", expected: "10" };
    expect(judge(claim, { kind: "view", value: { nav: "10" } }).pass).toBe(true);
    expect(judge(claim, { kind: "view", value: { other: "10" } }).pass).toBe(false);
    expect(judge(claim, { kind: "view", value: null }).pass).toBe(false);
  });

  it("fails a command that exits non-zero or times out", () => {
    const claim: Claim = { id: "c", statement: "s", kind: "command", command: ["x"], timeoutSecs: 2 };
    const seen = { kind: "command", exitCode: 0, timedOut: false, output: "" } as const;
    expect(judge(claim, seen).pass).toBe(true);
    expect(judge(claim, { ...seen, exitCode: 1 }).pass).toBe(false);
    expect(judge(claim, { ...seen, timedOut: true }).pass).toBe(false);
  });
});

describe("checkClaims", () => {
  const found: Observation = { kind: "tx", found: true, successful: true };

  it("retries once, then passes", async () => {
    const probe = vi.fn<Probe>().mockRejectedValueOnce(new NoAnswer("slow")).mockResolvedValue(found);
    const [result] = await checkClaims([tx], probe);
    expect(result.result).toBe("PASS");
    expect(probe).toHaveBeenCalledTimes(2);
  });

  it("fails a claim after two timeouts and says the network did not answer", async () => {
    const probe = vi.fn<Probe>().mockRejectedValue(new NoAnswer("timed out"));
    const [result] = await checkClaims([tx], probe);
    expect(result.result).toBe("FAIL");
    expect(result.detail).toContain("the network did not answer (testnet horizon, 2 attempts)");
    expect(probe).toHaveBeenCalledTimes(2);
  });

  it("stops calling a service that never answered, and keeps checking the others", async () => {
    const claims: Claim[] = [tx, { ...tx, id: "t2" }, { ...tx, id: "t3" }, wasm];
    const probe = vi.fn<Probe>(async (claim) => {
      if (claim.kind === "tx") throw new NoAnswer("refused");
      return { kind: "wasm", sha256: HASH };
    });
    const results = await checkClaims(claims, probe, 1);
    expect(results.map((r) => r.result)).toEqual(["FAIL", "FAIL", "FAIL", "PASS"]);
    expect(results[2].detail).toContain("did not answer");
    expect(probe).toHaveBeenCalledTimes(3);
  });

  it("does not give up on a service that has answered before", async () => {
    const probe = vi.fn<Probe>(async (claim) => {
      if (claim.id === "t2") throw new NoAnswer("blip");
      return found;
    });
    const claims = [tx, { ...tx, id: "t2" }, { ...tx, id: "t3" }];
    const results = await checkClaims(claims, probe, 1);
    expect(results.map((r) => r.result)).toEqual(["PASS", "FAIL", "PASS"]);
  });

  it("does not retry an error that is an answer", async () => {
    const probe = vi.fn<Probe>().mockRejectedValue(new Error("Error(Contract, #7)"));
    const [result] = await checkClaims([view], probe);
    expect(result.detail).toBe("could not check: Error(Contract, #7)");
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it("catches lies in the real claims file", async () => {
    const { claims } = parseClaims(readFileSync("docs/claims.json", "utf8"));
    // A stand-in for testnet that knows exactly what the true file says.
    const chain: Probe = async (claim) => {
      const truth = (id: string) => claims.find((c) => c.id === id)!;
      switch (claim.kind) {
        case "tx": {
          const real = claims.find((c) => c.kind === "tx" && c.hash === claim.hash);
          return real?.kind === "tx"
            ? { kind: "tx", found: true, successful: real.successful }
            : { kind: "tx", found: false };
        }
        case "wasm": {
          const real = truth(claim.id);
          return { kind: "wasm", sha256: real.kind === "wasm" ? real.sha256 : "" };
        }
        case "view": {
          const value = claim.operator === "oneOf" ? (claim.expected as unknown[])[0] : claim.expected;
          return { kind: "view", value: claim.field ? { [claim.field]: value } : value };
        }
        case "command":
          return { kind: "command", exitCode: 0, timedOut: false, output: "" };
      }
    };
    const failed = (results: Result[]) => results.filter((r) => r.result === "FAIL").map((r) => r.id);
    expect(failed(await checkClaims(claims, chain))).toEqual([]);

    const flip = (hex: string) => (hex[0] === "0" ? "1" : "0") + hex.slice(1);
    const liedTx = claims.find((c) => c.kind === "tx")!;
    const liedWasm = claims.find((c) => c.kind === "wasm")!;
    const lies = claims.map((c): Claim => {
      if (c === liedTx && c.kind === "tx") return { ...c, hash: flip(c.hash) };
      if (c === liedWasm && c.kind === "wasm") return { ...c, sha256: flip(c.sha256) };
      return c;
    });
    expect(failed(await checkClaims(lies, chain))).toEqual([liedTx.id, liedWasm.id]);
  });
});

describe("output", () => {
  const results: Result[] = [
    { id: "one", statement: "word ".repeat(30), result: "PASS", detail: "x".repeat(90), link: "https://e/1" },
    { id: "two", statement: "Short.", result: "FAIL", detail: "expected a", link: "-" },
  ];

  it("renders a table with every column, wrapping long cells but not links", () => {
    const lines = renderTable(results).split("\n");
    expect(lines[0]).toMatch(/^id +statement +result +detail +explorer link$/);
    expect(lines[2]).toMatch(/^one .* PASS .* https:\/\/e\/1$/);
    expect(lines.at(-1)).toMatch(/^two +Short\. +FAIL +expected a +-$/);
    expect(lines.join("").match(/x/g)!.length).toBeGreaterThanOrEqual(90);
    expect(Math.max(...lines.map((l) => l.length))).toBeLessThan(120);
  });

  it("counts passes and names failures", () => {
    expect(summarize(results)).toBe("1 of 2 claims passed. Failed: two");
    expect(summarize(results.slice(0, 1))).toBe("1 of 1 claims passed");
  });
});
