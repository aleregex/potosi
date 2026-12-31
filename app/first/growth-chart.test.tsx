import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MockClient, MockWorld, SCALE, TEST_WALLET_BONDS, type Locale } from "@/lib/potosi";
import { renderScreen } from "@/tests/render";
import { BondsScreen } from "./bonds-screen";

vi.mock("next/navigation", () => ({ usePathname: () => "/bonds", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const ME = "visitor-1";
const DAY = 24 * 3_600;
let world: MockWorld;

beforeEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  world = new MockWorld();
});

const show = (locale: Locale = "es") => renderScreen(<BondsScreen />, { world, account: ME, locale });
const text = async (id: string) => (await screen.findByTestId(id)).textContent;
const bars = () => screen.getAllByTestId("growth-bar").map(({ dataset: { when, kind } }) => ({ when, kind }));
const pick = (index: number) => fireEvent.change(screen.getByTestId("growth-day"), { target: { value: String(index) } });
/** "+$0,0868" as a number, to add bars up. */
const read = async (id: string) => Number((await text(id))!.replace(/[^\d,]/g, "").replace(",", "."));
/** The bonds came, and that many days went by. */
const after = (days: number) => {
  world.faucet(ME, TEST_WALLET_BONDS);
  for (let day = 0; day < days; day += 1) world.advance(DAY);
};
const nothingDrawn = () => {
  for (const id of ["growth-bars", "growth-bar", "growth-day", "growth-gained"]) expect(screen.queryByTestId(id)).toBeNull();
};

describe("the growth of the bonds", () => {
  it.each([
    ["es", "Aquí verás crecer tus bonos, día a día."],
    ["en", "Here you will see your bonds grow, day by day."],
  ] as const)("is the same card for an account without bonds, at zero: one line says what will be there, and only ghosts from today on, in %s", async (locale, says) => {
    show(locale);
    expect(await text("growth-empty")).toBe(says);
    expect(screen.getByTestId("growth").dataset.none).toBe("true");
    expect(await text("growth-gained")).toBe(locale === "es" ? "$0,00" : "$0.00");
    expect(screen.getByTestId("growth-gained").className).toContain("text-muted");
    // Nothing was earned and no history is made up: what is before today is empty, and the rest is outlines of one height.
    expect(screen.queryByTestId("growth-earned")).toBeNull();
    const bars = screen.getAllByTestId("growth-bar");
    expect(bars.map(({ dataset }) => dataset.when)).toEqual([...Array<string>(5).fill("before"), "now", ...Array<string>(5).fill("ahead")]);
    expect(bars.map((bar) => bar.querySelector("[data-testid=growth-ghost]") !== null)).toEqual([...Array<boolean>(5).fill(false), ...Array<boolean>(6).fill(true)]);
    expect(new Set(screen.getAllByTestId("growth-ghost").map(({ style }) => style.height)).size).toBe(1);
    for (const unit of ["day", "month", "year"]) expect(screen.getByTestId(`growth-by-${unit}`)).toBeTruthy();
  });

  it("is grey bars while the history is read, and never a figure", async () => {
    after(4);
    // One gate for every reading, asked before it opens or after: two parts of the screen read, and each reads again after a new snapshot.
    let answer = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    const values = MockClient.prototype.officialValues;
    vi.spyOn(MockClient.prototype, "officialValues").mockImplementation(async function (this: MockClient) {
      await answered;
      return values.call(this);
    });
    show();
    const block = await screen.findByTestId("growth-loading");
    expect(block.querySelector("[role=status]")!.textContent).toBe("Leyendo tu historia");
    // It moves only for whoever has not asked for less motion.
    expect(block.innerHTML).toContain("motion-safe:animate-pulse");
    expect(block.innerHTML.replaceAll("motion-safe:animate-pulse", "")).not.toContain("animate-");
    nothingDrawn();
    await act(async () => answer());
    expect(await screen.findByTestId("growth-bars")).toBeTruthy();
    expect(screen.queryByTestId("growth-loading")).toBeNull();
  });

  it("says that there is nothing to see yet of bonds that have just come, and draws only what is expected", async () => {
    after(0);
    show();
    expect(await text("growth-empty")).toContain("Tus bonos acaban de llegar.");
    expect(screen.getByTestId("growth").dataset).toMatchObject({ of: "yours", known: "new" });
    // Room at the left, not a history: the day they came is in the middle.
    expect(bars()).toEqual([...Array(5).fill({ when: "before", kind: "none" }), { when: "now", kind: "expected" }, ...Array(5).fill({ when: "ahead", kind: "expected" })]);
    expect(screen.queryByTestId("growth-earned")).toBeNull();
    expect(screen.getByTestId("growth-day").getAttribute("min")).toBe("5");
    expect(await text("growth-caption")).toBe("Cada día, esperado");
  });

  it("draws a solid bar for each day since the bonds came, and none before, with today in the middle", async () => {
    after(4);
    show();
    expect((await screen.findByTestId("growth")).dataset).toMatchObject({ of: "yours", known: "all", unit: "day" });
    // An empty place, the day they came, three whole ones, today, and five that are only expected.
    expect(bars().map(({ when }) => when)).toEqual(["before", "past", "past", "past", "past", "now", "ahead", "ahead", "ahead", "ahead", "ahead"]);
    expect(bars().every(({ when, kind }) => kind === (when === "before" ? "none" : when === "ahead" ? "expected" : "earned"))).toBe(true);
    expect(await text("growth-caption")).toBe("Hoy, hasta ahora");
    expect(await text("growth-whole")).toMatch(/^Cada día, esperado \+\$0,\d{4}$/);
    // The rate is said once, under the value.
    expect(await text("yearly-rate")).toMatch(/^2,\d\d% /);
    expect(screen.getByRole("main").textContent!.match(/2,\d\d% anual/g)).toHaveLength(1);
    expect(screen.getByRole("img", { name: /^Lo que rinden tus bonos, en barras\. Hoy, hasta ahora: \+\$0,\d{4}\.$/ })).toBeTruthy();
    expect(await text("growth-legend")).toBe("GanadoEsperado al ritmo de hoy, no garantizado");
  });

  it("fills only what was earned, and what is expected is an outline with nothing in it", async () => {
    after(4);
    show();
    await screen.findByTestId("growth");
    for (const bar of screen.getAllByTestId("growth-bar")) {
      const { when } = bar.dataset;
      const [ghost, solid] = [within(bar).queryByTestId("growth-ghost"), within(bar).queryByTestId("growth-earned")];
      expect([ghost !== null, solid !== null], when).toEqual([when === "now" || when === "ahead", when === "past" || when === "now"]);
      if (ghost) expect(ghost.className).not.toMatch(/bg-/);
      if (solid) expect(solid.className).toContain("bg-positive");
    }
    // Each has the height of its own amount: the first day was not a whole one, and neither is today yet.
    expect(new Set(screen.getAllByTestId("growth-earned").map(({ style }) => style.height)).size).toBeGreaterThan(1);
    // The card has no title in it, and no button that explains it.
    expect(within(screen.getByTestId("growth")).queryByRole("heading")).toBeNull();
    expect(screen.queryByTestId("growth-info")).toBeNull();
  });

  it("adds up to what the account says that it earned, by day, by month and by year", async () => {
    after(4);
    show();
    await screen.findByTestId("growth");
    const whole = await read("earned-since");
    for (const unit of ["day", "month", "year"]) {
      fireEvent.click(screen.getByTestId(`growth-by-${unit}`));
      expect(screen.getByTestId(`growth-by-${unit}`).getAttribute("aria-pressed")).toBe("true");
      let sum = 0;
      for (const [index, { kind }] of bars().entries()) {
        pick(index);
        if (kind === "none") continue;
        if (kind === "earned") sum += await read("growth-gained");
        else expect(await text("growth-caption")).toMatch(/, esperado$/);
      }
      // Each figure is cut, never rounded up.
      expect(Math.abs(sum - whole)).toBeLessThan(0.011);
    }
    expect(world.balances(ME).bond).toBe(1_000n * SCALE);
  });

  it("reads any bar, by the keyboard and by the pointer, and goes back to today", async () => {
    after(4);
    show();
    const day = await screen.findByTestId<HTMLInputElement>("growth-day");
    expect([day.min, day.max, day.value]).toEqual(["1", "10", "5"]);
    expect(day.getAttribute("aria-label")).toBe("Elige una barra");
    expect(day.getAttribute("aria-valuetext")).toBe(`Hoy, hasta ahora: ${await text("growth-gained")}`);
    pick(2);
    expect(await text("growth-caption")).toMatch(/^\d+ \p{L}{3,4}$/u);
    pick(10);
    expect(await text("growth-caption")).toMatch(/^\d+ \p{L}{3,4}, esperado$/u);
    fireEvent.blur(day);
    expect(await text("growth-caption")).toBe("Hoy, hasta ahora");

    const area = screen.getByTestId("growth-area");
    vi.spyOn(area, "getBoundingClientRect").mockReturnValue({ left: 0, width: 320, top: 0, height: 120 } as DOMRect);
    fireEvent.pointerMove(area, { clientX: 1, pointerType: "mouse" });
    // Over an empty place it reads the first bar there is.
    expect(day.value).toBe("1");
    fireEvent.pointerLeave(area, { pointerType: "mouse" });
    expect(await text("growth-caption")).toBe("Hoy, hasta ahora");
  });

  it("keeps a window of the last days when there are more", async () => {
    after(40);
    show();
    await waitFor(() => expect(bars().filter(({ when }) => when === "past")).toHaveLength(5));
    expect(bars()).toHaveLength(11);
    expect(bars()[5].when).toBe("now");
  });

  it("draws only what is expected, and says why, when the history cannot be read", async () => {
    after(4);
    vi.spyOn(MockClient.prototype, "officialValues").mockRejectedValue(new Error("no answer"));
    show();
    expect(await text("growth-unknown")).toBe("La red todavía no guarda historia para comparar.");
    expect(bars().map(({ kind }) => kind)).toEqual([...Array(5).fill("none"), ...Array(6).fill("expected")]);
    expect(await text("growth-caption")).toBe("Cada día, esperado");
  });

  it("has under what was earned, in one quiet line, what a whole day, month or year brings, once", async () => {
    after(4);
    show();
    const whole = async () => (await screen.findByTestId("growth-whole")).textContent;
    expect(await whole()).toMatch(/^Cada día, esperado \+\$0,08\d\d$/);
    fireEvent.click(screen.getByTestId("growth-by-month"));
    expect(await whole()).toMatch(/^Cada mes, esperado \+\$2,6\d$/);
    fireEvent.click(screen.getByTestId("growth-by-year"));
    expect(await whole()).toMatch(/^Cada año, esperado \+\$31,\d\d$/);
    // A bar that is itself only expected stands alone.
    pick(6);
    expect(await text("growth-caption")).toMatch(/, esperado$/);
    expect(screen.queryByTestId("growth-whole")).toBeNull();
  });

  it("leads to how the bonds earn, over the account", async () => {
    after(4);
    show();
    fireEvent.click(await screen.findByTestId("growth-how"));
    expect(screen.getByTestId<HTMLDialogElement>("sheet").open).toBe(true);
    expect(await text("yield-year")).toMatch(/^\+\$31,\d\d$/);
    // The chart is the account's alone.
    expect(screen.getAllByTestId("growth")).toHaveLength(1);
  });
});
