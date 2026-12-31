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
  it("leads to the bonds, the loan and the account, and is not there without an account", () => {
    const shown = renderScreen(<PlaceBar />);
    expect(links().map((link) => [link.textContent, link.getAttribute("href")])).toEqual([["Bonds", "/bonds"], ["Loan", "/loan"], ["Account", "/account"]]);
    // What is outside of it knows that it is there, and leaves it room.
    expect(document.documentElement.dataset.bar).toBe("");
    shown.unmount();
    expect(document.documentElement.dataset.bar).toBeUndefined();
    renderScreen(<PlaceBar />, { account: null });
    expect(screen.queryByTestId("place-bar")).toBeNull();
    expect(document.documentElement.dataset.bar).toBeUndefined();
  });

  it.each([
    ["es", ["Bonos", "Préstamo", "Cuenta"]],
    ["pt", ["Títulos", "Empréstimo", "Conta"]],
  ] as const)("says it in %s", (locale, names) => {
    renderScreen(<PlaceBar />, { locale });
    expect(within(screen.getByTestId("place-bar")).getAllByRole("link").map(({ textContent }) => textContent)).toEqual(names);
  });

  it.each([
    ["/bonds", ["Bonds"]],
    ["/loan", ["Loan"]],
    ["/account", ["Account"]],
    // On the server the address names the language.
    ["/es/account", ["Account"]],
    ["/", []],
  ])("marks where %s is", (pathname, marked) => {
    path.now = pathname;
    renderScreen(<PlaceBar />);
    expect(here()).toEqual(marked);
  });

  it("has a brand beside it that leads to the bonds, and to the start for whoever has none", () => {
    const shown = renderScreen(<Brand />);
    expect(screen.getByRole("link", { name: "Potosí, go to your bonds" }).getAttribute("href")).toBe("/bonds");
    shown.unmount();
    renderScreen(<Brand />, { account: null });
    expect(screen.getByRole("link", { name: "Potosí home" }).getAttribute("href")).toBe("/");
  });
});

describe("the header", () => {
  const inHeader = () => within(screen.getByRole("banner"));

  it("has in a place the places and the gear, and no way back", () => {
    renderScreen(<AtPlace><Header /></AtPlace>);
    expect(inHeader().getByTestId("go-settings").getAttribute("href")).toBe("/settings");
    expect(inHeader().getByRole("link", { name: "Settings" })).toBeTruthy();
    expect(inHeader().getByTestId("place-links")).toBeTruthy();
    expect(screen.getByTestId("place-bar")).toBeTruthy();
    expect(screen.queryByTestId("back")).toBeNull();
  });

  it("has on any other page the way back, and neither the places nor the gear", () => {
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
    expect(said).toEqual(["/bonds /bonds", "/loan /loan", "/account /account", "/movements /account", "/settings /account", "/bonds /bonds"]);
  });
});
