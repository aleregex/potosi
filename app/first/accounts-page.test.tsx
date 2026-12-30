import { screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COPY } from "@/lib/i18n/load";
import { PotosiError } from "@/lib/potosi";
import { countAccounts, type AccountsRecord, type VaultEvent } from "@/lib/potosi/accounts";
import { renderScreen } from "@/tests/render";
import { accountsToShow, type Sources } from "./accounts";
import { AccountsPage } from "./accounts-page";

vi.mock("next/cache", () => ({ cacheLife: () => {} }));
afterEach(() => vi.unstubAllEnvs());

const OURS = "GCHRG75FPZY4U7SJABNFAY5G2GHD3ECH7MIN7BZJXKLNPMR3BOES7GZA";
const UNKNOWN = "GA6ZN5UFMQZLETN7DF5PUBMVGGRYC2CQ5LITP4RQCCOXU7DE4CZ6UBTK";
const NAMED = "GC6FJ2F6WKP3E4AWU5EEJYIJ5VOSMAEDBOUJFKXPQCLJVQA2NW4VAZOG";
const NOW = Date.UTC(2026, 11, 27, 6, 21) / 1000;

const event = (id: string, account: string): VaultEvent => ({ id, name: "deposited", account, debt: null, time: NOW - 600, hash: id.padStart(64, "0") });
const kept = [event("1", OURS), event("2", UNKNOWN)];
const record: AccountsRecord = {
  network: "testnet",
  vault: "VAULT",
  deployed: { ledger: 1, time: NOW - 7200, hash: "f".repeat(64) },
  recordedAt: NOW - 300,
  gaps: [],
  decided: [],
  totals: countAccounts(kept, new Set([OURS]), new Set(), NOW - 300),
  events: kept,
};
const sources: Sources = { record, ours: [{ address: OURS }], testers: [], vault: "VAULT" };
const read = async () => ({ events: [event("2", UNKNOWN), event("3", NAMED)], now: NOW, searchedFrom: NOW - 3600 });

describe("which figures are shown", () => {
  it("are those of the record and the network together", async () => {
    vi.stubEnv("NEXT_PUBLIC_POTOSI_MODE", "testnet");
    const shown = await accountsToShow(read, sources);
    expect(shown).toMatchObject({ recorded: null, time: NOW, gap: false, listed: 1, since: NOW - 7200 });
    expect(shown.counts).toMatchObject({ accounts: 3, ours: 1, cannotTell: 2, notOurs: 0, setAside: { day: 2, total: 2 } });
  });

  it("say so when the network no longer reaches back to the record", async () => {
    vi.stubEnv("NEXT_PUBLIC_POTOSI_MODE", "testnet");
    expect((await accountsToShow(async () => ({ events: [], now: NOW, searchedFrom: NOW - 100 }), sources)).gap).toBe(true);
  });

  it("are the recorded ones when there is no answer, and in the simulation", async () => {
    vi.stubEnv("NEXT_PUBLIC_POTOSI_MODE", "testnet");
    const failing = async () => {
      throw new PotosiError("NetworkUnavailable");
    };
    expect(await accountsToShow(failing, sources)).toMatchObject({ recorded: "unread", time: NOW - 300, counts: { accounts: 2 } });

    vi.stubEnv("NEXT_PUBLIC_POTOSI_MODE", "mock");
    const unused = vi.fn();
    expect((await accountsToShow(unused, sources)).recorded).toBe("simulated");
    expect(unused).not.toHaveBeenCalled();
  });

  it("count as ours an account that a recorded transaction ties to us", async () => {
    vi.stubEnv("NEXT_PUBLIC_POTOSI_MODE", "testnet");
    const decided = [{ account: UNKNOWN, by: "created" as const, who: OURS, hash: "a".repeat(64) }];
    const shown = await accountsToShow(read, { ...sources, record: { ...record, decided } });
    expect(shown).toMatchObject({ listed: 1, shown: 1, counts: { accounts: 3, ours: 2, cannotTell: 1, setAside: { total: 1 } } });
  });

  it("are not made from a record of another vault", async () => {
    await expect(accountsToShow(read, { ...sources, vault: "ANOTHER" })).rejects.toThrow("another vault");
  });
});

describe.each(["es", "en"] as const)("the page in %s", (locale) => {
  const t = COPY[locale].accounts;
  const show = async (testers: unknown = []) => {
    vi.stubEnv("NEXT_PUBLIC_POTOSI_MODE", "testnet");
    const shown = await accountsToShow(read, { ...sources, testers });
    renderScreen(<AccountsPage copy={COPY[locale]} locale={locale} shown={shown} />, { account: null, locale });
  };
  const figure = (id: string) => screen.getByTestId(`accounts-${id}`).textContent;

  it("gives the three numbers, how each is decided, and the date", async () => {
    await show();
    expect([figure("total"), figure("ours"), figure("cannotTell"), figure("notOurs")]).toEqual(["3", "1", "2", "0"]);
    const whose = screen.getByTestId("accounts-whose").textContent;
    for (const said of [t.ours, t.cannotTell, t.notOurs, ...Object.values(t.how)]) expect(whose).toContain(said);
    expect(figure("source")).toContain("2026, 06:21 UTC");
    expect(screen.queryByTestId("accounts-recorded")).toBeNull();
    expect([figure("setAside-day"), figure("setAside-total"), figure("gaveBack-total")]).toEqual(["2", "2", "0"]);
  });

  it("says that no tester is named yet", async () => {
    await show();
    expect(figure("no-tester")).toBe(t.noTesters);
    expect(screen.queryByTestId("accounts-tester")).toBeNull();
  });

  it("links to the issue where a tester agreed", async () => {
    await show([{ name: "a-fixture", date: "2027-01-01", account: NAMED, agreedToBeNamed: true, agreedIn: "https://github.com/aleregex/potosi/issues/7" }]);
    const entry = within(screen.getByTestId("accounts-tester"));
    expect(entry.getByText("a-fixture")).toBeTruthy();
    expect(entry.getByTestId("accounts-agreed").getAttribute("href")).toBe("https://github.com/aleregex/potosi/issues/7");
  });

  it("shows a tester's own words, and counts their account as not ours", async () => {
    await show([{ name: "A fixture", said: "Words of a fixture.", date: "2027-01-01", account: NAMED, agreedToBeNamed: true }]);
    const entry = within(screen.getByTestId("accounts-tester"));
    expect(entry.getByText("Words of a fixture.")).toBeTruthy();
    expect(entry.getByRole("link").textContent).toBe(NAMED);
    expect(figure("notOurs")).toBe("1");
    expect(figure("cannotTell")).toBe("1");
    expect(screen.queryByTestId("accounts-no-tester")).toBeNull();
  });
});
