/**
 * The three places and the sheet that opens over them, in a real browser: the keyboard
 * stays inside, Esc closes it, the focus goes back, and the page keeps its
 * address and its place. The figures of each operation are in money.spec.ts.
 */
import { expect, test, type Page } from "@playwright/test";
import { MockWorld, ORACLE_NAMES, SCALE } from "../../lib/potosi";
import { LIVE, bondsOf } from "./mode";
import { enterEarn, expectDollars, fits, goPlace, pressAdjust, receiptHash, solidOnes, takeBonds, tid } from "./nav";

test.skip(LIVE, "says nothing about the network");

/** Every price source of the simulated world stops answering, as the page finds it when it is loaded again. */
async function failPrices(page: Page) {
  const world = MockWorld.restore((await page.evaluate(() => sessionStorage.getItem("potosi.mock.world")))!)!;
  for (const name of ORACLE_NAMES) world.tamperOracle(name, { failing: true });
  await page.evaluate((saved) => sessionStorage.setItem("potosi.mock.world", saved), world.save());
  await page.reload();
}

test.beforeEach(async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
  await enterEarn(page);
  await expect(tid(page, "get-usdc")).toBeVisible();
});

test("an account with nothing has one step to take, test USDC and then bonds bought with it, says how it works in a press, and shows a form with what is missing", async ({ page }) => {
  await expect(page).toHaveURL(/\/bonds$/);
  await expect(tid(page, "get-usdc")).toHaveText("Get 1,000 test USDC");
  // Nothing gives bonds for nothing, and there is nothing to buy with yet.
  for (const id of ["get-bonds", "buy-bonds"]) await expect(tid(page, id)).toHaveCount(0);
  await expect(await solidOnes(page)).toHaveCount(1);
  await expect(tid(page, "growth-empty")).toBeVisible();
  await expect(tid(page, "growth-line")).toHaveCount(0);
  await goPlace(page, "account");
  await tid(page, "go-send").click();
  await expect(tid(page, "first-text")).toHaveText("You have no dollars to send.");
  for (const part of ["first-go-loan", "send-amount", "send-submit"]) await expect(tid(page, part)).toBeInViewport({ ratio: 1 });
  await expect(await solidOnes(page)).toHaveCount(1);
  for (const field of ["send-to", "send-amount"]) await expect(tid(page, field)).toBeDisabled();
  await expect(tid(page, "send-submit")).toHaveAttribute("aria-disabled", "true");
  await tid(page, "send-submit").click({ force: true });
  await tid(page, "send-submit").press("Enter");
  await expect(tid(page, "receipt")).toHaveCount(0);
  expect(await bondsOf(page, null)).toEqual({ wallet: 0n, kept: 0n, owed: 0n });
  // Dollars come from the loan, which first needs bonds and leads to them.
  await tid(page, "first-go-loan").click();
  await expect(page).toHaveURL(/\/loan$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await tid(page, "loan-to-bonds").click();
  // The USDC counts in what the account has, and then the one button buys bonds with it.
  await tid(page, "get-usdc").click();
  await expect(tid(page, "buy-bonds")).toHaveText("Buy bonds");
  await expect(await solidOnes(page)).toHaveCount(1);
  await tid(page, "buy-bonds").click();
  await expect(tid(page, "buy-submit")).not.toHaveAttribute("aria-disabled", "true");
  await tid(page, "sheet-close").click();
  await goPlace(page, "account");
  await expect(tid(page, "held")).toHaveText("$1,000.00");
  await expect(tid(page, "home-earn-text")).toHaveText("1,000 USDC ready to buy bonds.");
  await expect(tid(page, "home-buy")).toHaveText("Buy bonds");
  await expect(await solidOnes(page)).toHaveCount(1);
  await tid(page, "held-open").click();
  await expect(tid(page, "have-usdc").getByRole("definition")).toHaveText("$1,000.00");
  await tid(page, "sheet-close").click();
  await expect(tid(page, "operation")).toHaveCount(0);
  await tid(page, "go-settings").click();
  await tid(page, "go-how").click();
  await expect(tid(page, "how-strip").getByRole("listitem")).toHaveCount(3);
  // How the bonds earn is a page, and its way back is here.
  await tid(page, "how-yield").click();
  await expect(page).toHaveURL(/\/yield$/);
  await expect(tid(page, "chart-caption")).toBeVisible();
  await tid(page, "back").click();
  await expect(page).toHaveURL(/\/settings$/);
});

test("borrowing with free bonds sets them aside first, in the same sheet and in one press, and says both steps before", async ({ page }) => {
  await takeBonds(page);
  await expect(tid(page, "go-sell")).toBeVisible();
  await goPlace(page, "loan");
  await expect(tid(page, "available")).toHaveText("$976.50");
  await expect(tid(page, "backing")).toHaveCount(0);
  await tid(page, "go-get").click();
  await expect(tid(page, "steps-ahead").getByRole("listitem")).toHaveText([/^Step 1 of 2: .*locked/, /^Step 2 of 2: /]);
  await expect(tid(page, "steps-ahead")).toBeInViewport({ ratio: 1 });
  await tid(page, "get-submit").click();
  await expect(tid(page, "receipt-amount")).toHaveText("$300");
  expect(await bondsOf(page, null)).toEqual({ wallet: 0n, kept: 1_000n * SCALE, owed: 300n * SCALE });
  await tid(page, "back-to-account").click();
  await expect(tid(page, "aside")).toHaveText("1,000 locked");
  // With the bonds there already, the next one is a single step.
  await tid(page, "go-get").click();
  await expect(tid(page, "get-submit")).toBeVisible();
  await expect(tid(page, "steps-ahead")).toHaveCount(0);
});

test("dollars that the account holds are sent to an address, and the debt stays as it was", async ({ page }) => {
  await takeBonds(page);
  await goPlace(page, "loan");
  await tid(page, "go-get").click();
  await tid(page, "get-submit").click();
  await tid(page, "back-to-account").click();
  await goPlace(page, "account");
  await expect(tid(page, "held")).toHaveText("$1,085.00");
  await expectDollars(page, "$300.00");
  await tid(page, "go-send").click();
  await expect(tid(page, "send-submit")).toHaveAttribute("aria-disabled", "true");
  await tid(page, "send-test").click();
  await tid(page, "send-amount").fill("25");
  await expect(tid(page, "send-left")).toHaveText("$275.00");
  await expect(tid(page, "send-owe")).toHaveText("$300.00");
  const to = await tid(page, "send-to").inputValue();
  await expect(tid(page, "send-submit")).toBeInViewport({ ratio: 1 });
  await tid(page, "send-submit").click();
  await expect(tid(page, "receipt-amount")).toHaveText("$25");
  await expect(tid(page, "receipt-party")).toHaveText(to);
  await expect(tid(page, "receipt-dollars")).toHaveText("$275.00");
  await tid(page, "back-to-account").click();
  await expectDollars(page, "$275.00");
  await expect(tid(page, "held")).toHaveText("$1,060.00");
  await expect(tid(page, "operation").first()).toHaveAttribute("data-kind", "send");
  await expect(tid(page, "operation").first()).toContainText(`You sent dollars`);
  await expect(tid(page, "operation").first()).toContainText(to);
  expect(await bondsOf(page, null)).toMatchObject({ owed: 300n * SCALE });
  await expect(page).toHaveURL(/\/account$/);
});

test("the address to receive at is whole, and one press copies it", async ({ page, context, browserName }) => {
  test.skip(browserName !== "chromium", "only it can be asked what was copied");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await goPlace(page, "account");
  await tid(page, "go-receive").click();
  const address = (await tid(page, "receive-address").textContent())!;
  expect(address).toMatch(/^demo-/);
  await expect(await solidOnes(page)).toHaveCount(1);
  await tid(page, "receive-copy").click();
  await expect(tid(page, "receive-copy")).toHaveText("Copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(address);
});

test("the sheet keeps the keyboard, closes with Esc and gives the focus back", async ({ page, isMobile }) => {
  await takeBonds(page);
  await expect(tid(page, "go-sell")).toBeVisible();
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
  await expect(page).toHaveURL(/\/bonds$/);
});

test("a whole loan happens without leaving its place, asks for nothing on GitHub in the simulation, and a page left with a sheet open comes back without it", async ({ page }) => {
  await takeBonds(page);
  await expect(tid(page, "go-sell")).toBeVisible();
  await goPlace(page, "loan");
  const visited: string[] = [];
  page.on("framenavigated", (frame) => visited.push(new URL(frame.url()).pathname));
  for (const [open, submit, done] of [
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
  await expect(tid(page, "sheet-title")).toHaveText("Done. You owe nothing and your bonds are free.");
  await expect(await solidOnes(page)).toHaveCount(1);
  await expect(tid(page, "go-free")).toBeVisible();
  await expect(tid(page, "tell-author")).toHaveCount(0);
  expect(visited.filter((path) => path !== "/loan")).toEqual([]);
  expect(await bondsOf(page, null)).toEqual({ wallet: 1_000n * SCALE, kept: 0n, owed: 0n });
  // The try with too much has a screen of its own.
  await tid(page, "go-free").click();
  await expect(page).toHaveURL(/\/free$/);
  await page.goBack();
  await expect(tid(page, "main-buttons")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the emergency exit is in the loan only while the prices fail, and swaps the dollars for bonds in the same sheet", async ({ page }) => {
  await takeBonds(page);
  await expect(tid(page, "go-sell")).toBeVisible();
  await goPlace(page, "loan");
  await tid(page, "go-get").click();
  await tid(page, "get-submit").click();
  await tid(page, "back-to-account").click();
  await expect(tid(page, "go-exit")).toHaveCount(0);
  await failPrices(page);
  await tid(page, "go-exit").click();
  await expect(tid(page, "sheet")).toContainText("Works even if the price sources fail. Costs up to 0.5% more.");
  await tid(page, "exit-amount").fill("100");
  await expect(tid(page, "exit-give")).toHaveText("$100.00");
  await expect(tid(page, "exit-receive")).toHaveText(/^91\.\d\d bonds$/);
  await expect(tid(page, "exit-extra")).toHaveText("the normal swap is closed");
  await expect(await solidOnes(page)).toHaveCount(1);
  expect(await fits(page)).toBe(true);
  await expect(tid(page, "exit-submit")).toBeInViewport({ ratio: 1 });
  await tid(page, "exit-amount-max").click();
  await expect(tid(page, "exit-amount")).toHaveValue("300");
  await tid(page, "exit-submit").click();
  expect(await receiptHash(page)).toMatch(/\S/);
  await expect(tid(page, "receipt-amount")).toHaveText("$300");
  await expect(tid(page, "receipt-dollars")).toHaveText("$0.00");
  await expect(page).toHaveURL(/\/loan$/);
  const after = await bondsOf(page, null);
  expect(after).toMatchObject({ kept: 1_000n * SCALE, owed: 300n * SCALE });
  expect(after.wallet).toBeGreaterThan(274n * SCALE);
  expect(after.wallet).toBeLessThan(276n * SCALE);
});

test("the bar chooses an amount with the keyboard and with the pointer, and what is sent is what the field says", async ({ page }) => {
  await takeBonds(page);
  await goPlace(page, "loan");
  await tid(page, "go-get").click();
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
  await takeBonds(page);
  await expect(tid(page, "go-sell")).toBeVisible();
  await goPlace(page, "loan");
  await tid(page, "go-get").click();
  await tid(page, "get-submit").click();
  await tid(page, "back-to-account").click();
  const check = async (where: string) => {
    const wrong = await page.locator("main :is(a, button, summary), dialog[open] :is(a, button)").filter({ visible: true }).evaluateAll((all) =>
      all.filter((one) => getComputedStyle(one).textDecorationLine.includes("underline") || one.getBoundingClientRect().height < 43.5).map((one) => one.textContent),
    );
    expect(wrong, where).toEqual([]);
  };
  for (const [place, ids] of [["bonds", ["buy-bonds", "go-sell", "growth-how"]], ["loan", ["go-get", "go-give-back", "go-adjust", "go-helper", "loan-how"]], ["account", ["go-send", "go-receive", "home-how"]]] as const) {
    await goPlace(page, place);
    await expect(tid(page, "main-buttons")).toBeVisible();
    await check(place);
    for (const id of ids) {
      await tid(page, id).click();
      await expect(tid(page, "sheet-title")).toBeVisible();
      await check(id);
      await tid(page, "sheet-close").click();
    }
  }
  for (const path of ["/deposit", "/get", "/free", "/start", "/yield", "/movements", "/settings"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toBeVisible();
    await check(path);
  }
  await tid(page, "go-how").click();
  await expect(tid(page, "sheet-title")).toBeVisible();
  await check("go-how");
});

test("the two actions of Earn stay in reach of a thumb, and selling frees what it needs and pays what it said", async ({ page, isMobile }) => {
  await takeBonds(page);
  for (const id of ["buy-bonds", "go-sell"]) await expect(tid(page, id)).toBeInViewport({ ratio: 1 });
  if (isMobile) {
    await page.evaluate(() => window.scrollTo(0, 200));
    for (const id of ["buy-bonds", "go-sell"]) await expect(tid(page, id)).toBeInViewport({ ratio: 1 });
  }
  // Every bond is set aside, and nobody is sent anywhere to free them.
  await pressAdjust(page, "go-deposit");
  await tid(page, "deposit-submit").click();
  await tid(page, "back-to-account").click();
  await goPlace(page, "bonds");
  await tid(page, "go-sell").click();
  await tid(page, "sell-amount").fill("100");
  await expect(tid(page, "steps-ahead").getByRole("listitem")).toHaveCount(2);
  const paid = (await tid(page, "sell-receive").textContent())!;
  await tid(page, "sell-submit").click();
  await expect(tid(page, "receipt-amount")).toHaveText("100 bonds");
  await expect(tid(page, "receipt-got")).toHaveText(paid);
  await expect(tid(page, "receipt-kept")).toHaveText("900 bonds");
  await tid(page, "back-to-account").click();
  await goPlace(page, "account");
  await expectDollars(page, paid);
  expect(await bondsOf(page, null)).toMatchObject({ wallet: 0n, kept: 900n * SCALE, owed: 0n });
});

test("the operation takes the place of the form, and cannot be missed by the keyboard or by a screen reader", async ({ page }) => {
  await takeBonds(page);
  await expect(tid(page, "go-sell")).toBeVisible();
  await goPlace(page, "loan");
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
  await tid(page, "go-get").click();
  await tid(page, "get-submit").click();
  await expect(tid(page, "receipt-amount")).toHaveText("$300");
  await expect(tid(page, "sheet").getByTestId("mark")).toHaveAttribute("data-mark", "done");
  expect(await page.evaluate(() => (window as unknown as { seen: unknown }).seen)).toMatchObject({ formShown: false, status: expect.stringContaining("Borrowing $300"), inDialog: true });
});

test("the account shows its last three movements by day, and the whole list is a page of its own", async ({ page }) => {
  await takeBonds(page);
  await expect(tid(page, "go-sell")).toBeVisible();
  await goPlace(page, "loan");
  for (const [open, submit] of [["go-get", "get-submit"], ["go-give-back", "give-back-submit"], ["go-get", "get-submit"], ["go-give-back", "give-back-submit"]]) {
    await tid(page, open).click();
    await tid(page, submit).click();
    await tid(page, "back-to-account").click();
  }
  await goPlace(page, "account");
  await expect(tid(page, "operation")).toHaveCount(3);
  await expect(tid(page, "operations-day").getByRole("heading")).toHaveText(["Today"]);
  await tid(page, "operation").first().getByRole("button").click();
  await expect(tid(page, "receipt")).toBeVisible();
  await page.keyboard.press("Escape");
  await tid(page, "operations-all").click();
  await expect(page).toHaveURL(/\/movements$/);
  await expect(tid(page, "operation")).toHaveCount(6);
  await expect(tid(page, "place-bar").or(tid(page, "place-links"))).toHaveCount(0);
  await tid(page, "back").click();
  await expect(page).toHaveURL(/\/account$/);
  // From inside, the brand leads to Home.
  await goPlace(page, "loan");
  await tid(page, "brand").click();
  await expect(page).toHaveURL(/\/account$/);
});

test("the legend of the chart opens with the keyboard", async ({ page }) => {
  await takeBonds(page);
  await expect(tid(page, "go-sell")).toBeVisible();
  const legend = tid(page, "value-info").getByTestId("growth-legend");
  await expect(page.getByTestId("growth-legend")).toBeHidden();
  await tid(page, "value-info").locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(legend).toBeVisible();
  await expect(legend).toContainText("not guaranteed");
  expect(await fits(page)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("growth-legend")).toBeHidden();
});
