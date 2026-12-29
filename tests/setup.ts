import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

afterEach(() => {
  cleanup();
});

// Component tests run as for a visitor who asked for less motion: a number is
// its new value at once instead of counting to it. Node tests have no window.
if (typeof window !== "undefined") {
  window.matchMedia = (query: string) =>
    ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }) as unknown as MediaQueryList;

  // jsdom has the element and not its methods. Only what a browser does with
  // Esc is done here; keeping the focus inside is checked in tests/e2e/sheet.spec.ts.
  const { prototype } = window.HTMLDialogElement;
  const onEscape = function (this: HTMLDialogElement, event: KeyboardEvent) {
    if (event.key === "Escape" && this.dispatchEvent(new Event("cancel", { cancelable: true }))) this.close();
  };
  prototype.showModal = function () {
    this.open = true;
    this.addEventListener("keydown", onEscape);
  };
  prototype.close = function () {
    if (!this.open) return;
    this.open = false;
    this.removeEventListener("keydown", onEscape);
    this.dispatchEvent(new Event("close"));
  };
}
