/** The picture of the first screen: its drawings, their files and what the pointer does to them. */
import { existsSync, readdirSync, statSync } from "node:fs";
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COPY } from "@/lib/i18n/load";
import { renderScreen } from "@/tests/render";
import { HeroPicture } from "./hero-picture";

const LAND = ["01-distant-andes", "02-left-foothills", "03-right-foothills", "04-cerro-rico", "05-villa-imperial-city", "06-cloud-left", "07-cloud-right", "08-terrain-base", "09-right-foreground"];
const SILVER = ["blank-silver-coin", "motion-upper", "ribbon-front", "ribbon-rear", "silver-glint"];

const picture = () => screen.getByTestId("hero-picture");
const layers = () => [...picture().querySelectorAll<HTMLElement>("[data-layer]")].map(({ dataset }) => dataset.layer!);

describe("the picture of the first screen", () => {
  it.each(["es", "en", "pt"] as const)("is one image with one name in %s", (locale) => {
    renderScreen(<HeroPicture />, { locale });
    expect(screen.getByRole("img", { name: COPY[locale].enter.picture })).toBe(picture());
    for (const image of picture().querySelectorAll("img")) expect(image.getAttribute("alt")).toBe("");
  });

  it("has the nine drawings of the land, and the coin and the ribbon of silver", () => {
    renderScreen(<HeroPicture />);
    expect([...new Set(layers())].sort()).toEqual([...LAND, ...SILVER].sort());
    expect(picture().querySelector('[data-layer="blank-silver-coin"] img + img')?.getAttribute("src")).toBe("/hero/potosi-mark.webp");
  });

  it("takes the ribbon behind the hill and back in front of it, to the coin", () => {
    renderScreen(<HeroPicture />);
    const order = ["ribbon-rear", "04-cerro-rico", "05-villa-imperial-city", "ribbon-front", "blank-silver-coin"].map((name) => layers().indexOf(name));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("uses every file of its folder and no other, each with its size, under 900 KB in all", () => {
    renderScreen(<HeroPicture />);
    const images = [...picture().querySelectorAll("img")];
    const used = [...new Set(images.map((image) => image.getAttribute("src")!))];
    for (const file of used) expect(existsSync(`public${file}`), file).toBe(true);
    const files = readdirSync("public/hero");
    expect(used.map((file) => file.slice("/hero/".length)).sort()).toEqual(files.sort());
    expect(files.reduce((sum, file) => sum + statSync(`public/hero/${file}`).size, 0)).toBeLessThan(900_000);
    for (const image of images) expect(Number(image.getAttribute("width")) * Number(image.getAttribute("height"))).toBeGreaterThan(0);
    expect(images.filter((image) => image.getAttribute("fetchpriority") === "high").map((image) => image.getAttribute("src"))).toEqual(["/hero/04-cerro-rico.webp"]);
  });

  it("follows a mouse, not a finger, and goes back when it leaves", () => {
    renderScreen(<HeroPicture />);
    picture().getBoundingClientRect = () => new DOMRect(0, 0, 400, 300);
    const pushed = () => [picture().style.getPropertyValue("--push-x"), picture().style.getPropertyValue("--push-y")];
    fireEvent.pointerMove(picture(), { pointerType: "touch", clientX: 400, clientY: 300 });
    expect(pushed()).toEqual(["", ""]);
    fireEvent.pointerMove(picture(), { pointerType: "mouse", clientX: 400, clientY: 300 });
    expect(pushed()).toEqual(["9px", "6px"]);
    fireEvent.pointerLeave(picture());
    expect(pushed()).toEqual(["0px", "0px"]);
  });
});

describe("the drawings move for a while, and rest", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const moving = () => picture().dataset.moving === "true";

  it("moves for twenty seconds, stops where it is, and goes on at a touch", () => {
    vi.useFakeTimers();
    renderScreen(<HeroPicture />);
    expect(moving()).toBe(true);
    act(() => void vi.advanceTimersByTime(19_999));
    expect(moving()).toBe(true);
    act(() => void vi.advanceTimersByTime(1));
    expect(moving()).toBe(false);
    fireEvent.pointerDown(picture());
    expect(moving()).toBe(true);
    act(() => void vi.advanceTimersByTime(20_000));
    expect(moving()).toBe(false);
    fireEvent.pointerEnter(picture());
    expect(moving()).toBe(true);
  });

  it("moves only while it is in view", () => {
    let seen: (entries: { isIntersecting: boolean }[]) => void = () => {};
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: typeof seen) {
          seen = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    renderScreen(<HeroPicture />);
    expect(moving()).toBe(false);
    act(() => seen([{ isIntersecting: true }]));
    expect(moving()).toBe(true);
    act(() => seen([{ isIntersecting: false }]));
    expect(moving()).toBe(false);
  });

  it("is paused by the stylesheet whenever it is not marked as moving", async () => {
    const { readFileSync } = await import("node:fs");
    const css = readFileSync("app/first/hero-picture.module.css", "utf8");
    expect(css).toMatch(/\.stage:not\(\[data-moving\]\) \.layer > \* \{\s*animation-play-state: paused;/);
  });
});
