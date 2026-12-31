import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MockClient, MockWorld, SCALE, TEST_WALLET_BONDS } from "@/lib/potosi";
import { renderScreen } from "@/tests/render";
import { AccountScreen } from "./account-screen";
import { BondsScreen } from "./bonds-screen";
import { LoanScreen } from "./loan-screen";
import { MovementsScreen } from "./movements-screen";

vi.mock("next/navigation", () => ({ usePathname: () => "/account", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const ME = "visitor-1";
let world: MockWorld;

beforeEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  world = new MockWorld();
  world.faucet(ME, TEST_WALLET_BONDS);
});

/** With the bonds that came, that many operations in all. */
const operations = (count: number) => {
  for (let done = 1; done < count; done += 1) world.execute(ME, { kind: "deposit", user: ME, amount: SCALE });
};
const show = () => renderScreen(<AccountScreen />, { world, account: ME, locale: "en" });
const rows = async () => (await screen.findAllByTestId("operation")).length;

describe("the operations of an account", () => {
  it("are the last three, by day, with a quiet way to all of them", async () => {
    operations(4);
    show();
    expect(await rows()).toBe(3);
    expect(screen.getAllByTestId("operations-day").map((day) => within(day).getByRole("heading").textContent)).toEqual(["Today"]);
    const more = screen.getByTestId("operations-all");
    expect([more.textContent, more.getAttribute("href")]).toEqual(["See all", "/movements"]);
  });

  it("have no way to more when there are no more", async () => {
    operations(3);
    show();
    expect(await rows()).toBe(3);
    expect(screen.queryByTestId("operations-all")).toBeNull();
  });

  it("are all on their own screen, by day, each with its receipt", async () => {
    operations(5);
    world.advance(24 * 3_600);
    world.execute(ME, { kind: "withdraw", user: ME, amount: SCALE });
    renderScreen(<MovementsScreen />, { world, account: ME, locale: "en" });
    expect(await rows()).toBe(6);
    expect(within(screen.getByRole("banner")).getByTestId("back").getAttribute("href")).toBe("/account");
    const days = screen.getAllByTestId("operations-day");
    expect(days.map((day) => [within(day).getByRole("heading").textContent, within(day).getAllByTestId("operation").length])).toEqual([["Today", 1], ["Yesterday", 5]]);
    const [first] = screen.getAllByTestId("operation");
    expect(first.textContent).toContain("Done.");
    fireEvent.click(within(first).getByRole("button"));
    expect(screen.getByTestId<HTMLDialogElement>("sheet").open).toBe(true);
    expect((await screen.findByTestId("receipt-amount")).textContent).toBe("1\u00a0bond");
    fireEvent.click(screen.getByTestId("back-to-account"));
    expect(screen.getByTestId<HTMLDialogElement>("sheet").open).toBe(false);
  });

  it("are not there yet for a new account, whose list says what will be and leads to the bonds", async () => {
    renderScreen(<MovementsScreen />, { world: new MockWorld(), account: ME, locale: "en" });
    const empty = await screen.findByTestId("activity-empty");
    expect(within(empty).getByRole("heading").textContent).toBe("Nothing yet");
    expect(empty.textContent).toContain("will appear here");
    expect(within(empty).getByRole("link").getAttribute("href")).toBe("/bonds");
    expect(screen.queryByTestId("operation")).toBeNull();
  });

  it("are grey rows while they are read, never a list that looks empty", async () => {
    vi.spyOn(MockClient.prototype, "activityOf").mockReturnValue(new Promise(() => {}));
    show();
    const loading = await screen.findByTestId("operations-loading");
    expect(within(loading).getByRole("status").textContent).toBe("Reading your account");
    expect(within(screen.getByTestId("operations")).queryByText(/will appear here/)).toBeNull();
  });
});

describe("what a place cannot do yet", () => {
  it("is a button like the others, which opens and tells a screen reader why", async () => {
    // Everything that can be borrowed is owed.
    world.execute(ME, { kind: "deposit", user: ME, amount: TEST_WALLET_BONDS });
    world.execute(ME, { kind: "mint", user: ME, amount: 9_765_000_000n });
    renderScreen(<LoanScreen />, { world, account: ME, locale: "en" });
    const buttons = within(await screen.findByTestId("main-buttons")).getAllByRole("button");
    expect(buttons.map(({ textContent }) => textContent)).toEqual(["Borrow more", "Pay back"]);
    const why = buttons.map((button) => document.getElementById(button.getAttribute("aria-describedby") ?? ""));
    expect(why.map((one) => one?.textContent ?? null)).toEqual(["Not now", null]);
    expect(why[0]!.hidden).toBe(true);
    for (const button of buttons) expect([button.getAttribute("aria-disabled"), button.hasAttribute("disabled"), button.tabIndex]).toEqual([null, false, 0]);
  });

  it("comes after the growth of the bonds, which is the first thing under what they are worth", async () => {
    const order = () => [...screen.getByRole("main").querySelectorAll<HTMLElement>("[data-testid]")].filter((part) => !part.closest("[data-testid=growth] *")).map(({ dataset }) => dataset.testid).filter((id) => ["certificate", "growth", "growth-empty", "growth-how", "main-buttons", "row-bonds"].includes(id!));
    // How many they are is beside what they are worth, and the rate there is the way to how they earn.
    const SAME = ["certificate", "row-bonds", "growth-how", "growth", "main-buttons"];
    operations(2);
    const some = renderScreen(<BondsScreen />, { world, account: ME, locale: "en" });
    await screen.findByTestId("growth");
    expect(order()).toEqual(SAME);
    some.unmount();
    renderScreen(<BondsScreen />, { world: new MockWorld(), account: ME, locale: "en" });
    await screen.findByTestId("growth");
    // Without bonds the place is the same, at zero.
    expect(order()).toEqual(SAME);
    expect(screen.getByTestId("row-bonds-figure").textContent).toBe("0 bonds");
  });

  it("has a quiet way to how it works in every place, which opens a sheet: at the end of the title's row, and on Earn the rate itself", async () => {
    const looks = [];
    for (const [place, id, words] of [[<AccountScreen key="account" />, "home-how", "How it works"], [<LoanScreen key="loan" />, "loan-how", "How it works"]] as const) {
      const shown = renderScreen(place, { world, account: ME, locale: "en" });
      const how = await screen.findByTestId(id);
      expect(how.textContent).toBe(words);
      // The last thing of the row that has the title.
      const row = screen.getByRole("heading", { level: 1 }).parentElement!.parentElement!;
      expect([...row.querySelectorAll("a, button, summary")].at(-1)).toBe(how);
      expect(how.className).not.toMatch(/border|bg-/);
      looks.push(how.className);
      fireEvent.click(how);
      expect(screen.getByTestId<HTMLDialogElement>("sheet").open).toBe(true);
      expect(within(screen.getByTestId("sheet")).getByTestId("how-strip")).toBeTruthy();
      shown.unmount();
    }
    expect(new Set(looks).size).toBe(1);

    renderScreen(<BondsScreen />, { world, account: ME, locale: "en" });
    const rate = await screen.findByTestId("growth-how");
    expect(rate.textContent).toMatch(/^\d+(\.\d+)?% a year$/);
    expect(rate.getAttribute("aria-label")).toBe(`${rate.textContent}. How it earns`);
    expect(rate.className).not.toMatch(/border|bg-/);
    expect(screen.queryByTestId("home-how")).toBeNull();
    fireEvent.click(rate);
    expect(screen.getByTestId<HTMLDialogElement>("sheet").open).toBe(true);
  });

  it("shows each action once, in one place alone", async () => {
    operations(2);
    world.execute(ME, { kind: "mint", user: ME, amount: SCALE / 2n });
    const ways = { bonds: [<BondsScreen key="bonds" />, ["buy-bonds", "go-sell"]], loan: [<LoanScreen key="loan" />, ["go-get", "go-give-back"]], account: [<AccountScreen key="account" />, ["go-send", "go-receive"]] } as const;
    const all = Object.values(ways).flatMap(([, ids]) => [...ids]);
    for (const [place, ids] of Object.values(ways)) {
      const shown = renderScreen(place, { world, account: ME, locale: "en" });
      expect(within(await screen.findByTestId("main-buttons")).getAllByRole("button").map(({ dataset }) => dataset.testid)).toEqual(ids);
      expect(all.filter((id) => screen.queryByTestId(id) !== null)).toEqual(ids);
      shown.unmount();
    }
  });
});

describe("the drawings", () => {
  it("say nothing by themselves, and what is only a drawing has a name", async () => {
    show();
    await screen.findByTestId("main-buttons");
    for (const drawing of document.querySelectorAll("svg")) expect(drawing.getAttribute("aria-hidden") ?? drawing.getAttribute("role")).toMatch(/^(true|img)$/);
    for (const button of document.querySelectorAll("button, a, summary")) expect((button.textContent + (button.getAttribute("aria-label") ?? "")).trim()).not.toBe("");
  });
});
