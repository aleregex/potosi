/** The first three steps, the yield, the way back, what a reload finds, and leaving. */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MockClient, MockWorld, SCALE, TEST_WALLET_BONDS, mockBackend, savePending, tabStore, type Locale, type PendingKind } from "@/lib/potosi";
import { renderScreen } from "@/tests/render";
import { AccountScreen } from "./account-screen";
import { BondsScreen } from "./bonds-screen";
import { DollarsScreen } from "./dollars-screen";
import { GetScreen } from "./get-screen";
import { GiveBackScreen } from "./give-back-screen";
import { MoveScreen } from "./move-screen";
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
const heavy = () => [...screen.getByRole("main").querySelectorAll<HTMLElement>("a, button")].filter(({ className }) => className.includes("bg-ink")).map(({ dataset }) => dataset.testid);

describe("the first three steps", () => {
  it.each([
    ["es", ["Paso 1 de 3", "Paso 2 de 3", "Paso 3 de 3"], ["Primero, recibe unos bonos.", "Ya tienes 1.000 bonos.", "Ya están guardados. Ahora saca dólares."], ["Antes0 bonosAhora1.000 bonos", "Guardados en Potosí: 0 bonos → 1.000 bonos"]],
    ["en", ["Step 1 of 3", "Step 2 of 3", "Step 3 of 3"], ["First, get some bonds.", "You now have 1,000 bonds.", "They are deposited. Now take out dollars."], ["Before0 bondsNow1,000 bonds", "Deposited in Potosí: 0 bonds → 1,000 bonds"]],
  ] as const)("lead in %s from no bonds to the receipt, with one button each and what changed", async (locale, steps, titles, changes) => {
    show(<StartScreen />, locale);
    expect(await text("start-step")).toBe(steps[0]);
    expect(title()).toBe(titles[0]);
    expect(heavy()).toEqual(["get-bonds"]);
    expect(screen.getByTestId("start-skip").getAttribute("href")).toBe("/account");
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
    expect(heavy()).toEqual(["get-submit"]);
    expect(router.replace).not.toHaveBeenCalled();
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
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/account"));
  });

  it("stay on the last one, with the reason, when it fails", async () => {
    world.faucet(ME, TEST_WALLET_BONDS);
    run("deposit", 1_000);
    vi.spyOn(MockClient.prototype, "submit").mockRejectedValue(new Error("no"));
    show(<StartScreen />);
    await userEvent.click(await screen.findByTestId("get-submit"));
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
    await waitFor(async () => expect(await text("yield-since")).toBe("+$0,37"));
    expect(await text("yield-day")).toBe("+$0,0868");
    expect(await text("yield-month")).toBe("+$2,64");
    expect(await text("yield-year")).toMatch(/^\+\$31,\d\d$/);
    expect(screen.getByRole("main").textContent).not.toContain("menos de un centavo");
  });

  it("says nothing of what was earned while it is not a cent yet", async () => {
    world.faucet(ME, TEST_WALLET_BONDS);
    show(<YieldScreen />, "en");
    await screen.findByTestId("chart-pace");
    expect(await text("yield-year")).toBe("+$31.68");
    expect(screen.queryByTestId("yield-since")).toBeNull();
    expect(screen.getByRole("main").textContent).not.toContain("less than a cent");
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
    expect(screen.queryByTestId("yield-since")).toBeNull();
    expect(screen.queryByTestId("value-chart")).toBeNull();
  });
});

describe("the way back", () => {
  const back = () => {
    const link = screen.getByTestId("back");
    return [link.getAttribute("href"), link.textContent];
  };

  it.each([
    ["es", "←Tus bonos", "←Tus dólares", "←Tu cuenta"],
    ["en", "←Your bonds", "←Your dollars", "←Your account"],
  ] as const)("leads in %s to the room the visitor came from", async (locale, bonds, dollars, account) => {
    world.faucet(ME, TEST_WALLET_BONDS);
    run("deposit", 500);
    run("mint", 100);
    const visit = async (ui: ReactElement, id: string) => {
      const shown = show(ui, locale);
      await screen.findByTestId(id);
      return shown;
    };
    for (const [room, at, href, name] of [
      [<BondsScreen key="bonds" />, "kept-bonds", "/bonds", bonds],
      [<DollarsScreen key="dollars" />, "owed", "/dollars", dollars],
      [<AccountScreen key="account" />, "rows", "/account", account],
    ] as const) {
      (await visit(room, at)).unmount();
      for (const [form, submit] of [
        [<MoveScreen key="deposit" kind="deposit" />, "deposit-submit"],
        [<MoveScreen key="withdraw" kind="withdraw" />, "withdraw-submit"],
        [<GetScreen key="get" />, "get-submit"],
        [<GiveBackScreen key="give" />, "give-back-submit"],
      ] as const) {
        const shown = await visit(form, submit);
        expect(back()).toEqual([href, name]);
        shown.unmount();
      }
    }
  });

  it("is the account after opening a link", async () => {
    vi.resetModules();
    const { useCameFrom } = await import("@/app/ui/frame");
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
    expect((await screen.findByTestId("pending")).textContent).toBe("Tu operación está en camino.Guardar 400 bonos. La red tarda unos segundos en confirmarla. No hace falta repetirla.");
    expect(screen.queryByTestId("deposit-submit")).toBeNull();
    let hash = "";
    act(() => void ({ hash } = run("deposit", 400)));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/receipt/${hash}`), { timeout: 4_000 });
  });

  it("says it on the account too, until the figures do", async () => {
    left("deposit", 400, 0);
    show(<AccountScreen />, "en");
    expect(await text("pending-line")).toBe("On its way: Deposit 400 bonds. ");
    act(() => void run("deposit", 400));
    await waitFor(() => expect(screen.queryByTestId("pending-line")).toBeNull(), { timeout: 4_000 });
    expect(await text("row-bonds-text")).toContain("400 bonds deposited");
  });

  it("gives the form back when it can no longer happen", async () => {
    left("mint", 300, 0, Date.now() - 10 * 60_000);
    show(<GetScreen />);
    await waitFor(() => expect(title()).toBe("Esa operación no se hizo."));
    await userEvent.click(screen.getByTestId("pending-again"));
    expect(await text("get-submit")).toBe("Sacar $300");
  });

  it("is not told about somebody else's", async () => {
    savePending(tabStore(), { account: "another", kind: "deposit", amount: SCALE, before: 0n, sentAt: Date.now() });
    show(<MoveScreen kind="deposit" />);
    expect(await screen.findByTestId("deposit-submit")).toBeTruthy();
  });

  it("leaves nothing behind once there was an answer", async () => {
    show(<MoveScreen kind="deposit" />);
    await userEvent.click(await screen.findByTestId("deposit-submit"));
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

  it("says first that a test account ends with it, and can be thought over", async () => {
    show(<AccountScreen />, "en");
    await screen.findByTestId("rows");
    await userEvent.click(screen.getByTestId("leave"));
    expect(router.replace).not.toHaveBeenCalled();
    expect(await text("leaving")).toContain("This test account only exists in this tab.");
    await userEvent.click(screen.getByTestId("leave-stay"));
    expect(screen.queryByTestId("leaving")).toBeNull();
    await userEvent.click(screen.getByTestId("leave"));
    await userEvent.click(screen.getByTestId("leave-confirm"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
  });

  it("says on testnet that only this browser opens it, and lets a wallet leave at once", async () => {
    const wallet = { networkName: "Testnet", connect: async () => ME, disconnect: vi.fn(), current: (): string | null => null };
    const backend = { ...mockBackend(world), mode: "testnet" as const, demo: null, wallet };
    const test = renderScreen(<AccountScreen />, { backend, account: ME, locale: "es" });
    await screen.findByTestId("rows");
    await userEvent.click(screen.getByTestId("leave"));
    expect(await text("leaving")).toContain("solo se abre desde este navegador");
    test.unmount();
    renderScreen(<AccountScreen />, { backend: { ...backend, wallet: { ...wallet, current: () => ME } }, account: ME, locale: "es" });
    await screen.findByTestId("rows");
    await userEvent.click(within(screen.getByRole("contentinfo")).getByTestId("leave"));
    expect(wallet.disconnect).toHaveBeenCalledTimes(1);
  });
});
