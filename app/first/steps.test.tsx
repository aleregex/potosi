/** How it works, on the first screen: its words, its drawings, and what the scroll does to them. */
import { existsSync, readdirSync, statSync } from "node:fs";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CopyProvider } from "@/app/copy";
import { COPY } from "@/lib/i18n/load";
import { renderScreen } from "@/tests/render";
import { Steps } from "./steps";
import { STILL, follow, placesAt, posesAt, stepAt } from "./steps-timeline";

const LOCALES = ["es", "en", "pt"] as const;
const track = () => screen.getByTestId("how-track");
const piece = (name: string) => track().querySelector<HTMLElement>(`[data-part="${name}"]`)!;

/** A window that lets things move, 800 high, with a track of 5,000 scrolled by `down`. Frames run when the test says so. */
function movingWindow() {
  const listeners = new Set<() => void>();
  const still = { matches: false, addEventListener: (_: string, run: () => void) => listeners.add(run), removeEventListener: (_: string, run: () => void) => listeners.delete(run) };
  vi.spyOn(window, "matchMedia").mockReturnValue(still as unknown as MediaQueryList);
  const frames = new Map<number, FrameRequestCallback>();
  let id = 0;
  let now = 0;
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => (frames.set(++id, run), id));
  vi.stubGlobal("cancelAnimationFrame", (one: number) => frames.delete(one));
  const at = { down: 0 };
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.dataset.testid === "how-track" ? 5_000 : 800;
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, -at.down, 1_000, 5_000));
  const frame = () => {
    const [[one, run]] = frames;
    frames.delete(one);
    run((now += 16));
  };
  return {
    frames,
    frame,
    listeners,
    /** Scrolls, and lets every frame that follows run. */
    scrollTo(down: number) {
      at.down = down;
      fireEvent.scroll(window);
      for (let count = 0; frames.size > 0 && count < 2_000; count++) frame();
      expect(frames.size).toBe(0);
    },
    askForStill(matches: boolean) {
      still.matches = matches;
      act(() => listeners.forEach((run) => run()));
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("how it works", () => {
  it.each(LOCALES)("has its title and the three steps in order, before any script, in %s", (locale) => {
    const html = renderToString(
      <CopyProvider locale={locale} copy={COPY[locale]}>
        <Steps />
      </CopyProvider>,
    );
    const page = new DOMParser().parseFromString(html, "text/html");
    const { title, steps } = COPY[locale].account.strip;
    expect(page.querySelector("h2")?.textContent).toBe(title);
    expect([...page.querySelectorAll("li")].map((one) => [one.querySelector("h3")?.textContent, one.querySelector("p")?.textContent])).toEqual(steps.map(({ name, text }, index) => [`${index + 1}${name}`, text]));
    // Nothing moves until the script says so, and nothing the still scenes need is out of sight.
    expect(page.querySelector("[data-moving]")).toBeNull();
    for (const name of ["waiting-0", "struck", "held", "orbiting-8", "niche", "kept", "dollars"]) expect(page.querySelector<HTMLElement>(`[data-part="${name}"]`)?.style.opacity, name).toBe("1");
  });

  it("stays still for whoever asked for less motion", () => {
    renderScreen(<Steps />);
    expect(track().dataset.moving).toBeUndefined();
    fireEvent.scroll(window);
    expect(piece("kept").style.opacity).toBe("1");
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });

  it("explains its drawings with the words beside them: they have no name of their own", () => {
    renderScreen(<Steps />);
    const images = [...track().querySelectorAll("img")];
    expect(within(track()).queryAllByRole("img")).toEqual([]);
    for (const image of images) expect([image.getAttribute("alt"), image.getAttribute("loading")]).toEqual(["", "lazy"]);
  });

  it("uses every file of its folder and no other, under 600 KB in all", () => {
    renderScreen(<Steps />);
    const used = [...new Set([...track().querySelectorAll("img")].map((image) => image.getAttribute("src")!))];
    for (const file of used) expect(existsSync(`public${file}`), file).toBe(true);
    const files = readdirSync("public/steps");
    expect(used.map((file) => file.slice("/steps/".length)).sort()).toEqual(files.sort());
    expect(files.reduce((sum, file) => sum + statSync(`public/steps/${file}`).size, 0)).toBeLessThan(600_000);
  });

  it("moves with the scroll, one step at a time, and back", () => {
    const view = movingWindow();
    renderScreen(<Steps />);
    const active = () => [...track().querySelectorAll<HTMLElement>("[data-active]")].map(({ dataset }) => dataset.step);
    const seen = (down: number) => {
      view.scrollTo(down);
      return [active(), piece("struck").style.cssText, piece("dollars").style.cssText];
    };
    const first = seen(0);
    expect(track().dataset.moving).toBe("");
    expect(first[0]).toEqual(["1"]);
    const second = seen(2_100);
    expect(second[0]).toEqual(["2"]);
    expect(seen(4_200)[0]).toEqual(["3"]);
    expect(track().querySelector<HTMLElement>('[data-step="3"]')!.style.getPropertyValue("--place")).toBe("0");
    expect(seen(2_100)).toEqual(second);
    expect(seen(0)).toEqual(first);
  });

  it("goes back to the still scenes when less motion is asked for, and lets go of the window when it leaves", () => {
    const view = movingWindow();
    const { unmount } = renderScreen(<Steps />);
    view.scrollTo(4_200);
    view.askForStill(true);
    expect(track().dataset.moving).toBeUndefined();
    expect([piece("niche").style.opacity, track().querySelector("[data-active]")]).toEqual(["1", null]);
    view.askForStill(false);
    expect(view.frames.size).toBe(1);
    unmount();
    expect([view.frames.size, view.listeners.size]).toEqual([0, 0]);
    fireEvent.scroll(window);
    fireEvent(window, new Event("resize"));
    expect(view.frames.size).toBe(0);
  });

  it.each(LOCALES)("has a button that goes to its end in %s", (locale) => {
    movingWindow();
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    renderScreen(<Steps />, { locale });
    fireEvent.click(screen.getByRole("button", { name: COPY[locale].enter.skip }));
    expect(scrollTo).toHaveBeenCalledWith({ top: 4_200, behavior: "instant" });
  });
});

describe("the moments of the scroll", () => {
  const moments = Array.from({ length: 1_001 }, (_, index) => index / 1_000);

  it("strikes when the coins are in, and only then does the bond come out", () => {
    const strike = moments.reduce((best, now) => (posesAt(now).screw.y! > posesAt(best).screw.y! ? now : best), 0);
    const poses = posesAt(strike);
    expect(["waiting-0", "waiting-1", "waiting-2"].map((name) => poses[name].opacity)).toEqual([0, 0, 0]);
    expect(poses.strike.opacity).toBeGreaterThan(0.9);
    expect(poses.struck.opacity).toBe(0);
    expect(posesAt(0.23).struck).toEqual({ x: 0, y: 0, rotate: -7, scale: 1, opacity: 1 });
  });

  it("ends on the bond in its arch with the dollars beside it, and stays there", () => {
    const end = posesAt(1);
    expect([end.niche.opacity ?? 1, end.kept.opacity, end.dollars.opacity, end.exchange.opacity]).toEqual([1, 1, 1, 1]);
    expect(end.niche.x! < 0 && end.dollars.x! > 0).toBe(true);
    expect(posesAt(0.9)).toEqual(end);
    for (const now of moments) if (posesAt(now).dollars.opacity! > 0) expect(posesAt(now).kept.opacity, `${now}`).toBe(1);
    expect([STILL.niche, STILL.kept, STILL.dollars]).toEqual([end.niche, end.kept, end.dollars]);
  });

  it("takes the steps up like one strip: always one stage full of them, and only upwards", () => {
    let before = placesAt(0);
    for (const now of moments) {
      const places = placesAt(now);
      expect(places.reduce((sum, place) => sum + 1 - Math.abs(place), 0), `${now}`).toBeCloseTo(1);
      expect(Math.abs(places[stepAt(now)]), `${now}`).toBeLessThanOrEqual(0.501);
      places.forEach((place, step) => expect(place).toBeLessThanOrEqual(before[step]));
      before = places;
    }
    expect([placesAt(0), placesAt(0.5), placesAt(1)]).toEqual([[0, 1, 1], [-1, 0, 1], [-1, -1, 0]]);
  });

  it("follows the scroll without passing it or going faster than its limit", () => {
    for (const [from, to] of [[0, 1], [1, 0]]) {
      let [shown, frames] = [from, 0];
      while (shown !== to) {
        const next = follow(shown, to, 16);
        expect(Math.abs(next - shown)).toBeLessThanOrEqual(0.9 * 0.016 + 0.001);
        expect(next >= 0 && next <= 1).toBe(true);
        shown = next;
        expect(++frames).toBeLessThan(1_000);
      }
    }
  });
});
