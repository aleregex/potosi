// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { modeIn, requireMode } from "../../scripts/lib/built-mode";

const page = (mode: string) => `<!DOCTYPE html><html lang="es" data-potosi-mode="${mode}" class="x"><body>data-potosi-mode="other"</body></html>`;

describe("the mode an app was built in", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is read from the html tag", () => {
    expect(modeIn(page("mock"))).toBe("mock");
    expect(modeIn(page("testnet"))).toBe("testnet");
    expect(modeIn('<html lang="es"><body data-potosi-mode="mock"></body></html>')).toBeNull();
  });

  it("stops whoever expected the other one", async () => {
    vi.stubGlobal("fetch", async () => new Response(page("testnet")));
    await expect(requireMode("http://localhost:1", "testnet")).resolves.toBeUndefined();
    await expect(requireMode("http://localhost:1", "mock")).rejects.toThrow(/built in testnet mode, not in mock mode/);
  });
});
