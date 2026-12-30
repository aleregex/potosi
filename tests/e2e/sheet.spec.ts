/**
 * The account and the sheet that opens over it, in a real browser: the keyboard
 * stays inside, Esc closes it, the focus goes back, and the page keeps its
 * address and its place. The figures of each operation are in money.spec.ts.
 */
import { expect, test } from "@playwright/test";
import { SCALE } from "../../lib/potosi";
import { LIVE, bondsOf } from "./mode";
import { fits, pressMore, receiptHash, solidOnes, tid } from "./nav";

test.skip(LIVE, "says nothing about the network");

test.beforeEach(async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await tid(page, "enter-test").click();
  await expect(tid(page, "get-bonds")).toBeVisible();
});

test("an account with nothing offers two ways to have bonds, says how it works in a press, and shows every form with what is missing", async ({ page }) => {
  await expect(page).toHaveURL(/\/account$/);
  await expect(tid(page, "get-bonds")).toHaveText("Get 1,000 test bonds");
  await expect(tid(page, "main-buy")).toHaveText("Buy bonds with test USDC");
  await expect(await solidOnes(page)).toHaveCount(1);
  await expect(tid(page, "growth-empty")).toBeVisible();
  await expect(tid(page, "growth-line")).toHaveCount(0);
  for (const [id, form, why] of [
    ["go-get", "get", "Taking out dollars needs bonds."],
    ["go-give-back", "give-back", "You owe nothing."],
    ["go-sell", "sell", "You have no bonds to sell yet."],
  ]) {
    await tid(page, id).click();
    await expect(tid(page, "first-text")).toHaveText(why);
    for (const part of ["first-go-buy", `${form}-amount`, `${form}-submit`]) await expect(tid(page, part)).toBeInViewport({ ratio: 1 });
    await expect(await solidOnes(page)).toHaveCount(1);
    await expect(tid(page, `${form}-amount`)).toBeDisabled();
    await expect(tid(page, `${form}-submit`)).toHaveAttribute("aria-disabled", "true");
    await tid(page, `${form}-submit`).click({ force: true });
    await tid(page, `${form}-submit`).press("Enter");
    await expect(tid(page, "receipt")).toHaveCount(0);
    expect(await bondsOf(page, null)).toEqual({ wallet: 0n, kept: 0n, owed: 0n });
    await tid(page, "sheet-close").click();
  }
  await expect(tid(page, "operation")).toHaveCount(0);
  // What is missing leads to buying, in the same sheet.
  await tid(page, "go-get").click();
  await tid(page, "first-go-buy").click();
  await expect(tid(page, "get-usdc")).toBeVisible();
  await tid(page, "sheet-close").click();
  await page.goto("/profile");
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
  // At the bottom of a phone, in the middle of a desk. Both are measured in the room the browser gives to what is
  // fixed over the page, as the sheet is: where a scrollbar keeps room of its own, as on Linux, that is not the window.
  await expect(async () => {
    const box = (await sheet.boundingBox())!;
    const room = await page.evaluate(() => {
      const probe = document.createElement("div");
      probe.style.cssText = "position:fixed;inset:0;visibility:hidden;pointer-events:none";
      document.body.append(probe);
      const { x, y, width, height } = probe.getBoundingClientRect();
      probe.remove();
      return { x, y, width, height };
    });
    if (isMobile) expect(Math.abs(box.y + box.height - (room.y + room.height))).toBeLessThanOrEqual(1);
    else expect(Math.abs(box.y * 2 + box.height - (room.y * 2 + room.height))).toBeLessThanOrEqual(2);
    expect(Math.abs(box.x * 2 + box.width - (room.x * 2 + room.width))).toBeLessThanOrEqual(2);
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

test("the emergency exit is under More: closed without dollars, and with them it swaps them for bonds in the same sheet", async ({ page }) => {
  await pressMore(page, "go-exit");
  await expect(tid(page, "first-text")).toHaveText("You have no dollars to swap.");
  await expect(tid(page, "exit-amount")).toBeDisabled();
  await expect(tid(page, "exit-submit")).toHaveAttribute("aria-disabled", "true");
  await expect(await solidOnes(page)).toHaveCount(1);
  await tid(page, "sheet-close").click();

  await tid(page, "get-bonds").click();
  await tid(page, "main-get").click();
  await tid(page, "get-submit").click();
  await tid(page, "back-to-account").click();
  await pressMore(page, "go-exit");
  await expect(tid(page, "sheet")).toContainText("Works even if the price sources fail. Costs up to 0.5% more.");
  await tid(page, "exit-amount").fill("100");
  await expect(tid(page, "exit-give")).toHaveText("$100.00");
  await expect(tid(page, "exit-receive")).toHaveText(/^91\.\d\d bonds$/);
  await expect(tid(page, "exit-extra")).toHaveText(/^0\.4\d bonds$/);
  expect(await fits(page)).toBe(true);
  await expect(tid(page, "exit-submit")).toBeInViewport({ ratio: 1 });
  await tid(page, "exit-amount-max").click();
  await expect(tid(page, "exit-amount")).toHaveValue("300");
  await tid(page, "exit-submit").click();
  expect(await receiptHash(page)).toMatch(/\S/);
  await expect(tid(page, "receipt-amount")).toHaveText("$300");
  await expect(tid(page, "receipt-dollars")).toHaveText("$0.00");
  await expect(page).toHaveURL(/\/account$/);
  const after = await bondsOf(page, null);
  expect(after).toMatchObject({ kept: 1_000n * SCALE, owed: 300n * SCALE });
  expect(after.wallet).toBeGreaterThan(274n * SCALE);
  expect(after.wallet).toBeLessThan(276n * SCALE);
});

test("the bar chooses an amount with the keyboard and with the pointer, and what is sent is what the field says", async ({ page }) => {
  await tid(page, "get-bonds").click();
  await tid(page, "main-get").click();
  const [bar, field] = [tid(page, "get-amount-slider"), tid(page, "get-amount")];
  await expect(field).toHaveValue("300");
  await bar.focus();
  await page.keyboard.press("End");
  await expect(field).toHaveValue("976.50");
  await expect(bar).toHaveAttribute("aria-valuetext", "$976.50, 100% of what is possible");
  await expect(tid(page, "get-near")).toBeVisible();
  await page.keyboard.press("Home");
  await expect(field).toHaveValue("");
  await expect(tid(page, "get-submit")).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(field).toHaveValue("19.53");
  const box = (await bar.boundingBox())!;
  await page.mouse.move(box.x + 14, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 20, { steps: 5 });
  await page.mouse.up();
  await expect(bar).toHaveValue("50");
  await expect(field).toHaveValue("488.25");
  await expect(tid(page, "get-owe")).toHaveText("$488.25");
  await expect(tid(page, "get-near")).toHaveCount(0);
  await tid(page, "get-submit").click();
  await expect(tid(page, "receipt-amount")).toHaveText("$488.25");
  expect(await bondsOf(page, null)).toEqual({ wallet: 0n, kept: 1_000n * SCALE, owed: 4_882_500_000n });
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
  for (const id of ["go-more", "go-get", "buy-bonds", "go-sell"]) {
    await tid(page, id).click();
    await expect(tid(page, "sheet-title")).toBeVisible();
    await check(id);
    await tid(page, "sheet-close").click();
  }
  for (const path of ["/bonds", "/dollars", "/deposit", "/get", "/free", "/start", "/yield", "/operations", "/profile"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toBeVisible();
    await check(path);
  }
  await tid(page, "go-how").click();
  await expect(tid(page, "sheet-title")).toBeVisible();
  await check("go-how");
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

test("the operation takes the place of the form, and cannot be missed by the keyboard or by a screen reader", async ({ page }) => {
  await tid(page, "get-bonds").click();
  await expect(tid(page, "main-get")).toBeVisible();
  // Everything the simulation does is instant: the page is stopped in the middle of it.
  await page.evaluate(() => {
    new MutationObserver((_, observer) => {
      const progress = document.querySelector<HTMLElement>("dialog[open] [data-testid=progress]");
      if (progress === null) return;
      observer.disconnect();
      const form = document.querySelector<HTMLElement>("[data-testid=get-amount]");
      Object.assign(window, { seen: { formShown: form?.checkVisibility() ?? false, status: progress.querySelector("[role=status]")?.textContent, inDialog: progress.closest("dialog") !== null } });
    }).observe(document.body, { subtree: true, childList: true });
  });
  await tid(page, "main-get").click();
  await tid(page, "get-submit").click();
  await expect(tid(page, "receipt-amount")).toHaveText("$300");
  await expect(tid(page, "sheet").getByTestId("mark")).toHaveAttribute("data-mark", "done");
  expect(await page.evaluate(() => (window as unknown as { seen: unknown }).seen)).toMatchObject({ formShown: false, status: expect.stringContaining("Taking out $300"), inDialog: true });
});

test("the account shows three operations and the way to all, and the legend of its chart opens with the keyboard", async ({ page }) => {
  await tid(page, "get-bonds").click();
  await tid(page, "main-get").click();
  await tid(page, "get-submit").click();
  await tid(page, "back-to-account").click();
  await tid(page, "go-give-back").click();
  await tid(page, "give-back-submit").click();
  await tid(page, "back-to-account").click();
  await expect(tid(page, "operation")).toHaveCount(3);
  const legend = tid(page, "growth-info").getByTestId("growth-legend");
  await expect(page.getByTestId("growth-legend")).toBeHidden();
  await tid(page, "growth-info").locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(legend).toBeVisible();
  await expect(legend).toContainText("not guaranteed");
  expect(await fits(page)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("growth-legend")).toBeHidden();
  await tid(page, "operations-all").click();
  await expect(page).toHaveURL(/\/operations$/);
  await expect(tid(page, "operation")).toHaveCount(4);
  // From inside, the brand leads to the account.
  await tid(page, "brand").click();
  await expect(page).toHaveURL(/\/account$/);
});
