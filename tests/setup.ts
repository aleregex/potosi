import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, afterEach, expect, vi } from "vitest";
import { cleanup } from "@testing-library/react";
import { takeAttempts } from "./network-guard.mjs";

afterEach(() => {
  cleanup();
});

// No test reaches a host other than this machine: tests/network-guard.mjs says how and how far.
// Each test file has its own record of the attempts, which its Node children write to as well.
process.env.POTOSI_NETWORK_LOG = join(tmpdir(), `potosi-network-${process.pid}-${Math.random().toString(36).slice(2)}`);
process.env.GIT_ALLOW_PROTOCOL = "file";
const preload = `--import=${pathToFileURL(resolve(import.meta.dirname, "network-guard.mjs")).href}`;
if (!process.env.NODE_OPTIONS?.includes(preload)) process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ""} ${preload}`.trim();

function noAttempts(): void {
  const attempts = takeAttempts();
  if (attempts.length > 0) throw new Error(`a unit test tried to reach the network: ${[...new Set(attempts)].join(", ")}`);
}
afterEach(noAttempts);
// For what was tried in a beforeAll or an afterAll.
afterAll(noAttempts);

// Its 150 random sequences are work and not waiting: on a busy machine they pass the usual 5 seconds.
// The limit is here because docs/evidence/mutation.json holds the hash of that file.
if (expect.getState().testPath?.replaceAll("\\", "/").endsWith("lib/potosi/__tests__/world.test.ts")) vi.setConfig({ testTimeout: 60_000 });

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
