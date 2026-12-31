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
  for (const [name, url] of [[t.header.nav.yield, "/yield"], [t.header.nav.profile, "/profile"], [t.header.nav.account, "/account"]] as const) {
    await bar.getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${url}$`));
    await expect(marked).toHaveText(name);
    await expect(bar).toBeInViewport({ ratio: 1 });
  }
  if (!isMobile) return;
  // The end of the page can be scrolled out from under the bar.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const [leave, place] = [(await tid(page, "leave").boundingBox())!, (await tid(page, "place-bar").boundingBox())!];
  expect(leave.y + leave.height).toBeLessThanOrEqual(place.y);
  await tid(page, "main-get").click();
  await expect(tid(page, "sheet")).toBeVisible();
  const over = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("dialog, nav")?.tagName, { x: place.x + place.width / 2, y: place.y + place.height / 2 });
  expect(over).toBe("DIALOG");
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
    expect(await bottom("example")).toBeLessThanOrEqual(await top());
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
