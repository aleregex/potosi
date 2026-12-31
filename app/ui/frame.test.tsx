import { existsSync, readdirSync } from "node:fs";
import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import PlacesLayout from "@/app/[lang]/(first)/(inside)/(places)/layout";
import InsideLayout from "@/app/[lang]/(first)/(inside)/layout";
import { Page } from "@/app/first/parts";
import { SettingsScreen } from "@/app/first/settings-screen";
import { renderScreen } from "@/tests/render";
import { AdvancedFrame } from "./advanced-frame";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSelectedLayoutSegment: () => "about" }));

const forEverybody = <Page>what the page says</Page>;
const ofAnAccount = <InsideLayout>{forEverybody}</InsideLayout>;
const ofAPlace = <InsideLayout><PlacesLayout>{forEverybody}</PlacesLayout></InsideLayout>;
/** What is around a page: its two controls, and what its foot leads to. */
const around = () => {
  const header = within(screen.getByRole("banner"));
  const foot = screen.queryByRole("contentinfo");
  return {
    controls: ["theme", "language"].filter((id) => header.queryByTestId(id) !== null),
    foot: foot && within(foot).getAllByRole("link").map((link) => link.getAttribute("href")),
  };
};
const BOTH = ["theme", "language"];
const FOOT = ["/advanced", "/break-it", "/about"];

describe("what is around a page", () => {
  it("is the brand, the places and the profile in the three places", () => {
    renderScreen(ofAPlace);
    expect(around()).toEqual({ controls: [], foot: null });
    for (const id of ["brand", "place-links", "place-bar", "go-settings"]) expect(screen.getByTestId(id)).toBeTruthy();
  });

  it("is only the brand on the other pages of an account, with no bar", () => {
    renderScreen(ofAnAccount);
    expect(around()).toEqual({ controls: [], foot: null });
    expect(screen.getByTestId("brand")).toBeTruthy();
    for (const id of ["place-links", "place-bar", "go-settings"]) expect(screen.queryByTestId(id)).toBeNull();
  });

  it("is that for every page which only an account has, and for no other", () => {
    const pages = (folder: string) => readdirSync(folder).filter((name) => /^[a-z-]+$/.test(name) && existsSync(`${folder}/${name}`)).sort();
    expect(pages("app/[lang]/(first)/(inside)")).toEqual(["buy", "deposit", "free", "get", "give-back", "movements", "receipt", "refused", "settings", "start", "withdraw", "yield"]);
    expect(pages("app/[lang]/(first)/(inside)/(places)")).toEqual(["account", "bonds", "loan"]);
    expect(pages("app/[lang]/(first)")).toEqual(["accounts", "login", "proof"]);
  });

  it("is the light, the language and the foot for whoever has no account", () => {
    renderScreen(forEverybody, { account: null });
    expect(around()).toEqual({ controls: BOTH, foot: FOOT });
  });

  it("keeps the foot on the pages for everybody once there is an account, and the light and the language are in its settings", () => {
    renderScreen(forEverybody);
    expect(around()).toEqual({ controls: [], foot: FOOT });
  });

  it("is the same rule on the Advanced pages", () => {
    const inside = renderScreen(<AdvancedFrame>words</AdvancedFrame>);
    expect(around()).toEqual({ controls: [], foot: FOOT });
    inside.unmount();
    renderScreen(<AdvancedFrame>words</AdvancedFrame>, { account: null });
    expect(around()).toEqual({ controls: BOTH, foot: FOOT });
  });

  it("does not show for a moment, on the page of an account, what goes away once the account is read", () => {
    renderScreen(ofAnAccount, { account: null });
    // Only a browser without scripts sees them, where nobody is taken away.
    for (const part of [screen.getByTestId("header-controls").parentElement!, screen.getByRole("contentinfo", { hidden: true })]) expect(part.className).toContain("hidden [@media(scripting:none)]:block");
  });

  it("has a way back and no bar on About, with an account and without one", () => {
    for (const [account, to] of [[undefined, "/settings"], [null, "/"]] as const) {
      const shown = renderScreen(<AdvancedFrame>words</AdvancedFrame>, { account });
      expect(within(screen.getByRole("banner")).getByTestId("back").getAttribute("href")).toBe(to);
      expect(screen.queryByTestId("place-bar")).toBeNull();
      shown.unmount();
    }
  });

  it("loses no destination: the settings lead to all that the foot does", async () => {
    renderScreen(<InsideLayout><SettingsScreen /></InsideLayout>);
    await screen.findByTestId("settings-advanced");
    const all = screen.getAllByRole("link", { hidden: true }).map((link) => link.getAttribute("href"));
    for (const href of FOOT) expect(all).toContain(href);
    expect(screen.getByTestId("leave")).toBeTruthy();
  });
});
