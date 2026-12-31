import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MockWorld, TEST_WALLET_BONDS, mockBackend } from "@/lib/potosi";
import { TEST_ACCOUNT, renderScreen } from "@/tests/render";
import { Inside } from "@/app/ui/inside";
import { SettingsScreen } from "./settings-screen";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ usePathname: () => "/settings", useRouter: () => router }));

const settings = (
  <Inside>
    <SettingsScreen />
  </Inside>
);

beforeEach(() => {
  router.replace.mockClear();
  delete document.documentElement.dataset.theme;
  window.localStorage.clear();
});

const sheet = () => screen.getByTestId<HTMLDialogElement>("sheet");
const hrefs = (where: HTMLElement) => within(where).getAllByRole("link").map((link) => link.getAttribute("href"));

describe("the settings", () => {
  it("are one list, in this order, with a way back in the header, no bar, and the way out at the end", async () => {
    renderScreen(settings);
    await screen.findByTestId("leave");
    const main = screen.getByRole("main");
    const rows = [...main.querySelectorAll<HTMLElement>("a, button")].map(({ dataset }) => dataset.testid);
    expect(rows).toEqual(["settings-profile", "settings-theme", "settings-language", "go-how", "settings-about", "settings-proof", "settings-accounts", "settings-break-it", "settings-advanced", "get-bonds", "leave"]);
    expect(within(main).getAllByRole("heading", { level: 1 }).map(({ textContent }) => textContent)).toEqual(["Profile and settings"]);
    expect(within(screen.getByRole("banner")).getByTestId("back").getAttribute("href")).toBe("/account");
    for (const id of ["place-bar", "place-links", "go-settings"]) expect(screen.queryByTestId(id)).toBeNull();
    // Nothing here is the main thing to do.
    expect([...main.querySelectorAll<HTMLElement>("a, button")].filter(({ className }) => className.includes("bg-primary"))).toEqual([]);
  });

  it("give free test bonds, the only place that does, and say how many bonds there are", async () => {
    const world = new MockWorld();
    renderScreen(settings, { world });
    const button = await screen.findByTestId("get-bonds");
    expect([button.textContent, screen.getByTestId("settings-bonds").textContent]).toEqual(["Get 1,000 test bonds", "0 bonds"]);
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByTestId("settings-bonds").textContent).toBe("1,000 bonds"));
    expect(world.balances(TEST_ACCOUNT).bond).toBe(TEST_WALLET_BONDS);
  });

  it("give none where there is no faucet", async () => {
    renderScreen(settings, { backend: { ...mockBackend(new MockWorld()), mode: "mainnet", demo: null } });
    await screen.findByTestId("leave");
    expect(screen.queryByTestId("settings-test-bonds")).toBeNull();
  });

  it("turn the light with a switch, which says whether it is on", async () => {
    renderScreen(settings);
    const theme = await screen.findByRole("switch", { name: "Dark mode" });
    expect(theme.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(theme);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(theme.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(theme);
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(theme.getAttribute("aria-checked")).toBe("false");
  });

  it("offers the languages in a sheet, and the one in use only closes it", async () => {
    renderScreen(settings);
    const row = await screen.findByTestId("settings-language");
    expect(row.textContent).toBe("LanguageEnglish");
    fireEvent.click(row);
    expect(sheet().open).toBe(true);
    expect(["es", "en", "pt"].map((code) => within(sheet()).getByTestId(`settings-language-${code}`).getAttribute("href"))).toEqual(["/es/settings", "/en/settings", "/pt/settings"]);
    expect(screen.getByTestId("settings-language-en").getAttribute("aria-current")).toBe("true");
    fireEvent.click(screen.getByTestId("settings-language-en"));
    expect(sheet().open).toBe(false);
  });

  it("lead to what there is to read and to check, and explain Potosí over the page", async () => {
    renderScreen(settings);
    await screen.findByTestId("settings-theme");
    expect(hrefs(screen.getByRole("main"))).toEqual(["/about", "/proof", "/accounts", "/break-it", "/advanced"]);
    fireEvent.click(screen.getByTestId("go-how"));
    expect(sheet().open).toBe(true);
    expect(within(sheet()).getByTestId("how-strip").querySelectorAll("svg")).toHaveLength(3);
    // How the bonds earn is a page of its own, and its way back is here.
    fireEvent.click(within(sheet()).getByTestId("how-yield"));
    expect(router.push).toHaveBeenCalledWith("/yield");
  });

  it("has the one way out of the account, which asks before a test account is lost", async () => {
    renderScreen(settings);
    fireEvent.click(await screen.findByTestId("leave"));
    expect(within(screen.getByRole("main")).getByTestId("leaving")).toBeTruthy();
    expect(screen.getByTestId("leave-confirm")).toBeTruthy();
  });

  it("without an account sends the visitor back to the first screen", async () => {
    renderScreen(settings, { account: null });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(screen.queryByTestId("leave")).toBeNull();
  });
});
