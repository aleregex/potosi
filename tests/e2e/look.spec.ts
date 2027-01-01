/** How the app looks and is walked through: day and night, the places of the app, and the drawings of the first screen. */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { COPY } from "../../lib/i18n/load";
import { LIVE } from "./mode";
import { enterEarn, enterTest, fits, goPlace, openLogin, pressConfirm, takeBonds, tid } from "./nav";

test.skip(LIVE, "says nothing about the network");
test.use({ locale: "en-US" });

const t = COPY.en;
const ground = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const DAY = "rgb(237, 238, 236)";
const NIGHT = "rgb(18, 19, 17)";

async function enter(page: Page) {
  await enterEarn(page);
  await takeBonds(page);
  await expect(tid(page, "go-sell")).toBeVisible();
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
  for (const [name, url] of [["Loan", "/loan"], ["Home", "/account"], ["Earn", "/bonds"]] as const) {
    await bar.getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${url}$`));
    await expect(marked).toHaveText(name);
    await expect(bar).toBeInViewport({ ratio: 1 });
  }
  await expect(bar.getByRole("link")).toHaveText(["Home", "Earn", "Loan"]);
  if (!isMobile) return;
  // From one edge of the window to the other, down to its foot, light like a card and not like the page.
  const foot = (await tid(page, "place-bar").boundingBox())!;
  const { width, height } = page.viewportSize()!;
  expect([foot.x, foot.width, foot.y + foot.height]).toEqual([0, width, height]);
  expect(foot.height).toBeGreaterThanOrEqual(56);
  const colour = (one: Element) => getComputedStyle(one).backgroundColor;
  const light = await tid(page, "place-bar").evaluate(colour);
  expect(light).toBe(await tid(page, "growth").evaluate(colour));
  expect([await ground(page), "rgba(0, 0, 0, 0)"]).not.toContain(light);
  // The end of the page can be scrolled out from under the bar.
  await goPlace(page, "account");
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const [last, place] = [(await tid(page, "operations").boundingBox())!, (await tid(page, "place-bar").boundingBox())!];
  expect(last.y + last.height).toBeLessThanOrEqual(place.y);
  await tid(page, "go-send").click();
  await tid(page, "send-address-way").click();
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
  for (const path of ["/bonds", "/loan", "/account"]) {
    await page.goto(path);
    await expect(tid(page, "place-bar").or(tid(page, "place-links"))).toBeVisible();
    await expect(tid(page, "go-settings")).toBeVisible();
    await expect(tid(page, "back")).toHaveCount(0);
    expect(await around(), path).toEqual([0, 0, 0]);
  }
  for (const path of ["/yield", "/movements", "/settings"]) {
    await page.goto(path);
    await expect(tid(page, "back")).toBeVisible();
    await expect(tid(page, "place-bar").or(tid(page, "place-links")).or(tid(page, "go-settings"))).toHaveCount(0);
    expect(await around(), path).toEqual([0, 0, 0]);
  }
  await page.goto("/about");
  await expect(tid(page, "back")).toBeVisible();
  await expect(tid(page, "place-bar").or(tid(page, "place-links"))).toHaveCount(0);
  await tid(page, "back").click();
  await expect(page).toHaveURL(/\/settings$/);
});

test("the settings are one list with rows of one height, reached from the profile button, and change the light and the language", async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
  await enter(page);
  await tid(page, "go-settings").click();
  const rows = ["settings-profile", "settings-theme", "settings-language", "go-how", "settings-about", "settings-proof", "settings-accounts", "settings-break-it", "settings-advanced", "leave"];
  await expect(tid(page, "leave")).toBeVisible();
  const boxes = await Promise.all(rows.map(async (id) => (await tid(page, id).boundingBox())!));
  expect(new Set(boxes.map(({ height }) => height))).toEqual(new Set([48]));
  await expect(tid(page, "back")).toBeInViewport({ ratio: 1 });
  expect(await fits(page)).toBe(true);
  const before = await ground(page);
  const theme = page.getByRole("switch", { name: t.settings.dark });
  await expect(theme).toHaveAttribute("aria-checked", "false");
  await theme.click();
  await expect(theme).toHaveAttribute("aria-checked", "true");
  expect(await ground(page)).not.toBe(before);
  await tid(page, "settings-accounts").click();
  await expect(page).toHaveURL(/\/accounts$/);
  await page.goto("/settings");
  await tid(page, "settings-language").click();
  await tid(page, "settings-language-es").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(page).toHaveURL(/\/settings$/);
});

test("the old addresses lead to where their things are now", async ({ page }) => {
  await enter(page);
  for (const [old, now] of [["/profile", "/settings"], ["/operations", "/movements"], ["/dollars", "/loan"], ["/es/dollars", "/loan"]]) {
    await page.goto(old);
    await expect(page, old).toHaveURL(new RegExp(`${now}$`));
    await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toBeVisible();
  }
});

test("each place has two buttons at most, and copper is on one thing and no more, by day and by night", async ({ page }) => {
  // Solid on a button; at Home, the edge of the card that is the next thing to do.
  const COPPER = { light: "rgb(160, 78, 44)", dark: "rgb(217, 141, 99)" };
  const copper = async (scheme: "light" | "dark") =>
    page.locator("body *").filter({ visible: true }).evaluateAll((all, colour) => {
      const ones = all.filter((one) => { const look = getComputedStyle(one); return look.backgroundColor === colour || (look.borderTopColor === colour && look.borderTopWidth !== "0px"); });
      // The edge of a card is drawn by a part of it with no name of its own: it is the card's.
      return [...new Set(ones.map((one) => one.closest<HTMLElement>("[data-testid]")?.dataset.testid))];
    }, COPPER[scheme]);
  await enterTest(page);
  const see = async (mains: Record<"bonds" | "loan" | "account", string>, most: Record<"bonds" | "loan" | "account", number>) => {
    for (const place of ["bonds", "loan", "account"] as const) {
      await goPlace(page, place);
      await expect(tid(page, "main-buttons")).toBeVisible();
      await expect(tid(page, "main-buttons").locator("a, button")).toHaveCount(most[place]);
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
        await expect.poll(() => copper(scheme), `${place} ${scheme}`).toEqual([mains[place]]);
      }
    }
  };
  await see({ bonds: "buy-bonds", loan: "loan-to-bonds", account: "get-usdc" }, { bonds: 2, loan: 1, account: 2 });
  await goPlace(page, "bonds");
  await takeBonds(page);
  await expect(tid(page, "go-sell")).toBeVisible();
  await see({ bonds: "buy-bonds", loan: "go-get", account: "home-borrow" }, { bonds: 2, loan: 1, account: 2 });
  await goPlace(page, "loan");
  await tid(page, "go-get").click();
  await pressConfirm(page, "get");
  await tid(page, "back-to-account").click();
  await see({ bonds: "buy-bonds", loan: "go-give-back", account: "go-send" }, { bonds: 2, loan: 2, account: 2 });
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

test("the growth of the bonds is the main thing on Earn, with its buttons in view: under it on a phone, beside it on a desk", async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
  const seen = async (chart: ReturnType<typeof tid>, buttons: string[]) => {
    const box = (await chart.boundingBox())!;
    const { height } = page.viewportSize()!;
    expect(box.height / height).toBeGreaterThan(0.38);
    const end = isMobile ? (await tid(page, "place-bar").boundingBox())!.y : height;
    for (const id of buttons) {
      const button = (await tid(page, id).boundingBox())!;
      if (isMobile) expect(button.y).toBeGreaterThanOrEqual(box.y + box.height);
      else expect(button.x + button.width).toBeLessThanOrEqual(box.x);
      expect(button.y + button.height).toBeLessThanOrEqual(end);
    }
  };
  await enterEarn(page);
  // At zero it is the same chart, empty, with the same two buttons.
  await expect(tid(page, "growth-empty")).toBeVisible();
  await seen(tid(page, "growth"), ["buy-bonds", "go-sell"]);
  const heights = await tid(page, "main-buttons").getByRole("button").evaluateAll((all) => all.map((one) => one.getBoundingClientRect().height));
  expect(new Set(heights).size).toBe(1);
  await takeBonds(page);
  await expect(tid(page, "growth")).toBeVisible();
  await seen(tid(page, "growth"), ["buy-bonds", "go-sell"]);
});

test("on a phone nothing of Earn is cut by the bar in the first view", async ({ page, isMobile }) => {
  test.skip(!isMobile, "a desk has no bar");
  const whole = async (where: string) => {
    const bar = (await tid(page, "place-bar").boundingBox())!.y;
    const cut = await page.locator("main button, main section:not([data-testid=first-view])").filter({ visible: true }).evaluateAll((all, y) => all.filter((one) => {
      const { top, bottom } = one.getBoundingClientRect();
      return top < y - 1 && bottom > y;
    }).map((one) => one.outerHTML.slice(0, 80)), bar);
    expect(cut, where).toEqual([]);
  };
  await enterEarn(page);
  for (const height of [667, 740, 844, 932]) {
    await page.setViewportSize({ width: height === 667 ? 375 : 390, height });
    await expect(tid(page, "buy-bonds")).toBeInViewport({ ratio: 1 });
    await expect(tid(page, "go-sell")).toBeInViewport({ ratio: 1 });
    await whole(`empty at ${height}`);
  }
  await takeBonds(page);
  for (const height of [667, 740, 844, 932]) {
    await page.setViewportSize({ width: height === 667 ? 375 : 390, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(tid(page, "go-sell")).toBeInViewport({ ratio: 1 });
    await whole(`with bonds at ${height}`);
  }
  await goPlace(page, "loan");
  await tid(page, "go-get").click();
  await pressConfirm(page, "get");
  await tid(page, "back-to-account").click();
  await goPlace(page, "bonds");
  for (const height of [667, 740, 844, 932]) {
    await page.setViewportSize({ width: height === 667 ? 375 : 390, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(tid(page, "owed")).toBeInViewport({ ratio: 1 });
    await expect(tid(page, "go-sell")).toBeInViewport({ ratio: 1 });
    await whole(`with a debt at ${height}`);
  }
});

test("the band says one line on every kind of page, and has nothing to press", async ({ page }) => {
  for (const path of ["/", "/login", "/vault"]) {
    await page.goto(path);
    await expect(tid(page, "test-mark")).toHaveText(t.header.note.mock);
    await expect(tid(page, "network-bar")).toHaveText(t.header.note.mock);
    await expect(tid(page, "network-bar").locator("button, a, summary, input, select")).toHaveCount(0);
  }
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
  // Each picture is over its words. The yield is as large as a step, so on a desk its picture is beside them.
  for (const id of ["yield", "cost", "risk"] as const) {
    const [words, drawing] = [(await tid(page, `question-${id}`).boundingBox())!, (await page.getByRole("img", { name: t.enter.pictures[id], exact: true }).boundingBox())!];
    if (isMobile || id !== "yield") expect(drawing.y + drawing.height).toBeLessThanOrEqual(words.y);
    else expect(drawing.x + drawing.width).toBeLessThanOrEqual(words.x);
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
  await tid(page, "mainnet-proof").focus();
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

test("the first view is the window's: whole, with nothing of the next section, and the page ends on its one action", async ({ page, isMobile }) => {
  for (const [width, height] of isMobile ? [[390, 844], [360, 740]] : [[1440, 900], [1280, 720], [1290, 670], [1512, 982], [1024, 768], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    for (const seen of [page.getByRole("heading", { level: 1 }), tid(page, "hero-picture"), tid(page, "enter-start"), tid(page, "enter-note"), tid(page, "enter-mainnet")]) await expect(seen, `${width}`).toBeInViewport({ ratio: 1 });
    expect((await tid(page, "mainnet-band").boundingBox())!.y, `${width}`).toBeGreaterThanOrEqual(height - 1);
    // On a desk the picture is the larger half.
    if (!isMobile) expect((await tid(page, "hero-picture").boundingBox())!.width / width).toBeGreaterThan(0.4);
  }
  const end = tid(page, "enter-end-start");
  await end.scrollIntoViewIfNeeded();
  await expect(end).toHaveAttribute("href", /\/login$/);
  expect((await end.boundingBox())!.y).toBeGreaterThan((await tid(page, "question-risk").boundingBox())!.y);
});

test("the first view holds its words and its button in every language", async ({ page, isMobile }) => {
  for (const language of ["es", "en", "pt"]) {
    for (const [width, height] of isMobile ? [[375, 740], [360, 740]] : [[1280, 720], [1290, 670]]) {
      await page.setViewportSize({ width, height });
      await page.goto(`/${language}`);
      for (const seen of [page.getByRole("heading", { level: 1 }), tid(page, "hero-picture"), tid(page, "enter-start"), tid(page, "enter-mainnet")]) await expect(seen, `${language} ${width}`).toBeInViewport({ ratio: 1 });
      expect(await fits(page), `${language} ${width}`).toBe(true);
    }
  }
});

test("the run on mainnet is told in eight steps, one under another on a phone and in two rows of four on a desk, and the first view leads to it", async ({ page, isMobile }) => {
  await page.goto("/");
  await tid(page, "enter-mainnet").click();
  await expect(page.locator("#mainnet-title")).toBeInViewport({ ratio: 1 });
  const boxes = await tid(page, "mainnet-step").evaluateAll((all) => all.map((one) => one.getBoundingClientRect()).map(({ left, right, top, bottom }) => ({ left, right, top, bottom })));
  expect(boxes).toHaveLength(8);
  for (const [index, next] of boxes.slice(1).entries()) {
    if (isMobile || index === 3) expect(boxes[index].bottom).toBeLessThanOrEqual(next.top + 1);
    else expect(boxes[index].right).toBeLessThanOrEqual(next.left + 1);
  }
  // Mainnet is off in these runs: the record is there, and no way in.
  await expect(tid(page, "mainnet-enter")).toHaveCount(0);
});

test("every section of the first screen begins at the same left edge", async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const left = (part: Locator) => part.evaluate((element) => element.getBoundingClientRect().left);
  for (const width of isMobile ? [390, 360] : [1280, 1290, 1440, 1728]) {
    await page.setViewportSize({ width, height: 900 });
    const edge = await left(page.getByRole("banner").getByRole("link").first());
    const step = (number: number) => tid(page, "how-track").locator(`[data-step="${number}"]`);
    const parts: Record<string, Locator> = {
      headline: page.getByRole("heading", { level: 1 }),
      start: tid(page, "enter-start"),
      mainnet: page.locator("#mainnet-title"),
      how: page.locator("#how-title"),
      "step 1": step(1).getByRole("heading", { level: 3 }),
      "step 3": step(3).getByRole("heading", { level: 3 }),
      cost: tid(page, "question-cost").getByRole("heading"),
      end: tid(page, "enter-end").getByRole("heading"),
      "end button": tid(page, "enter-end-start"),
      proof: tid(page, "enter-proof"),
      foot: page.getByRole("contentinfo").getByRole("link").first(),
    };
    for (const [name, part] of Object.entries(parts)) expect(Math.abs((await left(part)) - edge), `${name} at ${width}`).toBeLessThanOrEqual(1);
    // In the second step the picture is at the left: its orbit begins at the edge, not the empty ground around it.
    if (!isMobile) expect(Math.abs((await left(step(2).locator("ellipse"))) - edge), `step 2 at ${width}`).toBeLessThanOrEqual(8);
  }
});

test("on a desk the pictures of the steps change sides, and on a phone each is over its words", async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  for (const step of [1, 2, 3]) {
    const one = tid(page, "how-track").locator(`[data-step="${step}"]`);
    const [scene, words] = [(await one.locator("> div").first().boundingBox())!, (await one.locator("> div").last().boundingBox())!];
    if (isMobile) expect(scene.y + scene.height).toBeLessThanOrEqual(words.y);
    // The last tenth of the second scene has nothing drawn but half a coin.
    else if (step === 2) expect(scene.x + scene.width * 0.96).toBeLessThanOrEqual(words.x);
    else expect(words.x + words.width).toBeLessThanOrEqual(scene.x);
  }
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
  const top = () => tid(page, "mainnet-band").evaluate((element) => element.getBoundingClientRect().top);
  for (const down of [0, 300, 600, 900]) {
    await page.evaluate((y) => window.scrollTo(0, y), down);
    expect(await bottom("enter-mainnet")).toBeLessThanOrEqual(await top());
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

test("whoever is inside is taken from the ways in to Home", async ({ page }) => {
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
