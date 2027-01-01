// @vitest-environment node
import { Keypair, nativeToScVal } from "@stellar/stellar-sdk";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { decide, type KeeperInput } from "@/lib/potosi/keeper";
import { decodeHelperAction, type HelperAction } from "@/lib/potosi/soroban/helper-actions";
import { readRun, type WorkflowRun } from "@/scripts/lib/github-issue";
import { accountsOf, failures, failureSummary, HELPER_IDENTITY, helperAddress, ROUND_LIMIT_MS, roundFile, runRound, standingOf, summaryOf, type Grant, type RoundPorts } from "@/scripts/lib/helper";
import { actionOf, firstDuring, OWNER, recordProblems, runId, runProblems, type HelperContext, type HelperRecord } from "@/scripts/lib/helper-record";
import type { CheckRecord } from "@/scripts/lib/keeper";
import { soundCall, type RecordedTx } from "@/scripts/lib/ledger-record";

const ONE = 10_000_000n;
/** Some second of a day in December 2026. */
const NOW = 1_798_118_864;
const HELPER = Keypair.random().publicKey();
const person = () => Keypair.random().publicKey();
const grant = (agent = HELPER, expiresAt = NOW + 3_600): Grant => ({ agent, limits: { expiresAt } });

/** A debt at 97% of the limit, with bonds and PTSI to act with. */
const INPUT: KeeperInput = {
  ...{ collateral: 1_000n * ONE, debt: 873n * ONE, price: ONE, ltvBps: 9_000, freeBonds: 300n * ONE, allowance: 500n * ONE, ptsi: 873n * ONE },
  ...{ canAddBonds: true, maxPerOp: 200n * ONE, leftToAdd: 200n * ONE, leftToRepay: 200n * ONE, now: NOW, expiresAt: NOW + 3_600 },
};

function checked(user: string, input = INPUT): CheckRecord {
  const decision = decide(input);
  return { time: new Date(NOW * 1000).toISOString(), user, helper: HELPER, input, decision, hash: decision.action ? "ab".repeat(32) : null, error: null };
}

function round(grants: Record<string, Grant | null | Error>, check: RoundPorts["check"] = checked, clock: () => number = () => NOW * 1000) {
  const log = vi.fn();
  const asked: string[] = [];
  const ports: RoundPorts = {
    agentOf: async (user) => {
      const found = grants[user];
      if (found instanceof Error) throw found;
      return found;
    },
    check: (user) => {
      asked.push(user);
      return check(user);
    },
    ...{ clock, log },
  };
  const done = runRound(ports, { helper: HELPER, vault: "C", accounts: Object.keys(grants), now: NOW, gap: false });
  return done.then((result) => ({ result, asked, log }));
}

describe("whom a round looks after", () => {
  it("is whoever named this helper, until the last second it can act in", () => {
    expect(standingOf(grant(), HELPER, NOW)).toBe("served");
    expect(standingOf(grant(HELPER, NOW), HELPER, NOW)).toBe("served");
    expect(standingOf(grant(HELPER, NOW - 1), HELPER, NOW)).toBe("expired");
    expect(standingOf(grant(person()), HELPER, NOW)).toBe("another");
    expect(standingOf(null, HELPER, NOW)).toBe("nobody");
  });

  it("checks those and nobody else, once each", async () => {
    const [named, unnamed, expired, other] = [person(), person(), person(), person()];
    const { result, asked, log } = await round({ [unnamed]: null, [other]: grant(person()), [named]: grant(), [expired]: grant(HELPER, NOW - 1) });
    expect(asked).toEqual([named]);
    expect(result.accounts).toEqual({ total: 4, served: 1, nobody: 1, another: 1, expired: 1, unread: 0 });
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.parse(log.mock.calls[0][0] as string)).toMatchObject({ user: named, decision: "topup", inputs: { debt: "873" }, hash: "ab".repeat(32), error: null });
  });

  it("keeps a user whose position is frozen: paying back still works there", async () => {
    const frozen = person();
    const { result } = await round({ [frozen]: grant() }, (user) => checked(user, { ...INPUT, canAddBonds: false }));
    expect(result.checks[0].decision).toMatchObject({ action: { kind: "repay" }, reason: expect.stringContaining("while frozen") });
  });

  it("takes every account of the events once, the first to use the vault first", () => {
    expect(accountsOf([{ account: "B" }, { account: "A" }, { account: "B" }])).toEqual(["B", "A"]);
  });
});

describe("when something fails", () => {
  it("goes on with the others after a user whose grant, check or transaction failed", async () => {
    const [unread, thrown, refused, fine] = [person(), person(), person(), person()];
    const { result, asked } = await round({ [unread]: new Error("no answer"), [thrown]: grant(), [refused]: grant(), [fine]: grant() }, (user) => {
      if (user === thrown) throw new Error("broken");
      return user === refused ? { ...checked(user), error: "Error(Contract, #1) (agent_topup)" } : checked(user);
    });
    expect(asked).toEqual([thrown, refused, fine]);
    expect(result.accounts).toMatchObject({ served: 3, unread: 1 });
    expect(failures(result).map(({ user }) => user)).toEqual([unread, thrown, refused]);
    expect(result.checks.at(-1)).toMatchObject({ user: fine, error: null });
    expect(result.checks[1]).toMatchObject({ hash: null, error: "broken", decision: { action: null } });
  });

  it("asks a few at a time, and once more about an account that gave no answer", async () => {
    const people = Array.from({ length: 30 }, person);
    const tries = new Map<string, number>();
    let open = 0;
    let most = 0;
    const ports: RoundPorts = {
      agentOf: async (user) => {
        most = Math.max(most, (open += 1));
        await Promise.resolve();
        open -= 1;
        tries.set(user, (tries.get(user) ?? 0) + 1);
        if (user === people[3] && tries.get(user) === 1) throw new Error("no answer");
        if (user === people[7]) throw new Error("no answer");
        return null;
      },
      check: checked,
      log: () => {},
      clock: () => NOW * 1000,
    };
    const result = await runRound(ports, { helper: HELPER, vault: "C", accounts: people, now: NOW, gap: false });
    expect(most).toBeLessThanOrEqual(8);
    expect(tries.get(people[3])).toBe(2);
    expect(tries.get(people[7])).toBe(2);
    expect(result.accounts).toMatchObject({ total: 30, nobody: 29, unread: 1 });
  });

  it("starts no check after its time, and says who was left", async () => {
    const [first, second] = [person(), person()];
    let time = NOW * 1000;
    const { result, asked } = await round({ [first]: grant(), [second]: grant() }, (user) => {
      time += ROUND_LIMIT_MS + 1;
      return checked(user);
    }, () => time);
    expect(asked).toEqual([first]);
    expect(failures(result)).toMatchObject([{ user: second, error: expect.stringContaining("ran out of time") }]);
  });
});

describe("what is written about a round", () => {
  it("is a table with when it ran, what was sent and what failed", async () => {
    const [fine, bad] = [person(), person()];
    const { result } = await round({ [fine]: grant(), [bad]: new Error("a | b") });
    const text = summaryOf({ ...result, gap: true });
    expect(text).toContain(new Date(NOW * 1000).toISOString());
    expect(text).toContain("1 named this helper");
    expect(text).toContain("Some accounts may be missing");
    expect(text).toMatch(new RegExp(`\\| \`${fine}\` \\| topup [\\d.]+ \\| .* \\| \\[\`abababab…\`\\]`));
    expect(text).toContain("a \\| b");
    expect(JSON.parse(roundFile(result))).toMatchObject({ helper: HELPER, checks: [{ user: bad, decision: "none" }, { user: fine, decision: "topup" }] });
  });

  it("says so when there was nobody, and when it did not begin", async () => {
    const { result } = await round({ [person()]: null });
    expect(summaryOf(result)).toContain("nobody to look after, so nothing was sent");
    expect(failureSummary("no network", "2026-12-31T00:00:00Z")).toContain("nothing was sent:** no network");
  });
});

describe("the address in deployments/testnet.json", () => {
  const admin = person();

  it("may be missing, and is refused when it is no account or has another job", () => {
    expect(helperAddress({ accounts: { admin } })).toBeNull();
    expect(helperAddress({ accounts: { admin }, helper: { address: HELPER } })).toBe(HELPER);
    expect(() => helperAddress({ accounts: { admin }, helper: {} })).toThrow("not the address");
    expect(() => helperAddress({ accounts: { admin }, helper: { address: `${HELPER.slice(0, -1)}${HELPER.endsWith("A") ? "B" : "A"}` } })).toThrow("not the address");
    expect(() => helperAddress({ accounts: { admin }, helper: { address: admin } })).toThrow("a key of its own");
  });
});

describe("the vault's events of a helper", () => {
  const user = person();
  const reply = (name: string, data: Record<string, bigint>) => ({
    ...{ id: "1", txHash: "ab", ledgerClosedAt: "2026-12-31T00:00:00Z", value: nativeToScVal(data) },
    topic: [nativeToScVal(name, { type: "symbol" }), nativeToScVal(user, { type: "address" }), nativeToScVal(HELPER, { type: "address" })],
  });

  it("give what was done, for whom and what it left", () => {
    expect(decodeHelperAction(reply("agent_topped_up", { amount: 5n, collateral: 9n }))).toMatchObject({ kind: "topup", user, helper: HELPER, amount: 5n, left: 9n, time: 1_798_675_200 });
    expect(decodeHelperAction(reply("agent_repaid", { amount: 5n, debt: 0n }))).toMatchObject({ kind: "repay", amount: 5n, left: 0n });
  });

  it("are the only ones read", () => {
    expect(decodeHelperAction(reply("agent_revoked", {}))).toBeNull();
    expect(decodeHelperAction(reply("agent_repaid", { amount: 5n }))).toBeNull();
  });
});

/** Real testnet transactions of throwaway accounts. The run around them is invented here. */
const fixture = JSON.parse(readFileSync("tests/unit/helper.fixture.json", "utf8")) as {
  vault: string;
  helper: string;
  users: Record<"topup" | "repay", string>;
  transactions: Record<"topup" | "repay", RecordedTx>;
};
const repository = "https://github.com/aleregex/potosi";
const at = (seconds: number) => new Date(seconds * 1000).toISOString();
const run: WorkflowRun = {
  ...{ url: `${repository}/actions/runs/123`, path: ".github/workflows/helper.yml", event: "schedule", attempt: 1, status: "completed" },
  ...{ startedAt: at(fixture.transactions.topup.closedAt - 60), updatedAt: at(fixture.transactions.topup.closedAt + 5) },
};
const context: HelperContext = { vault: fixture.vault, helper: fixture.helper, repository, ours: new Set<string>() };
const record = (kind: "topup" | "repay" = "topup"): HelperRecord => ({
  ...{ about: "a test", network: "testnet", recordedAt: at(NOW), helper: fixture.helper, user: fixture.users[kind], whose: "somebody, a friend", run },
  ...actionOf(soundCall(fixture.transactions[kind]), fixture.vault, fixture.helper)!,
  transaction: fixture.transactions[kind],
});

describe("the record of the first scheduled action", () => {
  const changed = (change: (copy: HelperRecord) => void, where = context) => {
    const copy = structuredClone(record());
    change(copy);
    return recordProblems(copy, where).join("; ");
  };

  it("holds when the transaction, the helper and the run agree", () => {
    expect(changed(() => {})).toBe("");
    expect(record().did).toEqual({ kind: "topup", amount: "141176366", left: "1141176366" });
    expect(record("repay").did).toEqual({ kind: "repay", amount: "117181565", left: "830036704" });
  });

  it("is refused with anything changed", () => {
    expect(changed((r) => (r.did.amount = "1"))).toContain("did.amount is 1");
    expect(changed((r) => (r.did.left = "1"))).toContain("did.left is 1");
    expect(changed((r) => (r.user = person()))).toContain("not for");
    expect(changed((r) => (r.helper = person()))).toContain("records");
    expect(changed((r) => (r.whose = " "))).toContain("whose account");
    expect(changed((r) => (r.transaction.resultMetaXdr = fixture.transactions.repay.resultMetaXdr))).toContain("hashed from");
    expect(changed((r) => (r.transaction = fixture.transactions.repay))).toContain("while the run was going");
    expect(changed(() => {}, { ...context, helper: null })).toContain("no hosted helper");
    expect(changed(() => {}, { ...context, vault: "C" })).toContain("no top-up or repayment");
  });

  it("counts an account of the project as the owner's", () => {
    const ours = { ...context, ours: new Set([fixture.users.topup]) };
    expect(changed(() => {}, ours)).toContain("one of the project's own accounts");
    expect(changed((r) => (r.whose = OWNER), ours)).toBe("");
  });

  it("takes only a run that the schedule started, that nobody repeated and that has ended", () => {
    expect(runProblems(run, repository)).toEqual([]);
    expect(runProblems({ ...run, event: "workflow_dispatch" }, repository).join()).toContain("not by the schedule");
    expect(runProblems({ ...run, attempt: 2 }, repository).join()).toContain("by hand");
    expect(runProblems({ ...run, path: ".github/workflows/reporter.yml" }, repository).join()).toContain("not of");
    expect(runProblems({ ...run, status: "in_progress" }, repository).join()).toContain("not ended");
    expect(runProblems({ ...run, startedAt: "x" }, repository).join()).toContain("start and end");
    expect(runId(repository, run.url)).toBe("123");
    for (const url of [`${repository}/actions/runs/123/job/4`, "https://github.com/other/potosi/actions/runs/123"]) expect(runId(repository, url)).toBeNull();
  });

  it("is of the first action during the run, and says how many came before", () => {
    const action = (time: number) => ({ time }) as HelperAction;
    const { closedAt } = fixture.transactions.topup;
    const [early, first, second, late] = [closedAt - 500, closedAt, closedAt + 1, closedAt + 500].map(action);
    expect(firstDuring([early, first, second, late], run)).toEqual({ action: first, before: 1 });
    expect(firstDuring([early, late], run)).toBeNull();
  });
});

describe("a run as GitHub describes it", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is read from the public API, and is null when there is none", async () => {
    const { url: html_url, path, event, attempt: run_attempt, status, startedAt: run_started_at, updatedAt: updated_at } = run;
    const fetched = vi.fn(async () => new Response(JSON.stringify({ html_url, path, event, run_attempt, status, run_started_at, updated_at })));
    vi.stubGlobal("fetch", fetched);
    await expect(readRun(repository, "123")).resolves.toEqual(run);
    expect(fetched).toHaveBeenCalledWith("https://api.github.com/repos/aleregex/potosi/actions/runs/123", expect.anything());
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
    await expect(readRun(repository, "123")).resolves.toBeNull();
  });
});

describe("the workflow", () => {
  const read = (name: string) => readFileSync(`.github/workflows/${name}.yml`, "utf8");
  const helper = read("helper");
  const uses = (text: string) => [...text.matchAll(/uses: (\S+)/g)].map(([, action]) => action);

  it("uses the actions of the price reporter, and one more to keep the round", () => {
    const known = uses(read("reporter"));
    expect(uses(helper).filter((action) => !known.includes(action))).toEqual(["actions/upload-artifact@v7"]);
  });

  it("hands the key to the step that looks for it and the one that loads it, never to the round", () => {
    const steps = helper.split(/^ {6}- /m).slice(1);
    expect(steps.filter((step) => step.includes("secrets.POTOSI_HELPER_SECRET")).map((step) => /name: (.*)/.exec(step)?.[1])).toEqual(["Check that the key and the address are set", "Load the identity"]);
    expect(helper).toContain(`stellar keys add ${HELPER_IDENTITY} --secret-key`);
    expect(helper).not.toMatch(/: write/);
    // docs/agent.md tells how to read from this step when the helper last looked.
    expect(helper).toContain("- name: One round\n");
  });
});
