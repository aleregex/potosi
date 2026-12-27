// @vitest-environment node
import { nativeToScVal } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import testersFile from "@/docs/evidence/testers.json";
import { eventOfReply, madeACompleteLoan, recordProblems, recount } from "@/scripts/lib/judge-accounts";
import { ACCOUNT_EVENTS, countAccounts, mergeEvents, parseTesters, whose, type AccountsRecord, type Tester, type VaultEvent } from "./accounts";
import { decodeVaultEvent } from "./soroban/account-events";

const OURS = "GCHRG75FPZY4U7SJABNFAY5G2GHD3ECH7MIN7BZJXKLNPMR3BOES7GZA";
const UNKNOWN = "GA6ZN5UFMQZLETN7DF5PUBMVGGRYC2CQ5LITP4RQCCOXU7DE4CZ6UBTK";
const NAMED = "GC6FJ2F6WKP3E4AWU5EEJYIJ5VOSMAEDBOUJFKXPQCLJVQA2NW4VAZOG";
const PASSKEY = "CAHKIPKKND3FAHTXVU7YII23ASGWAK5TXG53B35UO4ZMEJT3N2GZFMIT";

const NOW = 2_000_000_000;
const DAY = 86_400;

let next = 0;
function event(name: string, account: string, ago = 60, debt: string | null = null): VaultEvent {
  next += 1;
  const id = String(next).padStart(6, "0");
  return { id, name, account, debt, time: NOW - ago, hash: id.padStart(64, "a") };
}

/** A whole loan of one account. */
const loan = (account: string, ago = 60) => [event("deposited", account, ago), event("minted", account, ago), event("repaid", account, ago, "0"), event("withdrawn", account, ago)];

const tester: Tester = { name: "A fixture", said: "Words of a fixture.", date: "2027-01-01", account: NAMED, agreedToBeNamed: true };
const ours = new Set([OURS]);
const named = new Set([NAMED]);

describe("whose an account is", () => {
  it("is ours when it is on our list, even if somebody is named with it", () => {
    expect(whose(OURS, ours, named)).toBe("ours");
    expect(whose(OURS, ours, new Set([OURS]))).toBe("ours");
  });

  it("is not ours only when a named person said it is theirs", () => {
    expect(whose(NAMED, ours, named)).toBe("notOurs");
  });

  it("is otherwise unknown, for a wallet or a passkey account alike", () => {
    expect(whose(UNKNOWN, ours, named)).toBe("cannotTell");
    expect(whose(PASSKEY, ours, named)).toBe("cannotTell");
  });
});

describe("the counts", () => {
  const events = [
    ...loan(UNKNOWN, 2 * DAY),
    ...loan(UNKNOWN),
    event("agent_topped_up", PASSKEY),
    event("paid", PASSKEY),
    event("repaid", PASSKEY, 60, "5"),
    event("sold", NAMED, 3 * DAY),
    ...loan(OURS),
  ];
  const counts = countAccounts(events, ours, named, NOW);

  it("put every account in exactly one of the three", () => {
    expect(counts).toMatchObject({ accounts: 4, ours: 1, cannotTell: 2, notOurs: 1 });
  });

  it("count accounts, and loans given back, in the last day and in total", () => {
    expect(counts.setAside).toEqual({ day: 2, total: 2 });
    expect(counts.gotDollars).toEqual({ day: 2, total: 2 });
    // Two loans of one account, one of them older than a day. A repayment that leaves a debt gives nothing back.
    expect(counts.gaveBack).toEqual({ day: 1, total: 2 });
  });

  it("are not raised by an account on our list", () => {
    const without = countAccounts(events.filter(({ account }) => account !== OURS), ours, named, NOW);
    for (const metric of ["setAside", "gotDollars", "gaveBack", "cannotTell", "notOurs"] as const) expect(counts[metric]).toEqual(without[metric]);
  });

  it("equal those counted apart, by the code of pnpm judge", () => {
    expect(recount(events, ours, [tester], NOW)).toEqual(counts);
  });

  it("do not count an event twice when the record and the network both have it", () => {
    expect(mergeEvents(events, events.slice(3))).toHaveLength(events.length);
  });
});

describe("an event of the network", () => {
  const reply = (name: string, data: Record<string, unknown>) => ({
    id: "0001",
    topic: [nativeToScVal(name, { type: "symbol" }), nativeToScVal(UNKNOWN, { type: "address" })],
    value: nativeToScVal(data),
    ledgerClosedAt: "2026-12-27T05:00:00Z",
    txHash: "a".repeat(64),
  });

  it.each([
    ["repaid", { amount: 5n, debt: 0n }, "0"],
    ["deposited", { amount: 5n, collateral: 5n }, null],
  ])("is read the same by the app and by pnpm judge: %s", (name, data, debt) => {
    const sent = reply(name, data);
    const app = decodeVaultEvent(sent);
    expect(app).toEqual({ id: "0001", name, account: UNKNOWN, debt, time: 1798347600, hash: sent.txHash });
    expect(eventOfReply({ ...sent, topic: sent.topic.map((item) => item.toXdr("base64")), value: sent.value.toXdr("base64") }, ACCOUNT_EVENTS)).toEqual(app);
  });

  it("is left out when it names no account", () => {
    expect(decodeVaultEvent(reply("vault_frozen", {}))).toBeNull();
  });
});

describe("named testers", () => {
  it("has a file in which every entry may be published", () => {
    expect(() => parseTesters(testersFile)).not.toThrow();
  });

  it("takes a whole entry", () => {
    expect(parseTesters([tester])).toEqual([tester]);
  });

  it.each([undefined, false, "yes"])("refuses one without the agreement to be named: %s", (agreedToBeNamed) => {
    expect(() => parseTesters([{ ...tester, agreedToBeNamed }])).toThrow("has not agreed to be named");
  });

  it.each(["name", "said", "date", "account"] as const)("refuses one without %s", (field) => {
    expect(() => parseTesters([{ ...tester, [field]: "" }])).toThrow();
  });

  it("asks for a complete loan of their account", () => {
    expect(madeACompleteLoan(loan(NAMED))).toBe(true);
    expect(madeACompleteLoan(loan(NAMED).slice(0, 3))).toBe(false);
    expect(madeACompleteLoan([event("deposited", NAMED), event("minted", NAMED), event("repaid", NAMED, 60, "1"), event("withdrawn", NAMED)])).toBe(false);
  });
});

describe("a record", () => {
  const events = [...loan(OURS), ...loan(UNKNOWN)];
  const list = [{ address: OURS, what: "a fixture" }];
  const record: AccountsRecord = {
    network: "testnet",
    vault: PASSKEY,
    deployed: { ledger: 1, time: NOW - DAY, hash: "f".repeat(64) },
    recordedAt: NOW,
    gaps: [],
    totals: countAccounts(events, ours, new Set(), NOW),
    events,
  };

  it("has nothing wrong when its totals are those of its events", () => {
    expect(recordProblems(record, PASSKEY, list, [])).toEqual([]);
  });

  it("is caught when a total is raised, an event repeated or a tester is one of ours", () => {
    const raised = { ...record, totals: { ...record.totals, notOurs: 1 } };
    expect(recordProblems(raised, PASSKEY, list, []).join()).toContain("do not add up");
    expect(recordProblems({ ...record, events: [...events, events[0]] }, PASSKEY, list, []).join()).toContain("repeated or out of order");
    expect(recordProblems(record, PASSKEY, list, [{ ...tester, account: OURS }]).join()).toContain("is on our list");
    expect(recordProblems(record, "another", list, []).join()).toContain("not of the vault");
  });
});
