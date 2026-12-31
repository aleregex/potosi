/** How the app looks and is walked through: day and night, the places of the app, and the drawings of the first screen. */
import { expect, test, type Page } from "@playwright/test";
import { COPY } from "../../lib/i18n/load";
import { LIVE } from "./mode";
import { enterTest, fits, openLogin, tid } from "./nav";

test.skip(LIVE, "says nothing about the network");
test.use({ locale: "en-US" });

const t = COPY.en;
const ground = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const DAY = "rgb(237, 238, 236)";
const NIGHT = "rgb(18, 19, 17)";

async function enter(page: Page) {
  await enterTest(page);
  await tid(page, "get-bonds").click();
  await expect(tid(page, "main-get")).toBeVisible();
}

test("the page follows the system until its button is pressed, and then keeps what was chosen", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  expect(await ground(page)).toBe(NIGHT);
  await page.emulateMedia({ colorScheme: "light" });
  expect(await ground(page)).toBe(DAY);
  await tid(page, "theme").click();
  await expect(tid(page, "theme")).toHaveAttribute("aria-pressed", "true");
  expect(await ground(page)).toBe(NIGHT);
  await page.goto("/proof");
  expect(await ground(page)).toBe(NIGHT);
  await expect(tid(page, "theme")).toHaveAttribute("aria-pressed", "true");
});

test("a chosen light is there before the page has any of its own scripts", async ({ page }) => {
  await page.goto("/");
  await tid(page, "theme").click();
  // Only what is written in the page itself can run.
  await page.route("**/*.js", (route) => route.abort());
  await page.goto("/", { waitUntil: "commit" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await ground(page)).toBe(NIGHT);
});

test("the places of the app are one press away, the one in use is marked, and a sheet covers them", async ({ page, isMobile }) => {
  await enter(page);
  const bar = page.getByRole("navigation", { name: t.header.menu });
  await expect(bar).toHaveCount(1);
  const marked = bar.locator("[aria-current=page]");
  for (const [name, url] of [[t.header.nav.activity, "/operations"], [t.header.nav.profile, "/profile"], [t.header.nav.account, "/account"]] as const) {
    await bar.getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${url}$`));
    await expect(marked).toHaveText(name);
    await expect(bar).toBeInViewport({ ratio: 1 });
  }
  if (!isMobile) return;
  // From one edge of the window to the other, down to its foot, on a ground that is neither the page's nor a card's.
  const foot = (await tid(page, "place-bar").boundingBox())!;
  const { width, height } = page.viewportSize()!;
  expect([foot.x, foot.width, foot.y + foot.height]).toEqual([0, width, height]);
  expect(foot.height).toBeGreaterThanOrEqual(56);
  const colour = (one: Element) => getComputedStyle(one).backgroundColor;
  const ink = await tid(page, "place-bar").evaluate(colour);
  expect([await ground(page), await tid(page, "row-dollars").evaluate(colour), "rgba(0, 0, 0, 0)"]).not.toContain(ink);
  // The end of the page can be scrolled out from under the bar.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const [last, place] = [(await tid(page, "operations").boundingBox())!, (await tid(page, "place-bar").boundingBox())!];
  expect(last.y + last.height).toBeLessThanOrEqual(place.y);
  await tid(page, "main-get").click();
  await expect(tid(page, "sheet")).toBeVisible();
  const over = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("dialog, nav")?.tagName, { x: place.x + place.width / 2, y: place.y + place.height / 2 });
  expect(over).toBe("DIALOG");
});

test("inside there is neither light, language nor foot around the page, and the pages for everybody have them", async ({ page }) => {
  const around = async () => [await tid(page, "theme").count(), await tid(page, "language").count(), await page.locator("footer").filter({ visible: true }).count()];
  for (const path of ["/", "/proof", "/about"]) {
    await page.goto(path);
    await expect(tid(page, "theme")).toBeVisible();
    expect(await around(), path).toEqual([1, 1, 1]);
  }
  await enter(page);
  for (const path of ["/account", "/yield", "/operations", "/profile"]) {
    await page.goto(path);
    await expect(tid(page, "place-bar").or(tid(page, "place-links"))).toBeVisible();
    expect(await around(), path).toEqual([0, 0, 0]);
  }
});

test("the profile is one list with rows of one height, in one screen, and says and changes the light and the language", async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
  await enter(page);
  await tid(page, "place-profile").click();
  const rows = ["profile-theme", "profile-language", "go-how", "profile-yield", "profile-about", "profile-check", "leave"];
  await expect(tid(page, "leave")).toBeVisible();
  const boxes = await Promise.all(rows.map(async (id) => (await tid(page, id).boundingBox())!));
  expect(new Set(boxes.map(({ height }) => height))).toEqual(new Set([56]));
  // Nothing has to be scrolled, nor is under the bar.
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight)).toBe(true);
  if (isMobile) expect(boxes.at(-1)!.y + 56).toBeLessThanOrEqual((await tid(page, "place-bar").boundingBox())!.y);
  const before = await ground(page);
  await tid(page, "profile-theme").click();
  expect(await ground(page)).not.toBe(before);
  await tid(page, "profile-check").click();
  await expect(tid(page, "sheet").getByRole("link")).toHaveCount(4);
  await tid(page, "profile-accounts").click();
  await expect(page).toHaveURL(/\/accounts$/);
  await page.goto("/profile");
  await tid(page, "profile-language").click();
  await tid(page, "profile-language-es").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(page).toHaveURL(/\/profile$/);
});

test("while somebody enters, one line covers the page and the keyboard cannot leave it", async ({ page }) => {
  await page.goto("/login");
  await expect(tid(page, "enter-test")).toBeVisible();
  await page.waitForLoadState("networkidle");
  // The next page never arrives, so what is said meanwhile stays.
  await page.route(/\/account\b/, () => {});
  await tid(page, "enter-test").click();
  await expect(tid(page, "entering")).toBeVisible();
  await expect(tid(page, "login-now")).toHaveText(t.login.now.entering);
  await expect(tid(page, "login-page")).toHaveAttribute("inert", "");
  const { width, height } = await tid(page, "entering").evaluate((over) => over.getBoundingClientRect());
  expect([width, height]).toEqual(await page.evaluate(() => [document.documentElement.clientWidth, window.innerHeight]));
  await page.keyboard.press("Tab");
  // The browser's own bar can be reached, and then the focus is on nothing of the page.
  expect(await page.evaluate(() => document.activeElement === document.body || document.activeElement?.closest("dialog") !== null)).toBe(true);
});

test("the growth of the bonds is the main thing on the account, with the first buttons in view under it", async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
  const seen = async (chart: ReturnType<typeof tid>, buttons: string[]) => {
    const box = (await chart.boundingBox())!;
    const { height } = page.viewportSize()!;
    expect(box.height / height).toBeGreaterThan(0.38);
    const end = isMobile ? (await tid(page, "place-bar").boundingBox())!.y : height;
    for (const id of buttons) {
      const button = (await tid(page, id).boundingBox())!;
      expect(button.y).toBeGreaterThanOrEqual(box.y + box.height);
      expect(button.y + button.height).toBeLessThanOrEqual(end);
    }
  };
  await enterTest(page);
  await expect(tid(page, "growth-empty")).toBeVisible();
  await seen(tid(page, "growth-empty").locator(".."), ["main-buy", "get-bonds"]);
  const heights = await tid(page, "rows").getByRole("button").evaluateAll((all) => all.map((one) => one.getBoundingClientRect().height));
  expect(new Set(heights).size).toBe(1);
  await tid(page, "get-bonds").click();
  await expect(tid(page, "growth")).toBeVisible();
  await seen(tid(page, "growth"), ["main-buy", "main-get"]);
});

test("on a phone nothing of the account is cut by the bar in the first view", async ({ page, isMobile }) => {
  test.skip(!isMobile, "a desk has no bar");
  const whole = async (where: string) => {
    const bar = (await tid(page, "place-bar").boundingBox())!.y;
    const cut = await page.locator("main button, main section:not([data-testid=first-view])").filter({ visible: true }).evaluateAll((all, y) => all.filter((one) => {
      const { top, bottom } = one.getBoundingClientRect();
      return top < y - 1 && bottom > y;
    }).map((one) => one.outerHTML.slice(0, 80)), bar);
    expect(cut, where).toEqual([]);
  };
  await enterTest(page);
  for (const height of [667, 740, 844, 932]) {
    await page.setViewportSize({ width: height === 667 ? 375 : 390, height });
    await expect(tid(page, "get-bonds")).toBeInViewport({ ratio: 1 });
    await whole(`empty at ${height}`);
  }
  await tid(page, "get-bonds").click();
  for (const height of [667, 740, 844, 932]) {
    await page.setViewportSize({ width: height === 667 ? 375 : 390, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(tid(page, "main-get")).toBeInViewport({ ratio: 1 });
    await whole(`with bonds at ${height}`);
  }
  await tid(page, "main-get").click();
  await tid(page, "get-submit").click();
  await tid(page, "back-to-account").click();
  for (const height of [667, 740, 844, 932]) {
    await page.setViewportSize({ width: height === 667 ? 375 : 390, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(tid(page, "owed")).toBeInViewport({ ratio: 1 });
    await expect(tid(page, "main-get")).toBeInViewport({ ratio: 1 });
    await whole(`with a debt at ${height}`);
  }
});

test("the band says one line, and the network is behind a press", async ({ page }) => {
  await page.goto("/");
  await expect(tid(page, "test-mark")).toHaveText(t.header.note.mock);
  await expect(tid(page, "network-mainnet")).toHaveCount(0);
  await tid(page, "network-open").click();
  await tid(page, "network-mainnet").click();
  await expect(tid(page, "network-soon")).toHaveText(t.header.network.soon);
  await expect(tid(page, "test-mark")).toHaveText(t.header.note.mock);
});

test("the drawings of the first screen are named, are asked for late, and none is missing", async ({ page, isMobile }) => {
  await page.goto("/");
  await expect(tid(page, "enter-start")).toBeInViewport({ ratio: 1 });
  const names = Object.values(t.enter.pictures);
  for (const name of names) {
    const picture = page.getByRole("img", { name, exact: true });
    await expect(picture).toHaveAttribute("loading", "lazy");
    await picture.scrollIntoViewIfNeeded();
    await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  }
  // On a phone each answer is read before its picture. On a desk they are side by side.
  for (const id of ["yield", "cost", "risk"] as const) {
    const [words, drawing] = [(await tid(page, `question-${id}`).boundingBox())!, (await page.getByRole("img", { name: t.enter.pictures[id], exact: true }).boundingBox())!];
    if (isMobile) expect(words.y + words.height).toBeLessThanOrEqual(drawing.y);
    else expect(words.x + words.width <= drawing.x || drawing.x + drawing.width <= words.x).toBe(true);
  }
  expect(await fits(page)).toBe(true);
});

/** Scrolls to a moment of "How it works", from 0 to 1, and waits until the drawings are there. */
async function scrollStory(page: Page, progress: number) {
  const track = tid(page, "how-track");
  await track.evaluate((element: HTMLElement, to) => {
    const stage = element.firstElementChild as HTMLElement;
    window.scrollTo(0, window.scrollY + element.getBoundingClientRect().top + to * (element.offsetHeight - stage.offsetHeight));
  }, progress);
  await expect.poll(() => track.evaluate((element) => Number(element.style.getPropertyValue("--progress")))).toBeCloseTo(progress, 2);
}

test("scrolling through how it works tells its three steps one at a time, upwards and back, inside the window", async ({ page, isMobile }) => {
  // The drawings have a top speed, and this goes along the whole section twice.
  test.slow();
  await page.goto("/");
  const track = tid(page, "how-track");
  await expect(track).toHaveAttribute("data-moving", "");
  const words = (step: number) => track.locator(`[data-step="${step}"] p`);
  const scene = (step: number) => track.locator(`[data-step="${step}"] > div`).first();
  for (const [progress, step] of [[0, 1], [0.2, 1], [0.5, 2], [0.6, 2], [0.83, 3], [1, 3], [0.5, 2], [0.2, 1]] as const) {
    await scrollStory(page, progress);
    await expect(track.locator("[data-active]")).toHaveAttribute("data-step", `${step}`);
    for (const one of [1, 2, 3]) {
      if (one === step) await expect(words(one)).toBeInViewport({ ratio: 1 });
      else await expect(words(one)).not.toBeInViewport();
    }
    await expect(scene(step)).toBeInViewport({ ratio: 1 });
    await expect(tid(page, "how-skip")).toBeInViewport({ ratio: 1 });
    expect(Math.abs((await tid(page, "how-stage").boundingBox())!.y)).toBeLessThanOrEqual(1);
    expect(await fits(page), `${progress}`).toBe(true);
  }
  // Between two steps the first one is over the second, and the stage is not empty.
  for (const [progress, first] of [[0.31, 1], [0.69, 2]] as const) {
    await scrollStory(page, progress);
    const [leaving, coming] = [scene(first), scene(first + 1)];
    for (const one of [leaving, coming]) await expect(one).toBeInViewport();
    expect((await leaving.boundingBox())!.y).toBeLessThan((await coming.boundingBox())!.y);
  }
  // It ends on the bond kept in its arch with the dollars beside it. On a desk the picture takes most of the window.
  await scrollStory(page, 1);
  for (const part of ["niche", "kept", "dollars"]) await expect(track.locator(`[data-part="${part}"]`)).toHaveCSS("opacity", "1");
  if (!isMobile) expect((await scene(3).boundingBox())!.height / page.viewportSize()!.height).toBeGreaterThan(0.6);
  const images = track.locator("img").filter({ visible: true });
  expect(await images.count()).toBeGreaterThan(15);
  await expect.poll(() => images.evaluateAll((all: HTMLImageElement[]) => all.filter(({ naturalWidth }) => naturalWidth === 0).length)).toBe(0);
});

test("how it works makes no width of its own at any size", async ({ page }) => {
  await page.goto("/");
  for (const width of [390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await scrollStory(page, 1);
    expect(await fits(page), `${width}`).toBe(true);
  }
});

test("the keyboard can skip the drawings of how it works to their end", async ({ page }) => {
  await page.goto("/");
  await expect(tid(page, "how-track")).toHaveAttribute("data-moving", "");
  const skip = page.getByRole("button", { name: t.enter.skip });
  await tid(page, "enter-start").focus();
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(tid(page, "how-track").locator("[data-active]")).toHaveAttribute("data-step", "3");
  await expect(tid(page, "how-strip").getByText(t.account.strip.steps[2].text)).toBeInViewport({ ratio: 1 });
  const left = await tid(page, "how-track").evaluate((track) => track.getBoundingClientRect().bottom - (track.firstElementChild as HTMLElement).offsetHeight);
  expect(Math.abs(left)).toBeLessThanOrEqual(2);
});

test("how it works is three still scenes for whoever asked for less motion, and without scripts", async ({ page, browser, baseURL }) => {
  const whole = async (one: Page) => {
    await one.goto(baseURL!);
    const track = tid(one, "how-track");
    for (const [index, { name, text }] of t.account.strip.steps.entries()) {
      const step = track.locator(`[data-step="${index + 1}"]`);
      await step.scrollIntoViewIfNeeded();
      await expect(step).toContainText(name);
      await expect(step.getByText(text)).toBeVisible();
    }
    await expect(track).not.toHaveAttribute("data-moving");
    await expect(tid(one, "how-skip")).toHaveCount(0);
    expect(await fits(one)).toBe(true);
    // One under another, at every width.
    const tops = await track.locator("[data-step]").evaluateAll((all) => all.map((one) => one.getBoundingClientRect()).map(({ top, bottom }) => [top, bottom]));
    expect(tops[0][1] <= tops[1][0] && tops[1][1] <= tops[2][0]).toBe(true);
    // Not the long way that the moving scenes need.
    expect(await track.evaluate((element: HTMLElement) => element.offsetHeight === (element.firstElementChild as HTMLElement).offsetHeight)).toBe(true);
  };
  await page.emulateMedia({ reducedMotion: "reduce" });
  await whole(page);
  const context = await browser.newContext({ javaScriptEnabled: false, locale: "en-US", viewport: page.viewportSize() });
  await whole(await context.newPage());
  await context.close();
});

test("the page about the name has the old mint and the seal, under the title on a phone and beside the text on a desk", async ({ page, isMobile }) => {
  await page.goto("/about");
  const picture = tid(page, "about-picture");
  await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await expect(tid(page, "coin")).toBeVisible();
  const [drawing, words] = [(await picture.boundingBox())!, (await page.getByText(COPY.en.about.paragraphs[0]).boundingBox())!];
  if (isMobile) expect(drawing.y + drawing.height).toBeLessThanOrEqual(words.y);
  else expect(words.x + words.width).toBeLessThanOrEqual(drawing.x);
  expect(await fits(page)).toBe(true);
});

test("the picture of the first screen has every drawing and is in the first view with the headline and the button", async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const hero = tid(page, "hero-picture");
  await expect(hero).toHaveAccessibleName(t.enter.picture);
  await expect.poll(() => hero.locator("img").evaluateAll((images: HTMLImageElement[]) => images.filter(({ naturalWidth }) => naturalWidth === 0).length)).toBe(0);
  for (const seen of [page.getByRole("heading", { level: 1 }), hero, tid(page, "enter-start")]) await expect(seen).toBeInViewport({ ratio: 1 });
  // The places are an account's: before entering there is no bar to stand over the button.
  await expect(tid(page, "place-bar")).toHaveCount(0);
});

test("the picture of the first screen makes no width of its own", async ({ page }) => {
  await page.goto("/");
  for (const width of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await fits(page), `${width}`).toBe(true);
  }
});

test("the picture follows the mouse, and stays still for whoever asked for less motion", async ({ page, isMobile }) => {
  test.skip(isMobile, "a phone has no mouse");
  const hero = tid(page, "hero-picture");
  const coin = hero.locator('[data-layer="blank-silver-coin"]');
  const running = () => hero.evaluate((stage) => stage.getAnimations({ subtree: true }).filter((one) => one instanceof CSSAnimation).length);
  const point = async () => {
    const box = (await hero.boundingBox())!;
    await page.mouse.move(box.x + 5, box.y + 5);
  };
  const moved = () => coin.evaluate((layer) => getComputedStyle(layer).transform);

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  expect(await running()).toBeGreaterThan(0);
  await point();
  await expect.poll(async () => Number((await moved()).match(/-?[\d.]+/g)?.at(-2))).toBeLessThan(-8);

  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await running()).toBe(0);
  expect(await moved()).toBe("none");
});

test("scrolling the first screen never puts its sections over the words and buttons above them", async ({ page }) => {
  // A wide and tall window is where the words used to stay in place while the page moved under them.
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto("/");
  const bottom = (id: string) => tid(page, id).evaluate((element) => element.getBoundingClientRect().bottom);
  const top = () => tid(page, "how-strip").evaluate((element) => element.getBoundingClientRect().top);
  for (const down of [0, 300, 600, 900]) {
    await page.evaluate((y) => window.scrollTo(0, y), down);
    expect(await bottom("enter-note")).toBeLessThanOrEqual(await top());
    expect(await bottom("hero-picture")).toBeLessThanOrEqual(await top());
  }
});

test("the ways in are in the first view with their picture, by day and by night", async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto("/login");
    for (const seen of [page.getByRole("heading", { level: 1 }), tid(page, "hero-picture"), tid(page, "enter-test"), tid(page, "enter-own"), tid(page, "enter-note")]) await expect(seen).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight)).toBe(true);
    expect(await fits(page)).toBe(true);
  }
});

test("whoever is inside is taken from the ways in to the account", async ({ page }) => {
  await enter(page);
  await page.goto("/login");
  await expect(page).toHaveURL(/\/account$/);
  await page.goto("/");
  await expect(tid(page, "enter-resume")).toBeVisible();
});

test("one button starts, and the other ways in open under one quiet line", async ({ page }) => {
  await openLogin(page);
  const own = tid(page, "enter-own");
  await expect(tid(page, "enter-wallet")).toBeHidden();
  await expect(own.locator("summary")).toHaveText(t.enter.own);
  await own.locator("summary").click();
  await expect(tid(page, "enter-own-ways")).toContainText(t.enter.ownTitle);
  await expect(tid(page, "enter-wallet")).toBeVisible();
  await expect(tid(page, "enter-passkey")).toBeVisible();
});
