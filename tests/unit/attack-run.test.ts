// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  exitCodeOf,
  isSilent,
  markdown,
  reportAttack,
  stoppedBy,
  verdict,
  type BreakItReport,
  type KeeperReport,
  type ReportedAttack,
} from "../../scripts/lib/attack-run.ts";

const HASH = "ab".repeat(32);
const VAULT = "CVAULT";
const NO_ANSWER = "stellar contract invoke failed:\nerror: error sending request for url (https://soroban-testnet.stellar.org/)";

const refused = (id: ReportedAttack["id"]): ReportedAttack => ({
  id,
  status: "rejected",
  detail: "as expected",
  steps: [
    { label: "setup", kind: "tx", hash: HASH },
    { label: "get one unit above the limit", kind: "simulation", errorCode: 4, errorName: "AboveLimit" },
  ],
});
const skipped = (id: ReportedAttack["id"]): ReportedAttack => ({ id, status: "skipped", detail: "needs the issuer identity", steps: [] });
/** What `attack()` of scripts/break-it.ts makes of failed checks and of an error that cut it short. */
const attacked = (id: ReportedAttack["id"], wrong: string[], thrown: string | null) =>
  reportAttack({ id, status: "failed", detail: [...wrong, ...(thrown ? [thrown.split("\n")[0]] : [])].join("; "), steps: [] }, wrong, thrown);

const breakIt = (change: Partial<BreakItReport> = {}): BreakItReport => ({
  time: "2027-01-01T00:37:00.000Z",
  vault: VAULT,
  attacks: [refused("over-mint"), skipped("lying-oracle"), skipped("frozen-collateral"), refused("thieving-agent"), refused("weekend")],
  clean: true,
  stopped: null,
  ...change,
});

const check = { title: "first check", decision: "topup 141.17", reason: "close", hash: HASH, error: null, unanswered: false };
const keeper = (change: Partial<KeeperReport> = {}): KeeperReport => ({
  time: "2027-01-01T00:40:00.000Z",
  vault: VAULT,
  checks: [check, check, check],
  failures: [],
  steps: [],
  stopped: null,
  ...change,
});

const withAttack = (attack: ReportedAttack) =>
  breakIt({ attacks: breakIt().attacks.map((other) => (other.id === attack.id ? attack : other)) });

describe("what counts as testnet not answering", () => {
  it.each([
    NO_ANSWER,
    "error: client error (Connect)",
    "stellar contract invoke did not finish (is testnet answering?): spawnSync stellar ETIMEDOUT",
    "testnet Horizon did not answer: fetch failed",
    "testnet Horizon answered 503",
    "error: transaction submission timeout",
    "error: Request rejected 429",
    "preflight queue full; retry later",
    "error: transaction submission failed: TxInsufficientFee",
  ])("%s", (message) => expect(isSilent(message)).toBe(true));

  it.each([
    "error: transaction simulation failed: HostError: Error(Contract, #4)",
    "mint one unit above the limit: expected error 4, got success",
    "testnet Horizon answered 400",
    "stellar keys public-key did not finish (is testnet answering?): spawnSync stellar ENOENT",
    "the funding account G is not in docs/evidence/our-accounts.json: write it there first",
    "the price contract gives no mint price",
  ])("an answer: %s", (message) => expect(isSilent(message)).toBe(false));
});

describe("what is kept of an error that stopped a script", () => {
  it("is what was run and the CLI's own error", () => {
    const stopped = stoppedBy(new Error("mint by a failed:\nSimulating\nerror: transaction submission failed: TxInsufficientFee"));
    expect(stopped).toEqual({ message: "mint by a failed: error: transaction submission failed: TxInsufficientFee", unanswered: true });
  });
});

describe("how a scheduled run ends", () => {
  it("passes when the three attacks were refused and the demo did its part", () => {
    const found = verdict(breakIt(), keeper());
    expect(found).toEqual({ outcome: "passed", failed: [], unanswered: [] });
    expect(exitCodeOf(found)).toBe(0);
  });

  it("fails when an attack that must be refused goes through", () => {
    const through = attacked("over-mint", ["mint one unit above the limit: expected error 4, got success"], null);
    const found = verdict(withAttack(through), keeper());
    expect(found.outcome).toBe("failed");
    expect(exitCodeOf(found)).toBe(1);
  });

  it("still fails when testnet stops answering after an attack went through", () => {
    const through = attacked("thieving-agent", ["the transaction succeeded"], NO_ANSWER);
    expect(exitCodeOf(verdict(withAttack(through), keeper()))).toBe(1);
  });

  it("does not fail when testnet does not answer an attack", () => {
    const found = verdict(withAttack(attacked("weekend", [], NO_ANSWER)), keeper());
    expect(found.outcome).toBe("unanswered");
    expect(exitCodeOf(found)).toBe(0);
  });

  it("does not fail when testnet answers neither script at all", () => {
    const stopped = stoppedBy(new Error(NO_ANSWER));
    const found = verdict(breakIt({ attacks: [], stopped }), keeper({ checks: [], stopped }));
    expect(found.outcome).toBe("unanswered");
    expect(exitCodeOf(found)).toBe(0);
  });

  it("fails when a script stopped for a reason of ours, or wrote nothing", () => {
    const stopped = stoppedBy(new Error("the price contract gives no mint price"));
    expect(verdict(breakIt({ attacks: [], stopped }), keeper()).outcome).toBe("failed");
    expect(verdict(null, keeper()).outcome).toBe("failed");
    expect(verdict(breakIt(), null).outcome).toBe("failed");
  });

  it("fails when a scheduled attack did not run or the contracts were not left clean", () => {
    expect(verdict(withAttack(skipped("weekend")), keeper()).failed).toEqual(["weekend was not run"]);
    expect(verdict(breakIt({ attacks: [refused("over-mint")] }), keeper()).outcome).toBe("failed");
    expect(verdict(breakIt({ clean: false }), keeper()).outcome).toBe("failed");
    expect(verdict(breakIt({ clean: null }), keeper()).outcome).toBe("failed");
  });

  it("fails when the demo does not end as docs/agent.md says, unless a check got no answer", () => {
    const failures = ["the second check did not leave things as they were"];
    expect(exitCodeOf(verdict(breakIt(), keeper({ failures })))).toBe(1);
    const silent = { ...check, hash: null, error: "error sending request", unanswered: true };
    const found = verdict(breakIt(), keeper({ failures, checks: [silent, check, check] }));
    expect(found.outcome).toBe("unanswered");
    expect(verdict(breakIt(), keeper({ checks: [] })).outcome).toBe("failed");
  });
});

describe("the job summary", () => {
  it("gives the time, the vault, each attack, the error that refused it and a link per transaction", () => {
    const text = markdown("2027-01-01T00:45:00.000Z", breakIt(), keeper());
    expect(text).toContain("2027-01-01T00:45:00.000Z");
    expect(text).toContain(`vault \`${VAULT}\``);
    expect(text).toContain("### over-mint: refused, as expected");
    expect(text).toContain("refused in simulation, AboveLimit (4)");
    expect(text).toContain(`https://stellar.expert/explorer/testnet/tx/${HASH}`);
    expect(text).toContain("### lying-oracle: not run");
  });

  it("says that testnet did not answer", () => {
    const text = markdown("now", withAttack(attacked("weekend", [], NO_ANSWER)), keeper());
    expect(text).toContain("Testnet did not answer");
    expect(text).toContain("### weekend: no answer from testnet");
  });
});

describe("scripts/attack-run-summary.ts", () => {
  const dir = mkdtempSync(join(tmpdir(), "potosi-attack-run-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  function end(name: string, report: BreakItReport) {
    const [attacks, helper, out, summary] = ["break-it", "keeper", "out", "summary"].map((part) => join(dir, `${name}-${part}`));
    writeFileSync(attacks, JSON.stringify(report));
    writeFileSync(helper, JSON.stringify(keeper()));
    const run = spawnSync(process.execPath, ["scripts/attack-run-summary.ts", "--break-it", attacks, "--keeper", helper, "--out", out], {
      env: { ...process.env, GITHUB_STEP_SUMMARY: summary },
      encoding: "utf8",
    });
    return { status: run.status, stdout: run.stdout, summary: readFileSync(summary, "utf8"), out: JSON.parse(readFileSync(out, "utf8")) };
  }

  it("exits 1 for an attack made to pass on purpose", () => {
    const run = end("through", withAttack(attacked("over-mint", ["expected error 4, got success"], null)));
    expect(run.status).toBe(1);
    expect(run.stdout).toContain("::error::");
    expect(run.summary).toContain("### over-mint: FAILED");
    expect(run.out.outcome).toBe("failed");
  });

  it("exits 0 with a notice when testnet did not answer", () => {
    const run = end("silent", breakIt({ attacks: [], clean: null, stopped: stoppedBy(new Error(NO_ANSWER)) }));
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("::notice::Testnet did not answer");
    expect(run.out.outcome).toBe("unanswered");
  });
});
