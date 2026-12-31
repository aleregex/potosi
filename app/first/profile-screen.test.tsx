import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MockWorld, mockBackend } from "@/lib/potosi";
import { renderScreen, TEST_ACCOUNT } from "@/tests/render";
import { Inside } from "@/app/ui/inside";
import { ProfileScreen } from "./profile-screen";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ usePathname: () => "/profile", useRouter: () => router }));

const profile = (
  <Inside>
    <ProfileScreen />
  </Inside>
);
const LONG = "GCHRISTESTTESTTESTTESTTESTTESTTESTTESTTESTTESTTEST7GZA4Q";

beforeEach(() => {
  router.replace.mockClear();
  delete document.documentElement.dataset.theme;
  window.localStorage.clear();
});

const sheet = () => screen.getByTestId<HTMLDialogElement>("sheet");
const hrefs = (where: HTMLElement) => within(where).getAllByRole("link").map((link) => link.getAttribute("href"));

describe("the profile", () => {
  it("says who is here and on which network, and copies the address", async () => {
    const user = userEvent.setup();
    renderScreen(profile);
    expect((await screen.findByTestId("profile-address")).textContent).toBe(TEST_ACCOUNT);
    expect(screen.getByTestId("profile-kind").textContent).toBe("Test account");
    expect(screen.getByTestId("profile-network").textContent).toBe("Simulation");
    await user.click(screen.getByRole("button", { name: "Copy the address" }));
    await waitFor(() => expect(screen.getByTestId("profile-copied").textContent).toBe("Copied"));
    expect(await navigator.clipboard.readText()).toBe(TEST_ACCOUNT);
    // Nobody else holds the key of a test account.
    expect(screen.queryByTestId("profile-info")).toBeNull();
  });

  it("shows the two ends of a long address, names the whole of it and copies the whole of it", async () => {
    const user = userEvent.setup();
    renderScreen(profile, { backend: mockBackend(new MockWorld()), account: LONG });
    const address = await screen.findByTestId("profile-address");
    expect(address.textContent).toBe(`${LONG.slice(0, 6)}…${LONG.slice(-6)}`);
    expect([address.title, address.getAttribute("aria-label")]).toEqual([LONG, LONG]);
    await user.click(screen.getByTestId("profile-copy"));
    await waitFor(async () => expect(await navigator.clipboard.readText()).toBe(LONG));
  });

  it("shows the whole address, selected, where the browser does not let it be copied", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValueOnce(new Error("refused"));
    renderScreen(profile, { backend: mockBackend(new MockWorld()), account: LONG });
    await user.click(await screen.findByTestId("profile-copy"));
    expect((await screen.findByTestId("profile-whole")).textContent).toBe(LONG);
    expect(window.getSelection()!.toString()).toBe(LONG);
  });

  it("is one list, in this order, with the way out at its end", async () => {
    renderScreen(profile);
    await screen.findByTestId("leave");
    const main = screen.getByRole("main");
    const rows = [...main.querySelectorAll<HTMLElement>("a, button")].map(({ dataset }) => dataset.testid);
    expect(rows).toEqual(["profile-copy", "profile-theme", "profile-language", "go-how", "profile-yield", "profile-about", "profile-check", "leave"]);
    expect(within(main).getAllByRole("heading")).toHaveLength(1);
  });

  it("changes the light with a press, and says which one it is", async () => {
    renderScreen(profile);
    const theme = await screen.findByTestId("profile-theme");
    expect(theme.textContent).toBe("ThemeDay");
    fireEvent.click(theme);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(theme.textContent).toBe("ThemeNight");
    fireEvent.click(theme);
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("offers the languages in a sheet, and the one in use only closes it", async () => {
    renderScreen(profile);
    const row = await screen.findByTestId("profile-language");
    expect(row.textContent).toBe("LanguageEnglish");
    fireEvent.click(row);
    expect(sheet().open).toBe(true);
    expect(["es", "en", "pt"].map((code) => within(sheet()).getByTestId(`profile-language-${code}`).getAttribute("href"))).toEqual(["/es/profile", "/en/profile", "/pt/profile"]);
    expect(screen.getByTestId("profile-language-en").getAttribute("aria-current")).toBe("true");
    fireEvent.click(screen.getByTestId("profile-language-en"));
    expect(sheet().open).toBe(false);
  });

  it("leads to everything that is not a place of its own, and explains Potosí over the page", async () => {
    renderScreen(profile);
    await screen.findByTestId("profile-address");
    expect(hrefs(screen.getByRole("main"))).toEqual(["/yield", "/about"]);
    fireEvent.click(screen.getByTestId("profile-check"));
    expect(sheet().open).toBe(true);
    expect(hrefs(sheet())).toEqual(["/proof", "/accounts", "/break-it", "/advanced"]);
    fireEvent.click(screen.getByTestId("sheet-close"));
    fireEvent.click(screen.getByTestId("go-how"));
    expect(sheet().open).toBe(true);
    expect(within(sheet()).getByTestId("how-strip")).toBeTruthy();
  });

  it("has the one way out of the account, which asks before a test account is lost", async () => {
    renderScreen(profile);
    fireEvent.click(await screen.findByTestId("leave"));
    expect(within(screen.getByRole("main")).getByTestId("leaving")).toBeTruthy();
    expect(screen.getByTestId("leave-confirm")).toBeTruthy();
  });

  it("without an account sends the visitor back to the first screen", async () => {
    renderScreen(profile, { account: null });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(screen.queryByTestId("leave")).toBeNull();
  });
});
