import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderScreen } from "@/tests/render";
import { Brand } from "./frame";
import { PlaceBar } from "./places";

const path = vi.hoisted(() => ({ now: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => path.now }));

beforeEach(() => {
  path.now = "/";
});

const links = () => within(screen.getByRole("navigation", { name: "Sections" })).getAllByRole("link");
const here = () => links().filter((link) => link.getAttribute("aria-current") === "page").map(({ textContent }) => textContent);

describe("the bar of places", () => {
  it("leads to the account, its activity and the profile, and without one to the start", () => {
    const shown = renderScreen(<PlaceBar />);
    expect(links().map((link) => [link.textContent, link.getAttribute("href")])).toEqual([["Account", "/account"], ["Activity", "/operations"], ["Profile", "/profile"]]);
    shown.unmount();
    renderScreen(<PlaceBar />, { account: null });
    // Without an account there are no places to go to.
    expect(screen.queryByTestId("place-bar")).toBeNull();
  });

  it.each([
    ["/account", ["Account"]],
    ["/get", ["Account"]],
    ["/receipt/abc", ["Account"]],
    ["/yield", ["Account"]],
    ["/operations", ["Activity"]],
    ["/profile", ["Profile"]],
    ["/proof", ["Profile"]],
    ["/accounts", ["Profile"]],
    ["/advanced", ["Profile"]],
    ["/vault", ["Profile"]],
    // On the server the address names the language.
    ["/es/account", ["Account"]],
    ["/", []],
  ])("marks where %s is", (pathname, marked) => {
    path.now = pathname;
    renderScreen(<PlaceBar />);
    expect(here()).toEqual(marked);
  });

  it("has a brand beside it that leads to the account, and to the start for whoever has none", () => {
    const shown = renderScreen(<Brand />);
    expect(screen.getByRole("link", { name: "Potosí, go to your account" }).getAttribute("href")).toBe("/account");
    shown.unmount();
    renderScreen(<Brand />, { account: null });
    expect(screen.getByRole("link", { name: "Potosí home" }).getAttribute("href")).toBe("/");
  });

  it("marks no place of an account for a visitor without one", () => {
    path.now = "/account";
    renderScreen(<PlaceBar />, { account: null });
    expect(screen.queryByRole("navigation", { name: "Sections" })).toBeNull();
  });
});
