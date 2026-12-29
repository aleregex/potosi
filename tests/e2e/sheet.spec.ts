/**
 * The account and the sheet that opens over it, in a real browser: the keyboard
 * stays inside, Esc closes it, the focus goes back, and the page keeps its
 * address and its place. The figures of each operation are in money.spec.ts.
 */
import { expect, test } from "@playwright/test";
import { SCALE } from "../../lib/potosi";
import { LIVE, bondsOf } from "./mode";
import { fits, pressMore, solidOnes, tid } from "./nav";

test.skip(LIVE, "says nothing about the network");

test.beforeEach(async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await tid(page, "enter-test").click();
  await expect(tid(page, "get-bonds")).toBeVisible();
});

test("an account with nothing offers two ways to have bonds, says how it works in a press, and why the rest waits", async ({ page }) => {
  await expect(page).toHaveURL(/\/account$/);
  await expect(tid(page, "get-bonds")).toHaveText("Get 1,000 test bonds");
  await expect(tid(page, "main-buy")).toHaveText("Buy bonds with test USDC");
  await expect(await solidOnes(page)).toHaveCount(1);
  for (const id of ["go-get", "go-give-back", "go-sell"]) {
    await expect(tid(page, id)).toHaveAttribute("aria-disabled", "true");
    await tid(page, id).click({ force: true });
    await expect(tid(page, "why-not")).toBeInViewport({ ratio: 1 });
    await expect(tid(page, "why-not")).toHaveText((await page.getByTestId(`${id}-why`).textContent())!);
    await expect(tid(page, "sheet")).toHaveCount(0);
  }
  await tid(page, "go-how").click();
  await expect(tid(page, "how-strip").getByRole("listitem")).toHaveCount(3);
});

test("the sheet keeps the keyboard, closes with Esc and gives the focus back", async ({ page, isMobile }) => {
  await tid(page, "get-bonds").click();
  await expect(tid(page, "main-get")).toBeVisible();
  await tid(page, "go-sell").scrollIntoViewIfNeeded();
  const scrolled = await page.evaluate(() => window.scrollY);
  await tid(page, "go-sell").focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await expect(sheet).toHaveAccessibleName(/\S/);
  expect(await fits(page)).toBe(true);
  // At the bottom of a phone, in the middle of a desk.
  await expect(async () => {
    const box = (await sheet.boundingBox())!;
    const window = page.viewportSize()!;
    if (isMobile) expect(Math.abs(box.y + box.height - window.height)).toBeLessThanOrEqual(1);
    else expect(Math.abs(box.y * 2 + box.height - window.height)).toBeLessThanOrEqual(2);
    expect(Math.abs(box.x * 2 + box.width - window.width)).toBeLessThanOrEqual(2);
  }).toPass();
  // The page behind can never be reached. The browser's own bar can, and then the focus is on nothing of the page.
  for (let press = 0; press < 12; press++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement === document.body || document.querySelector("dialog[open]")!.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(tid(page, "go-sell")).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
  await expect(page).toHaveURL(/\/account$/);
});

test("a whole loan happens without leaving the account, and a page left with a sheet open comes back without it", async ({ page }) => {
  const visited: string[] = [];
  page.on("framenavigated", (frame) => visited.push(new URL(frame.url()).pathname));
  await tid(page, "get-bonds").click();
  await expect(tid(page, "main-get")).toBeVisible();
  for (const [open, submit, done] of [
    ["go-deposit", "deposit-submit", "back-to-account"],
    ["go-get", "get-submit", "back-to-account"],
    ["go-give-back", "give-back-submit", "receipt-withdraw"],
  ]) {
    if (open === "go-deposit") await pressMore(page, open);
    else await tid(page, open).click();
    await tid(page, submit).click();
    await expect(tid(page, "receipt")).toBeVisible();
    await expect(await solidOnes(page)).toHaveCount(1);
    await tid(page, done).click();
  }
  await tid(page, "withdraw-submit").click();
  await expect(tid(page, "go-free")).toBeVisible();
  expect(visited.filter((path) => path !== "/account")).toEqual([]);
  // The try with too much has a screen of its own.
  await tid(page, "go-free").click();
  await expect(page).toHaveURL(/\/free$/);
  await page.goBack();
  await expect(tid(page, "rows")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("no action of the first screens is underlined, and each is tall enough for a finger", async ({ page }) => {
  await tid(page, "get-bonds").click();
  await expect(tid(page, "main-get")).toBeVisible();
  const check = async (where: string) => {
    const wrong = await page.locator("main :is(a, button, summary), dialog[open] :is(a, button)").filter({ visible: true }).evaluateAll((all) =>
      all.filter((one) => getComputedStyle(one).textDecorationLine.includes("underline") || one.getBoundingClientRect().height < 43.5).map((one) => one.textContent),
    );
    expect(wrong, where).toEqual([]);
  };
  await check("account");
  for (const id of ["go-more", "go-get", "buy-bonds", "go-sell", "go-how"]) {
    await tid(page, id).click();
    await expect(tid(page, "sheet-title")).toBeVisible();
    await check(id);
    await tid(page, "sheet-close").click();
  }
  for (const path of ["/bonds", "/dollars", "/deposit", "/get", "/free", "/start"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toBeVisible();
    await check(path);
  }
});

test("the two commonest actions stay in reach of a thumb, and selling pays what it said", async ({ page, isMobile }) => {
  await tid(page, "get-bonds").click();
  for (const id of ["main-buy", "main-get"]) await expect(tid(page, id)).toBeInViewport({ ratio: 1 });
  if (isMobile) {
    await page.evaluate(() => window.scrollTo(0, 200));
    for (const id of ["main-buy", "main-get"]) await expect(tid(page, id)).toBeInViewport({ ratio: 1 });
  }
  await pressMore(page, "go-deposit");
  await tid(page, "deposit-submit").click();
  await tid(page, "back-to-account").click();
  await tid(page, "go-sell").click();
  await tid(page, "sell-amount").fill("100");
  const paid = (await tid(page, "sell-receive").textContent())!;
  await tid(page, "sell-submit").click();
  await expect(tid(page, "receipt-amount")).toHaveText("100 bonds");
  await expect(tid(page, "receipt-got")).toHaveText(paid);
  await expect(tid(page, "receipt-kept")).toHaveText("900 bonds");
  await tid(page, "back-to-account").click();
  await expect(tid(page, "row-dollars-figure")).toHaveText(paid);
  expect(await bondsOf(page, null)).toMatchObject({ wallet: 0n, kept: 900n * SCALE, owed: 0n });
});
