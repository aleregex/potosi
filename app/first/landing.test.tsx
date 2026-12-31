import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { THEME_KEY } from "@/app/ui/theme-script";
import { LANG_COOKIE, isLocale } from "@/lib/i18n";
import { COPY } from "@/lib/i18n/load";
import { TEST_ACCOUNT, renderScreen } from "@/tests/render";
import { EnterScreen } from "./enter-screen";
import { LoginScreen } from "./login-screen";

let path = "/";
vi.mock("next/navigation", () => ({ usePathname: () => path, useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const root = document.documentElement;
const forget = () => {
  window.localStorage.clear();
  delete root.dataset.theme;
  document.cookie = `${LANG_COOKIE}=; path=/; max-age=0`;
};
beforeEach(() => {
  path = "/";
  forget();
});
afterEach(forget);

const header = () => within(screen.getByRole("banner"));

describe.each([
  ["the first screen", "/", <EnterScreen key="enter" />],
  ["the login", "/login", <LoginScreen key="login" />],
] as const)("the light and the language on %s", (_, at, ui) => {
  beforeEach(() => {
    path = at;
  });

  it.each([
    ["without an account", null],
    ["with one", TEST_ACCOUNT],
  ])("are in its header %s, each with a name", (_, account) => {
    renderScreen(ui, { account });
    // The login is behind the line that says what happens when there is an account already.
    expect(header().getByTestId("theme").getAttribute("aria-label")).toBe("Dark mode");
    expect(header().getByTestId("language").getAttribute("aria-label")).toBe("Language: English");
    const choices = (["es", "en", "pt"] as const).map((code) => header().getByTestId(`language-${code}`));
    expect(choices.map((link) => link.getAttribute("href"))).toEqual(["es", "en", "pt"].map((code) => (at === "/" ? `/${code}` : `/${code}${at}`)));
    expect(choices.map((link) => link.getAttribute("aria-current"))).toEqual([null, "true", null]);
  });
});

describe("the controls of the first screen", () => {
  it("turn the page dark and keep it where the settings do", () => {
    renderScreen(<EnterScreen />, { account: null });
    fireEvent.click(header().getByTestId("theme"));
    expect([root.dataset.theme, window.localStorage.getItem(THEME_KEY)]).toEqual(["dark", "dark"]);
    fireEvent.click(header().getByTestId("theme"));
    expect([root.dataset.theme, window.localStorage.getItem(THEME_KEY)]).toEqual(["light", "light"]);
  });

  it.each(["es", "pt"] as const)("lead to the same page in %s, which is kept for the next visit", (code) => {
    const shown = renderScreen(<EnterScreen />, { account: null });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(COPY.en.enter.title);
    const link = header().getByTestId<HTMLAnchorElement>(`language-${code}`);
    // The texts come from the server with the page the link leads to; there is none here, so the page is drawn as it would send it.
    link.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(link);
    const kept = document.cookie.split("; ").find((one) => one.startsWith(`${LANG_COOKIE}=`))?.split("=")[1];
    expect([kept, link.pathname]).toEqual([code, `/${code}`]);
    shown.unmount();
    renderScreen(<EnterScreen />, { account: null, locale: isLocale(kept) ? kept : "en" });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(COPY[code].enter.title);
    expect(header().getByTestId(`language-${code}`).getAttribute("aria-current")).toBe("true");
  });
});
