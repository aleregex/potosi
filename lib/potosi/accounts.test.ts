// @vitest-environment node
import { nativeToScVal } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import testersFile from "@/docs/evidence/testers.json";
import { decisionProblems, isLocalSite, shownBy, signedOrigins, stillShown } from "@/scripts/lib/account-owners";
import { eventOfReply, madeACompleteLoan, recordProblems, recount } from "@/scripts/lib/judge-accounts";
import { ACCOUNT_EVENTS, PRIVATE_UNTIL, countAccounts, mergeEvents, oursOf, parseTesters, whose, type AccountsRecord, type Decision, type Tester, type VaultEvent } from "./accounts";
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
    decided: [],
    totals: countAccounts(events, ours, new Set(), NOW),
    events,
  };

  it("has nothing wrong when its totals are those of its events", () => {
    expect(recordProblems(record, PASSKEY, list, [])).toEqual([]);
  });

  it("is caught when it calls an account ours and nothing shows it", () => {
    const decided: Decision[] = [{ account: UNKNOWN, by: "sent", who: OURS, hash: events[4].hash }];
    const totals = countAccounts(events, oursOf(list, decided), new Set(), NOW);
    expect(totals).toMatchObject({ ours: 2, cannotTell: 0 });
    expect(recordProblems({ ...record, decided, totals }, PASSKEY, list, [])).toEqual([]);
    // The decision without its count, and the count without its decision.
    expect(recordProblems({ ...record, decided }, PASSKEY, list, []).join()).toContain("ours is 1, and counted again 2");
    expect(recordProblems({ ...record, totals }, PASSKEY, list, []).join()).toContain("ours is 2, and counted again 1");
    const stranger = [{ ...decided[0], who: NAMED }];
    expect(recordProblems({ ...record, decided: stranger, totals }, PASSKEY, list, []).join()).toContain(`nothing recorded shows that ${UNKNOWN} is ours`);
    expect(recordProblems({ ...record, decided, totals }, PASSKEY, list, [{ ...tester, account: UNKNOWN }]).join()).toContain("tied to us by a transaction");
  });

  it("is caught when a total is raised, an event repeated or a tester is one of ours", () => {
    const raised = { ...record, totals: { ...record.totals, notOurs: 1 } };
    expect(recordProblems(raised, PASSKEY, list, []).join()).toContain("do not add up");
    expect(recordProblems({ ...record, events: [...events, events[0]] }, PASSKEY, list, []).join()).toContain("repeated or out of order");
    expect(recordProblems(record, PASSKEY, list, [{ ...tester, account: OURS }]).join()).toContain("is on our list");
    expect(recordProblems(record, "another", list, []).join()).toContain("not of the vault");
  });
});

describe("what ties an account to us", () => {
  const envelope = (origin: string) => Buffer.from(`\u0000\u0001{"type":"webauthn.get","challenge":"x","origin":"${origin}","crossOrigin":false}\u0002`, "latin1").toString("base64");
  const sent = (source: string, fee = source, envelope_xdr = "AAAA") => ({ source_account: source, fee_account: fee, envelope_xdr });
  const at = (name: string, account: string, time = PRIVATE_UNTIL - 60): VaultEvent => ({ ...event(name, account), time });

  it("is a transaction only they can allow that we sent or paid for", () => {
    const deposited = at("deposited", UNKNOWN);
    expect(shownBy(deposited, sent(OURS), ours)).toEqual({ account: UNKNOWN, by: "sent", who: OURS, hash: deposited.hash });
    expect(shownBy(deposited, sent(UNKNOWN, OURS), ours)?.who).toBe(OURS);
    expect(shownBy(deposited, sent(UNKNOWN), ours)).toBeNull();
    // Anyone may cause these, and the admin did.
    for (const name of ["position_unfrozen", "position_closed", "loss_booked", "redeemed_from", "over_limit_started"]) {
      expect(shownBy(at(name, UNKNOWN), sent(OURS), ours)).toBeNull();
    }
  });

  it("is not that we paid for a passkey account: the site does it for its visitors", () => {
    expect(shownBy(at("deposited", PASSKEY), sent(OURS), ours)).toBeNull();
    expect(shownBy(at("deposited", PASSKEY), sent(OURS, OURS, envelope("https://potosi-lemon.vercel.app")), ours)).toBeNull();
  });

  it("is a passkey that signed on a local copy of the site while only we had the code", () => {
    const local = sent(UNKNOWN, UNKNOWN, envelope("http://localhost:3200"));
    expect(signedOrigins(local.envelope_xdr)).toEqual(["http://localhost:3200"]);
    const deposited = at("deposited", PASSKEY);
    expect(shownBy(deposited, local, ours)).toEqual({ account: PASSKEY, by: "local", who: "http://localhost:3200", hash: deposited.hash });
    expect(shownBy(at("deposited", PASSKEY, PRIVATE_UNTIL), local, ours)).toBeNull();
  });

  it.each([
    ["http://localhost:3200", true],
    ["http://127.0.0.1", true],
    ["https://localhost.example.com", false],
    ["https://example.com/http://localhost", false],
  ])("knows a local site: %s", (origin, local) => expect(isLocalSite(origin)).toBe(local));

  it("is asked of the network again", () => {
    const deposited = at("deposited", PASSKEY);
    const local = sent(UNKNOWN, UNKNOWN, envelope("http://localhost:3200"));
    const decision = shownBy(deposited, local, ours)!;
    expect(stillShown(decision, [deposited], local, ours)).toBe(true);
    expect(stillShown(decision, [deposited], sent(UNKNOWN), ours)).toBe(false);
    expect(stillShown({ ...decision, who: "http://localhost:1" }, [deposited], local, ours)).toBe(false);
    const created: Decision = { account: UNKNOWN, by: "created", who: OURS, hash: "b".repeat(64) };
    expect(stillShown(created, [], sent(OURS), ours)).toBe(true);
    expect(stillShown(created, [], sent(UNKNOWN), ours)).toBe(false);
  });

  it("is refused when it is of another account, repeated, or too late", () => {
    const deposited = at("deposited", PASSKEY);
    const decision: Decision = { account: PASSKEY, by: "local", who: "http://localhost:3200", hash: deposited.hash };
    expect(decisionProblems([decision], [deposited], ours)).toEqual([]);
    expect(decisionProblems([decision, decision], [deposited], ours)).toHaveLength(1);
    expect(decisionProblems([decision], [{ ...deposited, account: UNKNOWN }], ours)).toHaveLength(1);
    expect(decisionProblems([decision], [{ ...deposited, time: PRIVATE_UNTIL }], ours)).toHaveLength(1);
    expect(decisionProblems([{ ...decision, who: "https://potosi-lemon.vercel.app" }], [deposited], ours)).toHaveLength(1);
  });
});
