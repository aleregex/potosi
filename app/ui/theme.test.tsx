import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderScreen } from "@/tests/render";
import { ThemeSwitch } from "./theme";
import { THEME_KEY, THEME_SCRIPT } from "./theme-script";

const root = document.documentElement;
let system: { matches: boolean; listeners: Set<() => void> };

beforeEach(() => {
  window.localStorage.clear();
  delete root.dataset.theme;
  system = { matches: false, listeners: new Set() };
  vi.stubGlobal("matchMedia", () => ({
    get matches() {
      return system.matches;
    },
    addEventListener: (_: string, listener: () => void) => system.listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => system.listeners.delete(listener),
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete root.dataset.theme;
});

const button = () => screen.getByRole("button", { name: "Dark mode" });
const pressed = () => button().getAttribute("aria-pressed");
/** What the browser does with the script in the head. */
const runScript = () => new Function(THEME_SCRIPT)();

describe("the light of the page", () => {
  it("follows the system until something is chosen, also when the system changes", () => {
    system.matches = true;
    renderScreen(<ThemeSwitch />);
    expect(pressed()).toBe("true");
    expect(root.dataset.theme).toBeUndefined();
    system.matches = false;
    act(() => system.listeners.forEach((listener) => listener()));
    expect(pressed()).toBe("false");
    expect(window.localStorage.getItem(THEME_KEY)).toBeNull();
  });

  it("turns with one press and is kept for the next visit, which starts with it", () => {
    const shown = renderScreen(<ThemeSwitch />);
    fireEvent.click(button());
    expect([root.dataset.theme, pressed(), window.localStorage.getItem(THEME_KEY)]).toEqual(["dark", "true", "dark"]);
    shown.unmount();
    delete root.dataset.theme;
    runScript();
    expect(root.dataset.theme).toBe("dark");
    renderScreen(<ThemeSwitch />);
    fireEvent.click(button());
    expect([root.dataset.theme, pressed(), window.localStorage.getItem(THEME_KEY)]).toEqual(["light", "false", "light"]);
  });

  it("sets nothing for a first visit, nor from a value that is not a light", () => {
    runScript();
    expect(root.dataset.theme).toBeUndefined();
    window.localStorage.setItem(THEME_KEY, "purple");
    runScript();
    expect(root.dataset.theme).toBeUndefined();
  });
});
