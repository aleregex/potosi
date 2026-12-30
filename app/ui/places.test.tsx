import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderScreen } from "@/tests/render";
import { PlaceBar } from "./places";

const path = vi.hoisted(() => ({ now: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => path.now }));

beforeEach(() => {
  path.now = "/";
});

const links = () => within(screen.getByRole("navigation", { name: "Sections" })).getAllByRole("link");
const here = () => links().filter((link) => link.getAttribute("aria-current") === "page").map(({ textContent }) => textContent);

describe("the bar of places", () => {
  it("leads to the account and what it earns, and without one to the start", () => {
    const shown = renderScreen(<PlaceBar />);
    expect(links().map((link) => [link.textContent, link.getAttribute("href")])).toEqual([["Account", "/account"], ["Earnings", "/yield"], ["Proof", "/proof"], ["More", "/advanced"]]);
    shown.unmount();
    renderScreen(<PlaceBar />, { account: null });
    expect(links().map((link) => [link.textContent, link.getAttribute("href")])).toEqual([["Home", "/"], ["Proof", "/proof"], ["More", "/advanced"]]);
  });

  it.each([
    ["/account", ["Account"]],
    ["/get", ["Account"]],
    ["/receipt/abc", ["Account"]],
    ["/yield", ["Earnings"]],
    ["/proof", ["Proof"]],
    ["/accounts", ["Proof"]],
    ["/advanced", ["More"]],
    ["/vault", ["More"]],
    // On the server the address names the language.
    ["/es/account", ["Account"]],
    ["/", []],
  ])("marks where %s is", (pathname, marked) => {
    path.now = pathname;
    renderScreen(<PlaceBar />);
    expect(here()).toEqual(marked);
  });

  it("marks no place of an account for a visitor without one", () => {
    path.now = "/account";
    renderScreen(<PlaceBar />, { account: null });
    expect(here()).toEqual([]);
  });
});
