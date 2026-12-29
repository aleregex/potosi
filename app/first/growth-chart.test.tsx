import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MockClient, MockWorld, SCALE, TEST_WALLET_BONDS, type Locale } from "@/lib/potosi";
import { renderScreen } from "@/tests/render";
import { AccountScreen } from "./account-screen";

vi.mock("next/navigation", () => ({ usePathname: () => "/account", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const ME = "visitor-1";
const DAY = 24 * 3_600;
let world: MockWorld;

beforeEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  world = new MockWorld();
});

const show = (locale: Locale = "es") => renderScreen(<AccountScreen />, { world, account: ME, locale });
const text = async (id: string) => (await screen.findByTestId(id)).textContent;
const off = () => ["week", "month", "all", "ahead"].filter((range) => screen.getByTestId<HTMLButtonElement>(`growth-${range}`).disabled);
/** The bonds came, and that many days went by. */
const after = (days: number) => {
  world.faucet(ME, TEST_WALLET_BONDS);
  for (let day = 0; day < days; day += 1) world.advance(DAY);
};
const nothingDrawn = () => {
  for (const id of ["growth-line", "growth-today", "growth-day", "growth-from"]) expect(screen.queryByTestId(id)).toBeNull();
  expect(document.querySelector("polyline")).toBeNull();
};

describe("the growth of the bonds", () => {
  it.each([
    ["es", "Aquí verás crecer tus bonos, día a día.", "Un bono vale hoy $1,0850."],
    ["en", "Here you will see your bonds grow, day by day.", "One bond is worth $1.0850 today."],
  ] as const)("draws nothing for an account without bonds, and says what will be there, in %s", async (locale, says, value) => {
    show(locale);
    expect(await text("growth-empty")).toBe(says + value);
    expect(await text("growth-one-bond")).toBe(value);
    nothingDrawn();
    expect(screen.queryByTestId("growth")).toBeNull();
  });

  it("is a grey block while the history is read, and never a line", async () => {
    after(4);
    let answer = () => {};
    const values = MockClient.prototype.officialValues;
    vi.spyOn(MockClient.prototype, "officialValues").mockImplementation(async function (this: MockClient) {
      await new Promise<void>((resolve) => (answer = resolve));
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
    expect(await screen.findByTestId("growth-line")).toBeTruthy();
    expect(screen.queryByTestId("growth-loading")).toBeNull();
  });

  it("says that there is nothing to see yet of bonds that have just come, and offers only the projection", async () => {
    after(0);
    show();
    expect(await text("growth-empty")).toContain("Tus bonos acaban de llegar.");
    nothingDrawn();
    expect(off()).toEqual(["week", "month", "all"]);
    fireEvent.click(screen.getByTestId("growth-ahead"));
    expect(screen.getByTestId("growth").dataset.of).toBe("projection");
  });

  it("tells the real span with its dates, marks today, and turns off what the history does not reach", async () => {
    after(4);
    show();
    expect((await screen.findByTestId("growth")).dataset).toMatchObject({ of: "yours", stretch: "all" });
    expect(await text("growth-caption")).toBe("Ganaste en 4 días");
    const [from, to] = [await text("growth-from"), await text("growth-to")];
    expect(from).toMatch(/^\d+ \p{L}{3,4}$/u);
    expect(to).toMatch(/^Hoy, \d+ \p{L}{3,4}$/u);
    expect(to).not.toContain(from!);
    expect(screen.getByTestId("growth-today").style.left).toBe("100%");
    expect(off()).toEqual(["week", "month"]);
    fireEvent.click(screen.getByTestId("growth-week"));
    expect(screen.getByTestId("growth").dataset.stretch).toBe("all");
    expect(screen.getByRole("img", { name: new RegExp(`^Tus bonos, desde ${from} hasta Hoy: valen \\$1\\.085,\\d\\d, \\+\\$0,\\d\\d en ese tiempo\\.$`) })).toBeTruthy();
  });

  it("reads any day, by the keyboard and by the pointer, with its value and what was gained by then", async () => {
    after(4);
    show();
    const day = await screen.findByTestId<HTMLInputElement>("growth-day");
    // The first moment, four midnights and now.
    expect([day.max, day.value]).toEqual(["5", "5"]);
    expect(day.getAttribute("aria-label")).toBe("Elige un día");
    const whole = await text("growth-gained");
    expect(whole).toBe(`+${(await text("earned-since"))!.replace(/^\+| ganados$/g, "")}`);
    expect(day.getAttribute("aria-valuetext")).toBe(`Hoy: ${await text("value")}, ${whole}`);
    fireEvent.change(day, { target: { value: "0" } });
    expect(await text("growth-caption")).toBe(`${await text("growth-from")}: $1.085,00`);
    expect(await text("growth-gained")).toBe("+$0,00");
    fireEvent.change(day, { target: { value: "2" } });
    const second = await text("growth-caption");
    expect(second).toMatch(/^\d+ \p{L}+: \$1\.085,\d\d$/u);
    fireEvent.blur(day);
    expect([await text("growth-caption"), await text("growth-gained")]).toEqual(["Ganaste en 4 días", whole]);

    const area = screen.getByTestId("growth-area");
    vi.spyOn(area, "getBoundingClientRect").mockReturnValue({ left: 0, width: 320, top: 0, height: 120 } as DOMRect);
    fireEvent.pointerMove(area, { clientX: 1, pointerType: "mouse" });
    expect(await text("growth-caption")).toBe(`${await text("growth-from")}: $1.085,00`);
    fireEvent.pointerLeave(area, { pointerType: "mouse" });
    expect(await text("growth-caption")).toBe("Ganaste en 4 días");
  });

  it("dashes the projection and says that it is one", async () => {
    after(40);
    show();
    await waitFor(() => expect(screen.getByTestId("growth").dataset).toMatchObject({ of: "yours", stretch: "month" }));
    expect(off()).toEqual([]);
    expect(document.querySelector("polyline")!.getAttribute("stroke-dasharray")).toBeNull();
    fireEvent.click(screen.getByTestId("growth-ahead"));
    expect(document.querySelector("polyline")!.getAttribute("stroke-dasharray")).toBeTruthy();
    expect(await text("growth-caption")).toBe("Proyección al ritmo de hoy, no garantizada");
    expect(await text("growth-to")).toBe("En un año");
    expect(screen.getByTestId("growth-today").style.left).toBe("0%");
    expect(world.balances(ME).bond).toBe(1_000n * SCALE);
  });
});
