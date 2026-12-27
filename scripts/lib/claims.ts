/**
 * The logic of `pnpm proof`: reading docs/claims.json, deciding whether each
 * claim holds and printing the result. Nothing here touches the network or the
 * file system; scripts/proof.ts supplies a `Probe` that does.
 */

export const OPERATORS = ["equals", "atLeast", "atMost", "oneOf"] as const;
export type Operator = (typeof OPERATORS)[number];

interface Base {
  id: string;
  statement: string;
}

export interface TxClaim extends Base {
  kind: "tx";
  hash: string;
  successful: boolean;
}

export interface WasmClaim extends Base {
  kind: "wasm";
  contractId: string;
  sha256: string;
}

export interface ViewClaim extends Base {
  kind: "view";
  contractId: string;
  function: string;
  args: Record<string, string>;
  /** Name of a field of the result to compare, when the result is an object. */
  field?: string;
  operator: Operator;
  expected: unknown;
}

export interface CommandClaim extends Base {
  kind: "command";
  /** Program and arguments. No shell is involved. */
  command: string[];
  timeoutSecs: number;
}

export type Claim = TxClaim | WasmClaim | ViewClaim | CommandClaim;

export interface ClaimsFile {
  /** Public key that read-only calls are simulated from. It never signs. */
  sourceAccount: string;
  claims: Claim[];
}

/** What a probe saw. A probe that gets no answer throws `NoAnswer`. */
export type Observation =
  | { kind: "tx"; found: false }
  | { kind: "tx"; found: true; successful: boolean }
  | { kind: "wasm"; sha256: string }
  | { kind: "view"; value: unknown }
  | { kind: "command"; exitCode: number | null; timedOut: boolean; output: string };

export type Probe = (claim: Claim) => Promise<Observation>;

export type Service = "horizon" | "rpc";

/** The network did not answer. Worth one retry; never a pass. */
export class NoAnswer extends Error {}

export interface Result {
  id: string;
  statement: string;
  result: "PASS" | "FAIL";
  detail: string;
  link: string;
}

// ---- Parsing ----

const HASH = /^[0-9a-f]{64}$/;
const CONTRACT_ID = /^C[A-Z2-7]{55}$/;
const ACCOUNT_ID = /^G[A-Z2-7]{55}$/;
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const INTEGER = /^-?\d+$/;

const FIELDS: Record<Claim["kind"], string[]> = {
  tx: ["hash", "successful"],
  wasm: ["contractId", "sha256"],
  view: ["contractId", "function", "args", "field", ...OPERATORS],
  command: ["command", "timeoutSecs"],
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

/** A whole number as a BigInt, or null. JSON numbers past 2^53 are refused. */
function toInteger(value: unknown): bigint | null {
  if (typeof value === "number") return Number.isSafeInteger(value) ? BigInt(value) : null;
  if (typeof value === "string" && INTEGER.test(value)) return BigInt(value);
  return null;
}

function parseClaim(raw: unknown, position: number): Claim {
  const name = isObject(raw) && isText(raw.id) ? `claim "${raw.id}"` : `claim #${position}`;
  function fail(reason: string): never {
    throw new Error(`${name}: ${reason}`);
  }
  function need(condition: boolean, reason: string): void {
    if (!condition) fail(reason);
  }

  if (!isObject(raw)) fail("must be an object");
  const { id, statement, kind } = raw;
  need(isText(id), '"id" must be a non-empty string');
  need(isText(statement), '"statement" must be a non-empty string');
  if (kind !== "tx" && kind !== "wasm" && kind !== "view" && kind !== "command") {
    fail('"kind" must be tx, wasm, view or command');
  }
  const known = ["id", "statement", "kind", ...FIELDS[kind]];
  const unknown = Object.keys(raw).find((key) => !known.includes(key));
  need(unknown === undefined, `unknown field "${unknown}" for kind "${kind}"`);
  const base = { id: id as string, statement: statement as string };

  if (kind === "tx") {
    const { hash, successful } = raw;
    need(typeof hash === "string" && HASH.test(hash), '"hash" must be 64 lowercase hex digits');
    need(typeof successful === "boolean", '"successful" must be true or false');
    return { ...base, kind, hash: hash as string, successful: successful as boolean };
  }

  if (kind === "command") {
    const { command, timeoutSecs } = raw;
    need(
      Array.isArray(command) && command.length > 0 && command.every(isText),
      '"command" must be a non-empty list of strings',
    );
    need(
      typeof timeoutSecs === "number" && timeoutSecs > 0 && timeoutSecs <= 600,
      '"timeoutSecs" must be a number above 0 and at most 600',
    );
    return { ...base, kind, command: command as string[], timeoutSecs: timeoutSecs as number };
  }

  const { contractId } = raw;
  need(
    typeof contractId === "string" && CONTRACT_ID.test(contractId),
    '"contractId" must be a contract ID (C…)',
  );

  if (kind === "wasm") {
    const { sha256 } = raw;
    need(typeof sha256 === "string" && HASH.test(sha256), '"sha256" must be 64 lowercase hex digits');
    return { ...base, kind, contractId: contractId as string, sha256: sha256 as string };
  }

  const { field, args = {} } = raw;
  need(typeof raw.function === "string" && NAME.test(raw.function), '"function" must be a name');
  need(
    isObject(args) && Object.entries(args).every(([k, v]) => NAME.test(k) && typeof v === "string"),
    '"args" must map argument names to strings',
  );
  need(field === undefined || isText(field), '"field" must be a non-empty string');

  const operators = OPERATORS.filter((operator) => operator in raw);
  need(operators.length === 1, `needs exactly one of ${OPERATORS.join(", ")}`);
  const operator = operators[0];
  const expected = raw[operator];
  if (operator === "atLeast" || operator === "atMost") {
    need(toInteger(expected) !== null, `"${operator}" must be a whole number`);
  }
  if (operator === "oneOf") {
    need(Array.isArray(expected) && expected.length > 0, '"oneOf" must be a non-empty list');
  }

  return {
    ...base,
    kind,
    contractId: contractId as string,
    function: raw.function as string,
    args: args as Record<string, string>,
    ...(field === undefined ? {} : { field: field as string }),
    operator,
    expected,
  };
}

/** Reads the claims file. Throws an error that names the offending claim. */
export function parseClaims(text: string): ClaimsFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new Error(`not valid JSON: ${(error as Error).message}`);
  }
  if (!isObject(data) || !Array.isArray(data.claims) || data.claims.length === 0) {
    throw new Error('expected an object with a non-empty "claims" list');
  }
  const { sourceAccount } = data;
  if (typeof sourceAccount !== "string" || !ACCOUNT_ID.test(sourceAccount)) {
    throw new Error('"sourceAccount" must be a public key (G…)');
  }
  const claims = data.claims.map((raw, index) => parseClaim(raw, index + 1));
  const seen = new Set<string>();
  for (const { id } of claims) {
    if (seen.has(id)) throw new Error(`claim "${id}": duplicate id`);
    seen.add(id);
  }
  return { sourceAccount, claims };
}

// ---- Verdicts ----

/** JSON equality: same types, same values, object keys in any order. */
function same(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => same(item, b[index]));
  }
  if (isObject(a) && isObject(b)) {
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every((key) => Object.hasOwn(b, key) && same(a[key], b[key]))
    );
  }
  return a === b;
}

export function compare(operator: Operator, expected: unknown, found: unknown): boolean {
  if (operator === "equals") return same(expected, found);
  if (operator === "oneOf") {
    return (expected as unknown[]).some((option) => same(option, found));
  }
  // The CLI prints large integers as strings, so both sides become BigInt.
  const bound = toInteger(expected);
  const value = toInteger(found);
  if (bound === null || value === null) return false;
  return operator === "atLeast" ? value >= bound : value <= bound;
}

const LABELS: Record<Operator, string> = {
  equals: "equal to",
  atLeast: "at least",
  atMost: "at most",
  oneOf: "one of",
};

export function judge(claim: Claim, seen: Observation): { pass: boolean; detail: string } {
  if (claim.kind === "tx" && seen.kind === "tx") {
    const expected = `successful=${claim.successful}`;
    if (!seen.found) {
      return { pass: false, detail: `expected ${expected}; testnet has no such transaction` };
    }
    const pass = seen.successful === claim.successful;
    return {
      pass,
      detail: pass ? `successful=${seen.successful}` : `expected ${expected}, found successful=${seen.successful}`,
    };
  }
  if (claim.kind === "wasm" && seen.kind === "wasm") {
    const pass = seen.sha256 === claim.sha256;
    return {
      pass,
      detail: pass
        ? `Wasm ${seen.sha256.slice(0, 12)}…`
        : `expected Wasm ${claim.sha256}, found ${seen.sha256}`,
    };
  }
  if (claim.kind === "view" && seen.kind === "view") {
    let found = seen.value;
    if (claim.field !== undefined) {
      found = isObject(found) ? found[claim.field] : undefined;
    }
    const pass = compare(claim.operator, claim.expected, found);
    const name = claim.field === undefined ? claim.function : `${claim.function}.${claim.field}`;
    const shown = JSON.stringify(found) ?? "nothing";
    const wanted = `${LABELS[claim.operator]} ${JSON.stringify(claim.expected)}`;
    // A long value that matched is cut short; a mismatch is always shown whole.
    const brief = shown.length > 60 ? `${shown.slice(0, 57)}...` : shown;
    return {
      pass,
      detail: pass ? `${name} = ${brief}` : `${name}: expected ${wanted}, found ${shown}`,
    };
  }
  if (claim.kind === "command" && seen.kind === "command") {
    if (seen.timedOut) {
      return { pass: false, detail: `still running after ${claim.timeoutSecs} s; stopped` };
    }
    const pass = seen.exitCode === 0;
    const last = seen.output.trim().split("\n").at(-1) ?? "";
    return {
      pass,
      detail: pass ? "exit 0" : `expected exit 0, found exit ${seen.exitCode}: ${last}`,
    };
  }
  return { pass: false, detail: `the check returned a ${seen.kind} answer for a ${claim.kind} claim` };
}

export function explorerLink(claim: Claim): string {
  const root = "https://stellar.expert/explorer/testnet";
  if (claim.kind === "tx") return `${root}/tx/${claim.hash}`;
  if (claim.kind === "command") return "-";
  return `${root}/contract/${claim.contractId}`;
}

// ---- Checking ----

export function serviceOf(claim: Claim): Service | null {
  if (claim.kind === "command") return null;
  return claim.kind === "tx" ? "horizon" : "rpc";
}

const ATTEMPTS = 2;

/**
 * Checks every claim, several at a time, and returns results in file order.
 * A claim gets one retry when the network does not answer. Once a service has
 * failed that way without ever answering, its remaining claims fail at once,
 * so an outage does not cost two timeouts per claim.
 */
export async function checkClaims(
  claims: Claim[],
  probe: Probe,
  concurrency = 6,
): Promise<Result[]> {
  const answered = new Set<Service>();
  const down = new Map<Service, string>();

  async function check(claim: Claim): Promise<Result> {
    const row = (pass: boolean, detail: string): Result => ({
      id: claim.id,
      statement: claim.statement,
      result: pass ? "PASS" : "FAIL",
      detail,
      link: explorerLink(claim),
    });
    const service = serviceOf(claim);
    const outage = service && !answered.has(service) ? down.get(service) : undefined;
    if (outage !== undefined) return row(false, outage);

    for (let attempt = 1; ; attempt++) {
      try {
        const seen = await probe(claim);
        if (service) answered.add(service);
        const { pass, detail } = judge(claim, seen);
        return row(pass, detail);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        if (!(error instanceof NoAnswer)) {
          if (service) answered.add(service);
          return row(false, `could not check: ${reason}`);
        }
        if (attempt < ATTEMPTS) continue;
        const detail = `the network did not answer (testnet ${service}, ${ATTEMPTS} attempts): ${reason}`;
        if (service) down.set(service, detail);
        return row(false, detail);
      }
    }
  }

  const results = new Array<Result>(claims.length);
  let next = 0;
  async function worker(): Promise<void> {
    while (next < claims.length) {
      const index = next++;
      results[index] = await check(claims[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, claims.length) }, worker));
  return results;
}

// ---- Output ----

/** Breaks text into lines of at most `width` characters. */
function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (let word of text.split(/\s+/).filter(Boolean)) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = "";
    }
    while (word.length > width) {
      lines.push(word.slice(0, width));
      word = word.slice(width);
    }
    line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines.length > 0 ? lines : [""];
}

/** A plain-text table. Cells wrap; the link, in the last column, never does. */
export function renderTable(results: Result[]): string {
  const idWidth = Math.max(2, ...results.map((r) => r.id.length));
  const widths = [idWidth, 40, 6, 40];
  const line = (cells: string[], last: string) =>
    [...cells.map((cell, i) => cell.padEnd(widths[i])), last].join("  ").trimEnd();

  const out = [
    line(["id", "statement", "result", "detail"], "explorer link"),
    line(widths.map((w) => "-".repeat(w)), "-".repeat(13)),
  ];
  for (const r of results) {
    const columns = [r.id, r.statement, r.result, r.detail].map((c, i) => wrap(c, widths[i]));
    const height = Math.max(...columns.map((column) => column.length));
    for (let i = 0; i < height; i++) {
      out.push(line(columns.map((column) => column[i] ?? ""), i === 0 ? r.link : ""));
    }
  }
  return out.join("\n");
}

export function summarize(results: Result[]): string {
  const passed = results.filter((r) => r.result === "PASS").length;
  const failed = results.filter((r) => r.result === "FAIL").map((r) => r.id);
  const count = `${passed} of ${results.length} claims passed`;
  return failed.length === 0 ? count : `${count}. Failed: ${failed.join(", ")}`;
}

// ---- Recorded answers ----

/** What `pnpm proof --record` keeps of the last look at one claim. */
export interface Answer {
  at: string;
  /** The claim without its id and words, as it was when it was checked. */
  asked: unknown;
  result: Result["result"];
  detail: string;
  /** Absent when there was no answer to observe. */
  seen?: Observation;
}

export type Answers = Record<string, Answer>;

const askedOf = (claim: Claim): unknown =>
  Object.fromEntries(Object.entries(claim).filter(([name]) => name !== "id" && name !== "statement"));

export function answerTo(claim: Claim, { result, detail }: Result, seen: Observation | undefined, at: string): Answer {
  // A program's whole output is not evidence of anything else, and may name local paths.
  const kept = seen?.kind === "command" ? { ...seen, output: seen.output.trim().split("\n").at(-1) ?? "" } : seen;
  return { at, asked: askedOf(claim), result, detail, ...(kept === undefined ? {} : { seen: kept }) };
}

/**
 * What is wrong with the recorded answers: a claim without one, a claim that
 * changed since, or an answer that does not support the claim. The verdict is
 * worked out again from what was seen, not read from the record.
 */
export function answerProblems(claims: Claim[], answers: Answers): string[] {
  const known = new Set(claims.map(({ id }) => id));
  const left = Object.keys(answers).filter((id) => !known.has(id)).map((id) => `${id}: an answer to no claim`);
  return claims
    .flatMap((claim) => {
      const answer = Object.hasOwn(answers, claim.id) ? answers[claim.id] : undefined;
      if (answer === undefined) return [`${claim.id}: no recorded answer`];
      if (Number.isNaN(Date.parse(answer.at))) return [`${claim.id}: its answer has no date`];
      // Through JSON, as the record went.
      if (!same(JSON.parse(JSON.stringify(askedOf(claim))), answer.asked)) return [`${claim.id}: the claim changed after it was recorded`];
      const { pass, detail } = answer.seen === undefined ? { pass: false, detail: answer.detail } : judge(claim, answer.seen);
      if (pass && answer.result === "PASS") return [];
      return [`${claim.id} did not hold when it was last checked, on ${answer.at.slice(0, 10)}: ${detail}`];
    })
    .concat(left);
}
