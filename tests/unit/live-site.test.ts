// @vitest-environment node
import { describe, expect, it } from "vitest";
import { attacksInSource, siteFigures, siteState, type SiteState } from "../../scripts/lib/live-site";
import { BREAK_IT_SCREEN, read } from "../../scripts/lib/readme-pages";

const figures = (state: SiteState) => siteFigures({ checkedAt: "2026-12-27T10:00:00Z", url: "https://a.b", state }, "six");
const old: SiteState = { oneTap: false, proof: false, accounts: true, attacks: "five" };

describe("the published site", () => {
  it("is described by what its pages answer", async () => {
    const pages: Record<string, { status: number; text: string }> = {
      "/": { status: 200, text: "Start with a test account" },
      "/proof": { status: 404, text: "" },
      "/accounts": { status: 200, text: "" },
      "/break-it": { status: 200, text: "Try five attacks and see" },
    };
    expect(await siteState(async (path) => pages[path])).toEqual({ oneTap: true, proof: false, accounts: true, attacks: "five" });
  });

  it("is said to be behind, with what it lacks and the day", () => {
    const text = figures(old);
    expect(text["site-state"]).toContain("27 December 2026, it did not have: the button for a test account, `/proof`, six attacks in Break It (it had five).");
    expect(text["site-proof"]).toContain("404");
    expect(text["site-attacks"]).toBe("the published site had five on 27 December 2026");
  });

  it("is said to have everything only when it has", () => {
    const text = figures({ oneTap: true, proof: true, accounts: true, attacks: "six" });
    expect(text["site-state"]).toContain("it had the button for a test account, `/proof`, `/accounts` and six attacks");
    expect(text["site-proof"]).toBe("it answered on 27 December 2026");
  });

  it("is compared with the attacks of the screen in this repository", () => {
    expect(attacksInSource(read(BREAK_IT_SCREEN))).toBe("six");
    expect(() => attacksInSource("")).toThrow("no longer says");
  });
});
