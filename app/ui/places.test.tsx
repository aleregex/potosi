import { cleanup, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderScreen } from "@/tests/render";
import { Brand, Header } from "./frame";
import { AtPlace, PLACES, PlaceBar, useCameFrom, useLastPlace, useRoom } from "./places";

const path = vi.hoisted(() => ({ now: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => path.now }));

beforeEach(() => {
  path.now = "/";
});

const links = () => within(screen.getByRole("navigation", { name: "Sections" })).getAllByRole("link");
const here = () => links().filter((link) => link.getAttribute("aria-current") === "page").map(({ textContent }) => textContent);

describe("the bar of places", () => {
  it("leads to Home, Earn and Loan, in that order, and is not there without an account", () => {
    const shown = renderScreen(<PlaceBar />);
    expect(links().map((link) => [link.textContent, link.getAttribute("href")])).toEqual([["Home", "/account"], ["Earn", "/bonds"], ["Loan", "/loan"]]);
    // What is outside of it knows that it is there, and leaves it room.
    expect(document.documentElement.dataset.bar).toBe("");
    shown.unmount();
    expect(document.documentElement.dataset.bar).toBeUndefined();
    renderScreen(<PlaceBar />, { account: null });
    expect(screen.queryByTestId("place-bar")).toBeNull();
    expect(document.documentElement.dataset.bar).toBeUndefined();
  });

  it("is light, with a rule over the place in use and the others muted", () => {
    path.now = "/account";
    renderScreen(<PlaceBar />);
    const bar = screen.getByTestId("place-bar");
    expect(bar.className).toMatch(/\bborder-line\b.*\bbg-surface\b/);
    expect(bar.outerHTML).not.toMatch(/bg-ink-soft|(^|[\s"])bg-ink\b/);
    for (const row of bar.querySelectorAll("li")) for (const look of ["text-muted", "has-aria-[current]:text-ink", "has-aria-[current]:before:bg-ink"]) expect(row.className).toContain(look);
  });

  it.each([
    ["es", ["Inicio", "Ganar", "Préstamo"]],
    ["pt", ["Início", "Render", "Empréstimo"]],
  ] as const)("says it in %s", (locale, names) => {
    renderScreen(<PlaceBar />, { locale });
    expect(within(screen.getByTestId("place-bar")).getAllByRole("link").map(({ textContent }) => textContent)).toEqual(names);
  });

  it.each([
    ["/bonds", ["Earn"]],
    ["/loan", ["Loan"]],
    ["/account", ["Home"]],
    // On the server the address names the language.
    ["/es/account", ["Home"]],
    ["/", []],
  ])("marks where %s is", (pathname, marked) => {
    path.now = pathname;
    renderScreen(<PlaceBar />);
    expect(here()).toEqual(marked);
  });

  it("has a brand beside it that leads to Home, and to the start for whoever has none", () => {
    const shown = renderScreen(<Brand />);
    expect(screen.getByRole("link", { name: "Potosí, go to Home" }).getAttribute("href")).toBe("/account");
    shown.unmount();
    renderScreen(<Brand />, { account: null });
    expect(screen.getByRole("link", { name: "Potosí home" }).getAttribute("href")).toBe("/");
  });
});

describe("the header", () => {
  const inHeader = () => within(screen.getByRole("banner"));

  it("has in a place the places and the profile, and no way back", () => {
    renderScreen(<AtPlace><Header /></AtPlace>);
    expect(inHeader().getByTestId("go-settings").getAttribute("href")).toBe("/settings");
    expect(inHeader().getByRole("link", { name: "Profile and settings" })).toBeTruthy();
    expect(inHeader().getByTestId("place-links")).toBeTruthy();
    expect(screen.getByTestId("place-bar")).toBeTruthy();
    expect(screen.queryByTestId("back")).toBeNull();
  });

  it("has on any other page the way back, and neither the places nor the profile", () => {
    renderScreen(<Header back="/loan" />);
    expect([inHeader().getByTestId("back").getAttribute("href"), inHeader().getByTestId("back").textContent]).toEqual(["/loan", "Back"]);
    for (const id of ["place-links", "go-settings", "place-bar"]) expect(screen.queryByTestId(id)).toBeNull();
  });

  it("leads back from a page for everybody to where each one comes from", () => {
    const about = <Header back={{ mine: "/settings", anyone: "/" }} />;
    renderScreen(about).unmount();
    renderScreen(about);
    expect(screen.getByTestId("back").getAttribute("href")).toBe("/settings");
    cleanup();
    renderScreen(about, { account: null });
    expect(screen.getByTestId("back").getAttribute("href")).toBe("/");
  });
});

describe("where one was last", () => {
  function At({ path: at }: { path: string }) {
    useRoom(at);
    return <p data-testid="last">{`${useCameFrom()} ${useLastPlace()}`}</p>;
  }

  it("is the last screen for a form, and the last place for the settings", () => {
    const said: string[] = [];
    for (const at of [...PLACES.map(({ href }) => href), "/movements", "/settings", "/bonds"]) {
      const shown = render(<At path={at} />);
      said.push(screen.getByTestId("last").textContent!);
      shown.unmount();
    }
    expect(said).toEqual(["/account /account", "/bonds /bonds", "/loan /loan", "/movements /loan", "/settings /loan", "/bonds /bonds"]);
  });
});
