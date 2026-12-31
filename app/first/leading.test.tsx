/** The first three steps, the yield, the way back, what a reload finds, and leaving. */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MockClient, MockWorld, SCALE, TEST_WALLET_BONDS, mockBackend, savePending, tabStore, type Locale, type PendingKind } from "@/lib/potosi";
import { confirmIt, goOn, renderScreen } from "@/tests/render";
import { AccountScreen } from "./account-screen";
import { BondsScreen } from "./bonds-screen";
import { GetScreen } from "./get-screen";
import { GiveBackScreen } from "./give-back-screen";
import { LoanScreen } from "./loan-screen";
import { MoveScreen } from "./move-screen";
import { SettingsScreen } from "./settings-screen";
import { StartScreen } from "./start-screen";
import { YieldScreen } from "./yield-screen";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => router }));

const ME = "visitor-1";
let world: MockWorld;
beforeEach(() => {
  vi.restoreAllMocks();
  router.push.mockReset();
  router.replace.mockReset();
  window.sessionStorage.clear();
  world = new MockWorld();
});

const text = async (id: string) => (await screen.findByTestId(id)).textContent;
const show = (ui: ReactElement, locale: Locale = "es", account: string | null = ME) => renderScreen(ui, { world, account, locale });
const run = (kind: "deposit" | "mint" | "repay" | "withdraw", whole: number) => world.execute(ME, { kind, user: ME, amount: BigInt(whole) * SCALE });
const title = () => screen.getByRole("heading", { level: 1 }).textContent;
const heavy = () => [...screen.getByRole("main").querySelectorAll<HTMLElement>("a, button")].filter(({ className }) => className.includes("bg-primary")).map(({ dataset }) => dataset.testid);

describe("the first three steps", () => {
  it.each([
    ["es", ["Paso 1 de 3", "Paso 2 de 3", "Paso 3 de 3"], ["Primero, recibe unos bonos.", "Ya tienes 1.000 bonos.", "Ya están bloqueados. Ahora pide dólares."], ["Antes0 bonosAhora1.000 bonos", "Bloqueados en Potosí: 0 bonos → 1.000 bonos"]],
    ["en", ["Step 1 of 3", "Step 2 of 3", "Step 3 of 3"], ["First, get some bonds.", "You now have 1,000 bonds.", "They are locked. Now borrow dollars."], ["Before0 bondsNow1,000 bonds", "Locked in Potosí: 0 bonds → 1,000 bonds"]],
  ] as const)("lead in %s from no bonds to the receipt, with one button each and what changed", async (locale, steps, titles, changes) => {
    show(<StartScreen />, locale);
    expect(await text("start-step")).toBe(steps[0]);
    expect(title()).toBe(titles[0]);
    expect(heavy()).toEqual(["get-bonds"]);
    expect(screen.getByTestId("start-skip").getAttribute("href")).toBe("/bonds");
    await userEvent.click(screen.getByTestId("get-bonds"));

    await waitFor(() => expect(title()).toBe(titles[1]));
    expect(await text("start-step")).toBe(steps[1]);
    expect(await text("start-change")).toBe(changes[0]);
    expect(heavy()).toEqual(["deposit-submit"]);
    // The button that was pressed is gone: the keyboard goes on from the new headline.
    expect(document.activeElement?.contains(screen.getByRole("heading", { level: 1 }))).toBe(true);
    await userEvent.click(screen.getByTestId("deposit-submit"));

    await waitFor(() => expect(title()).toBe(titles[2]));
    expect(await text("start-step")).toBe(steps[2]);
    expect(await text("start-change")).toBe(changes[1]);
    expect(heavy()).toEqual(["get-continue"]);
    expect(router.replace).not.toHaveBeenCalled();
    await goOn("get");
    // The step keeps its own title over the summary.
    expect([title(), heavy()]).toEqual([titles[2], ["get-submit"]]);
    await userEvent.click(screen.getByTestId("get-submit"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/receipt\/sim-/)));
    // The debt exists now, and nothing else pulled the visitor away from the receipt.
    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(router.push).not.toHaveBeenCalled();
    expect(world.position(ME)).toMatchObject({ collateral: TEST_WALLET_BONDS, debt: 300n * SCALE });
  });

  it("go on where the account is, and are over for whoever owes dollars", async () => {
    world.faucet(ME, TEST_WALLET_BONDS);
    const second = show(<StartScreen />);
    expect(await text("start-step")).toBe("Paso 2 de 3");
    // Nothing was seen to change, so nothing is claimed.
    expect(await text("start-change")).toBe("Tus bonos1.000 bonos");
    second.unmount();
    run("deposit", 1_000);
    const third = show(<StartScreen />);
    expect(await text("start-step")).toBe("Paso 3 de 3");
    third.unmount();
    run("mint", 100);
    show(<StartScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/loan"));
  });

  it("stay on the last one, with the reason, when it fails", async () => {
    world.faucet(ME, TEST_WALLET_BONDS);
    run("deposit", 1_000);
    vi.spyOn(MockClient.prototype, "submit").mockRejectedValue(new Error("no"));
    show(<StartScreen />);
    await confirmIt("get");
    expect(await screen.findByTestId("get-submit-problem")).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("say that bonds are bought where there is no faucet", async () => {
    renderScreen(<StartScreen />, { backend: { ...mockBackend(world), mode: "mainnet", demo: null }, account: ME, locale: "en" });
    await screen.findByTestId("start-step");
    expect(screen.queryByTestId("get-bonds")).toBeNull();
    expect(screen.getByRole("main").textContent).toContain("Bonds are bought with dollars");
  });
});

describe("the yield", () => {
  it("shows one bond today and before, the pace of both, and what the bonds of the account earn", async () => {
    world.faucet(ME, TEST_WALLET_BONDS);
    world.advance(3 * 86_400);
    show(<YieldScreen />);
    expect(await text("bond-value")).toBe("$1,0853");
    await waitFor(async () => expect(await text("chart-caption")).toMatch(/^Hace 30 días valía \$1,08\d\d\.$/));
    expect(screen.getByTestId("value-chart").getAttribute("aria-label")).toMatch(/^Lo que vale un bono, de \$1,08\d\d a \$1,085\d\.$/);
    expect(await text("yield-rate")).toBe("Rinde 2,92% al año");
    // The thirty days grew faster than today's rate, and it is said.
    expect(await text("chart-pace")).toMatch(/^Esos 30 días fueron a un ritmo de unos [34],\d\d% al año\. El de hoy es el de arriba: 2,92%\.$/);
    expect(await text("yield-why")).toContain("a un ritmo de 2,92% al año");
    expect(await text("yield-basis")).toMatch(/^Tienes 1\.000 bonos, que suman \$1\.085,\d\d\. Al ritmo de hoy, 2,92% al año, ganas:$/);
    expect(await text("yield-day")).toBe("+$0,0868");
    expect(await text("yield-month")).toBe("+$2,64");
    expect(await text("yield-year")).toMatch(/^\+\$31,\d\d$/);
    expect(screen.getByRole("main").textContent).not.toContain("menos de un centavo");
  });

  it("repeats neither the chart of the bonds nor what was earned, and leads back to them", async () => {
    world.faucet(ME, TEST_WALLET_BONDS);
    world.advance(3 * 86_400);
    show(<BondsScreen />).unmount();
    show(<YieldScreen />, "en");
    await screen.findByTestId("chart-pace");
    expect(await text("yield-year")).toMatch(/^\+\$31\.\d\d$/);
    expect(screen.queryByTestId("growth")).toBeNull();
    expect(screen.getByRole("main").textContent).not.toMatch(/\$0\.37|less than a cent/);
    expect(screen.getByTestId("back").getAttribute("href")).toBe("/bonds");
  });

  it("shows what a thousand bonds would earn to whoever has none, and says so", async () => {
    show(<YieldScreen />, "en");
    expect(await text("yield-basis")).toBe("You have no bonds yet. With 1,000 bonds, which add up to $1,085.00, at today's pace, 2.92% a year, you would earn:");
    expect([await text("yield-day"), await text("yield-month"), await text("yield-year")]).toEqual(["+$0.0868", "+$2.64", "+$31.68"]);
  });

  it("does not call a fall a pace", async () => {
    world.faucet(ME, TEST_WALLET_BONDS);
    vi.spyOn(MockClient.prototype, "officialValues").mockResolvedValue({
      now: 10 * 86_400,
      values: [
        { nav: 2n * SCALE, timestamp: 0, since: 0 },
        { nav: SCALE, timestamp: 10 * 86_400, since: 10 * 86_400 },
      ],
    });
    show(<YieldScreen />, "en");
    expect(await text("chart-pace")).toBe("It did not go up in that time. Today's pace is the one above: 2.92% a year.");
  });

  it("says so when there is no history, and no figure in its place", async () => {
    world.faucet(ME, TEST_WALLET_BONDS);
    vi.spyOn(MockClient.prototype, "officialValues").mockRejectedValue(new Error("gone"));
    show(<YieldScreen />, "en");
    await waitFor(async () => expect(await text("chart-caption")).toBe("The network has no history to compare with yet."));
    expect(screen.queryByTestId("value-chart")).toBeNull();
  });
});

describe("the way back", () => {
  const back = () => {
    const link = screen.getByTestId("back");
    return [link.getAttribute("href"), link.textContent];
  };

  it.each([
    ["es", "Volver"],
    ["en", "Back"],
  ] as const)("is in the header, and leads in %s to the place the visitor came from", async (locale, name) => {
    world.faucet(ME, TEST_WALLET_BONDS);
    run("deposit", 500);
    run("mint", 100);
    const visit = async (ui: ReactElement, id: string) => {
      const shown = show(ui, locale);
      await screen.findByTestId(id);
      return shown;
    };
    for (const [room, at, href] of [
      [<BondsScreen key="bonds" />, "main-buttons", "/bonds"],
      [<LoanScreen key="loan" />, "main-buttons", "/loan"],
      [<AccountScreen key="account" />, "main-buttons", "/account"],
    ] as const) {
      (await visit(room, at)).unmount();
      for (const [form, submit] of [
        [<MoveScreen key="deposit" kind="deposit" />, "deposit-continue"],
        [<MoveScreen key="withdraw" kind="withdraw" />, "withdraw-continue"],
        [<GetScreen key="get" />, "get-continue"],
        [<GiveBackScreen key="give" />, "give-back-continue"],
      ] as const) {
        const shown = await visit(form, submit);
        expect(back()).toEqual([href, name]);
        expect(within(screen.getByRole("banner")).getByTestId("back")).toBeTruthy();
        shown.unmount();
      }
    }
  });

  it("is the first place after opening a link", async () => {
    vi.resetModules();
    const { useCameFrom } = await import("@/app/ui/places");
    const From = () => <p data-testid="from">{useCameFrom()}</p>;
    render(<From />);
    expect(await text("from")).toBe("/account");
  });
});

describe("a page that was loaded again in the middle of an operation", () => {
  const left = (kind: PendingKind, whole: number, before: number, sentAt = Date.now()) =>
    savePending(tabStore(), { account: ME, kind, amount: BigInt(whole) * SCALE, before: BigInt(before) * SCALE, sentAt });
  beforeEach(() => void world.faucet(ME, TEST_WALLET_BONDS));

  it("says that it is on its way instead of offering the form, and opens the receipt once it is there", async () => {
    left("deposit", 400, 0);
    show(<MoveScreen kind="deposit" />);
    // A page with a way back has its one title in the header, and what it says under it.
    expect((await screen.findByTestId("pending")).textContent).toBe("Bloquear 400 bonos. La red tarda unos segundos en confirmarla. No hace falta repetirla.");
    expect([title(), within(screen.getByRole("banner")).getByRole("heading", { level: 1 }).textContent]).toEqual(["Operación en camino", "Operación en camino"]);
    expect(screen.queryByTestId("deposit-continue")).toBeNull();
    let hash = "";
    act(() => void ({ hash } = run("deposit", 400)));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/receipt/${hash}`), { timeout: 4_000 });
  });

  it("says it on the places too, until the figures do", async () => {
    run("deposit", 100);
    run("mint", 10);
    left("deposit", 400, 100);
    show(<LoanScreen />, "en");
    expect(await text("pending-line")).toBe("On its way: Lock 400 bonds. ");
    act(() => void run("deposit", 400));
    await waitFor(() => expect(screen.queryByTestId("pending-line")).toBeNull(), { timeout: 4_000 });
    expect(await text("aside")).toBe("500 locked");
  });

  it("gives the form back when it can no longer happen", async () => {
    left("mint", 300, 0, Date.now() - 10 * 60_000);
    show(<GetScreen />);
    await waitFor(() => expect(title()).toBe("No se hizo"));
    expect(screen.getByTestId("pending").textContent).toBe("Pedir $300. La red no la recibió a tiempo. Puedes intentarlo otra vez.");
    await userEvent.click(screen.getByTestId("pending-again"));
    expect((await screen.findByTestId<HTMLInputElement>("get-amount")).value).toBe("300");
  });

  it("is not told about somebody else's", async () => {
    savePending(tabStore(), { account: "another", kind: "deposit", amount: SCALE, before: 0n, sentAt: Date.now() });
    show(<MoveScreen kind="deposit" />);
    expect(await screen.findByTestId("deposit-continue")).toBeTruthy();
  });

  it("leaves nothing behind once there was an answer", async () => {
    show(<MoveScreen kind="deposit" />);
    await confirmIt("deposit");
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(window.sessionStorage.getItem("potosi.pending")).toBeNull();
  });
});

describe("the field of an amount", () => {
  it("starts again with every visit", async () => {
    world.faucet(ME, TEST_WALLET_BONDS);
    const first = show(<MoveScreen kind="deposit" />);
    fireEvent.change(await screen.findByTestId("deposit-amount"), { target: { value: "400" } });
    first.unmount();
    show(<MoveScreen kind="deposit" />);
    expect((await screen.findByTestId<HTMLInputElement>("deposit-amount")).value).toBe("1.000");
  });
});

describe("leaving", () => {
  beforeEach(() => void world.faucet(ME, TEST_WALLET_BONDS));
  /** The row of the settings, and not the foot of a page for everybody. */
  const leave = () => within(screen.getByRole("main")).getByTestId("leave");

  it("says first that a test account ends with it, and can be thought over", async () => {
    show(<SettingsScreen />, "en");
    await userEvent.click(leave());
    expect(router.replace).not.toHaveBeenCalled();
    expect(await text("leaving")).toContain("This test account only exists in this tab.");
    await userEvent.click(screen.getByTestId("leave-stay"));
    expect(screen.queryByTestId("leaving")).toBeNull();
    await userEvent.click(leave());
    await userEvent.click(screen.getByTestId("leave-confirm"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
  });

  it("says on testnet that only this browser opens it, and lets a wallet leave at once", async () => {
    const wallet = { networkName: "Testnet", connect: async () => ME, disconnect: vi.fn(), current: (): string | null => null };
    const backend = { ...mockBackend(world), mode: "testnet" as const, demo: null, wallet };
    const test = renderScreen(<SettingsScreen />, { backend, account: ME, locale: "es" });
    await userEvent.click(leave());
    expect(await text("leaving")).toContain("solo se abre desde este navegador");
    test.unmount();
    renderScreen(<SettingsScreen />, { backend: { ...backend, wallet: { ...wallet, current: () => ME } }, account: ME, locale: "es" });
    await userEvent.click(leave());
    expect(wallet.disconnect).toHaveBeenCalledTimes(1);
  });
});
