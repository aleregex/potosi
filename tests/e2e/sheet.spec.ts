/**
 * The account and the sheet that opens over it, in a real browser: the keyboard
 * stays inside, Esc closes it, the focus goes back, and the page keeps its
 * address and its place. The figures of each operation are in money.spec.ts.
 */
import { expect, test } from "@playwright/test";
import { LIVE } from "./mode";
import { fits, solidOnes, tid } from "./nav";

test.skip(LIVE, "says nothing about the network");

test.beforeEach(async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await tid(page, "enter-test").click();
  await expect(tid(page, "get-bonds")).toBeVisible();
});

test("an account with nothing says how it works, offers two ways to have bonds, and why the rest waits", async ({ page }) => {
  await expect(page).toHaveURL(/\/account$/);
  await expect(tid(page, "how-strip").getByRole("listitem")).toHaveCount(3);
  await expect(tid(page, "get-bonds")).toHaveText("Get 1,000 test bonds");
  await expect(tid(page, "buy-bonds")).toHaveText("Buy bonds with test USDC");
  await expect(await solidOnes(page)).toHaveCount(1);
  for (const id of ["go-deposit", "go-withdraw", "go-get", "go-give-back"]) {
    await expect(tid(page, id)).toHaveAttribute("aria-disabled", "true");
    await expect(tid(page, `${id}-why`)).toBeVisible();
    await tid(page, id).click({ force: true });
    await expect(tid(page, "sheet")).toHaveCount(0);
  }
  // Afterwards how it works is one press away.
  await tid(page, "get-bonds").click();
  await expect(tid(page, "how-strip")).toHaveCount(0);
  await tid(page, "how-it-works").locator("summary").click();
  await expect(tid(page, "how-strip")).toBeVisible();
});

test("the sheet keeps the keyboard, closes with Esc and gives the focus back", async ({ page, isMobile }) => {
  await tid(page, "get-bonds").click();
  await expect(tid(page, "go-deposit")).toHaveClass(/bg-ink/);
  await tid(page, "go-deposit").scrollIntoViewIfNeeded();
  const scrolled = await page.evaluate(() => window.scrollY);
  await tid(page, "go-deposit").focus();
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
  await expect(tid(page, "go-deposit")).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
  await expect(page).toHaveURL(/\/account$/);
});

test("a whole loan happens without leaving the account, and a page left with a sheet open comes back without it", async ({ page }) => {
  const visited: string[] = [];
  page.on("framenavigated", (frame) => visited.push(new URL(frame.url()).pathname));
  await tid(page, "get-bonds").click();
  await expect(tid(page, "go-deposit")).toHaveClass(/bg-ink/);
  for (const [open, submit, done] of [
    ["go-deposit", "deposit-submit", "back-to-account"],
    ["go-get", "get-submit", "back-to-account"],
    ["go-give-back", "give-back-submit", "receipt-withdraw"],
  ]) {
    await tid(page, open).click();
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
  await expect(tid(page, "go-deposit")).toHaveClass(/bg-ink/);
  const check = async (where: string) => {
    const wrong = await page.locator("main :is(a, button, summary), dialog[open] :is(a, button)").filter({ visible: true }).evaluateAll((all) =>
      all.filter((one) => getComputedStyle(one).textDecorationLine.includes("underline") || one.getBoundingClientRect().height < 43.5).map((one) => one.textContent),
    );
    expect(wrong, where).toEqual([]);
  };
  await check("account");
  for (const id of ["go-deposit", "go-get", "buy-bonds", "go-yield"]) {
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
