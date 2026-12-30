import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderScreen, TEST_ACCOUNT } from "@/tests/render";
import { ProfileScreen } from "./profile-screen";

vi.mock("next/navigation", () => ({ usePathname: () => "/profile", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

beforeEach(() => {
  delete document.documentElement.dataset.theme;
  window.localStorage.clear();
});

const links = () => within(screen.getByRole("main")).getAllByRole("link").map((link) => link.getAttribute("href"));

describe("the profile", () => {
  it("says who is here and on which network, and copies the address", async () => {
    const user = userEvent.setup();
    renderScreen(<ProfileScreen />);
    expect((await screen.findByTestId("profile-address")).textContent).toBe(TEST_ACCOUNT);
    expect(screen.getByTestId("profile-kind").textContent).toBe("Test account of this browser");
    expect(screen.getByTestId("profile-network").textContent).toBe("Simulation");
    await user.click(screen.getByTestId("profile-copy"));
    await waitFor(() => expect(screen.getByTestId("profile-copy").textContent).toBe("Copied"));
    expect(await navigator.clipboard.readText()).toBe(TEST_ACCOUNT);
  });

  it("changes the light and offers the languages", async () => {
    renderScreen(<ProfileScreen />);
    fireEvent.click(await screen.findByTestId("theme-dark"));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(["theme-light", "theme-dark"].map((id) => screen.getByTestId(id).getAttribute("aria-pressed"))).toEqual(["false", "true"]);
    expect(["es", "en", "pt"].map((code) => screen.getByTestId(`profile-language-${code}`).getAttribute("href"))).toEqual(["/es/profile", "/en/profile", "/pt/profile"]);
  });

  it("leads to everything that is not a place of its own, and explains Potosí over the page", async () => {
    renderScreen(<ProfileScreen />);
    await screen.findByTestId("profile-address");
    for (const path of ["/yield", "/about", "/proof", "/accounts", "/break-it", "/advanced"]) expect(links()).toContain(path);
    fireEvent.click(screen.getByTestId("go-how"));
    expect(screen.getByTestId<HTMLDialogElement>("sheet").open).toBe(true);
    expect(within(screen.getByTestId("sheet")).getByTestId("how-strip")).toBeTruthy();
  });

  it("has the one way out of the account, which asks before a test account is lost", async () => {
    renderScreen(<ProfileScreen />);
    fireEvent.click(await screen.findByTestId("leave"));
    expect(within(screen.getByRole("main")).getByTestId("leaving")).toBeTruthy();
    expect(screen.getByTestId("leave-confirm")).toBeTruthy();
  });

  it("without an account keeps the settings and leads to the start", async () => {
    renderScreen(<ProfileScreen />, { account: null });
    expect((await screen.findByTestId("profile-enter")).getAttribute("href")).toBe("/");
    expect(screen.queryByTestId("leave")).toBeNull();
    expect(screen.getByTestId("theme-light")).toBeTruthy();
  });
});
