/** The picture of the first screen: its drawings, their files and what the pointer does to them. */
import { existsSync, readdirSync, statSync } from "node:fs";
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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
