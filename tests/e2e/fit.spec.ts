/** What the places and their sheets do with more than fits: a long list, a long message, a long amount and a low window. */
import { expect, test, type Page } from "@playwright/test";
import { MockWorld, SCALE } from "../../lib/potosi";
import { LIVE } from "./mode";
import { enterEarn, goOn, goPlace, pressAdjust, tid } from "./nav";

test.skip(LIVE, "says nothing about the network");

const WORLD = "potosi.mock.world";

/** Enters, and lets the test change the account in the simulated world before the page is loaded again. */
async function enterWith(page: Page, change: (world: MockWorld, me: string) => void): Promise<void> {
  await enterEarn(page);
  await tid(page, "get-bonds").click();
  await expect(tid(page, "go-sell")).toBeVisible();
  const saved = await page.evaluate((key) => [sessionStorage.getItem(key)!, sessionStorage.getItem("potosi.mock.account")!], WORLD);
  const world = MockWorld.restore(saved[0])!;
  change(world, saved[1]);
  await page.evaluate(([key, text]) => sessionStorage.setItem(key, text), [WORLD, world.save()]);
  await page.reload();
  await expect(tid(page, "go-sell")).toBeVisible();
}

/** The sheet, its main button and its close button as they are drawn. */
const measure = (page: Page, button: string) =>
  page.evaluate((id) => {
    const seen = (selector: string) => [...document.querySelectorAll<HTMLElement>(`dialog[open] ${selector}`)].find((one) => one.checkVisibility())!.getBoundingClientRect();
    const sheet = document.querySelector<HTMLElement>("dialog.sheet[open]")!.getBoundingClientRect();
    const [main, close] = [seen(`[data-testid="${id}"]`), seen('[data-testid="sheet-close"]')];
    return { top: sheet.top, bottom: sheet.bottom, button: main.top, end: main.bottom, close: close.top, window: innerHeight };
  }, button);

for (const count of [0, 5, 40]) {
  test(`with ${count} movements the places and the whole list can be scrolled to their end`, async ({ page }) => {
    await enterWith(page, (world, me) => {
      for (let i = 0; i < count; i++) world.execute(me, { kind: "deposit", user: me, amount: SCALE });
    });
    for (const place of ["bonds", "loan", "account", "movements"] as const) {
      if (place === "movements") await page.goto("/movements");
      else await goPlace(page, place);
      if (count === 40 && place === "account") {
        await expect(tid(page, "operation")).toHaveCount(20);
        await expect(tid(page, "operations-all")).toHaveAttribute("href", "/movements");
      }
      const main = page.locator("main").filter({ visible: true });
      await expect(main).toBeVisible();
      if (place === "account" || place === "movements") await expect(tid(page, "operation").first()).toBeVisible();
      await page.mouse.move(150, 300);
      await page.mouse.wheel(0, 20_000);
      const left = () => page.evaluate(() => document.documentElement.scrollHeight - innerHeight - scrollY);
      await expect.poll(left, { message: place }).toBeLessThanOrEqual(1);
      if (count === 40 && (place === "account" || place === "movements")) expect(await page.evaluate(() => scrollY), place).toBeGreaterThan(300);
      // The bar of places covers nothing of the last one.
      const last = (await main.boundingBox())!;
      const bar = tid(page, "place-bar");
      if ((await bar.count()) > 0) expect(last.y + last.height, place).toBeLessThanOrEqual((await bar.boundingBox())!.y + 1);
    }
  });
}

test("in every sheet the main button is in view, and nothing moves when a message comes or goes", async ({ page, isMobile }) => {
  test.setTimeout(90_000);
  await enterWith(page, (world, me) => {
    world.usdcFaucet(me, 1_000n * SCALE);
    world.execute(me, { kind: "deposit", user: me, amount: 600n * SCALE });
    world.execute(me, { kind: "mint", user: me, amount: 100n * SCALE });
  });
  /** Each sheet, and what is typed in it: nothing, some, all there is and too much. */
  const sheets = [
    { place: "bonds", open: "buy-bonds", id: "buy" },
    { place: "bonds", open: "go-sell", id: "sell" },
    { place: "loan", open: "go-get", id: "get" },
    { place: "loan", open: "go-give-back", id: "give-back" },
    { place: "loan", open: "go-deposit", id: "deposit" },
    { place: "loan", open: "go-withdraw", id: "withdraw" },
    { place: "account", open: "go-send", id: "send" },
  ] as const;
  for (const height of isMobile ? [700, 844] : [700, 900]) {
    await page.setViewportSize({ width: isMobile ? 390 : 1440, height });
    for (const { place, open, id } of sheets) {
      const where = `${id} at ${height}`;
      if (open === "go-deposit" || open === "go-withdraw") await pressAdjust(page, open);
      else {
        await goPlace(page, place);
        await tid(page, open).click();
      }
      // Whom to send to is a step of its own, before how much.
      if (id === "send") {
        await tid(page, "send-test").click();
        await expect(tid(page, "send-continue"), where).toBeInViewport({ ratio: 1 });
        await goOn(page, id);
      }
      const field = tid(page, `${id}-amount`);
      await expect(field, where).toBeVisible();
      // It comes up first.
      await page.waitForFunction(() => document.getAnimations().every((one) => !(one.effect as KeyframeEffect).target?.matches("dialog")));
      // Neither the title nor the foot covers anything of the form.
      const under = await page.evaluate(() => ["sheet-title", "lines", "sheet-foot"].map((one) => [...document.querySelectorAll(`dialog[open] [data-testid="${one}"]`)].at(-1)!.getBoundingClientRect()).map(({ top, bottom }) => [top, bottom]));
      expect((await field.boundingBox())!.y, where).toBeGreaterThan(under[0][1]);
      expect(under[1][1], where).toBeLessThanOrEqual(under[2][0]);
      const all = [];
      for (const amount of ["", "10", "all", "9999999.9999"]) {
        if (amount === "all") await tid(page, `${id}-amount-max`).click();
        else await field.fill(amount);
        // The longest amount is whole in its field.
        if (amount.length > 9) expect(await field.evaluate((one: HTMLInputElement) => one.scrollWidth - one.clientWidth), where).toBeLessThanOrEqual(0);
        all.push(await measure(page, `${id}-continue`));
        await expect(tid(page, "sheet").getByTestId("lines"), where).toBeInViewport({ ratio: 1 });
      }
      for (const one of all) expect(one, where).toEqual(all[0]);
      // The summary is as tall as what it says, and its button is in view as well, also with the rest unfolded.
      await field.fill("10");
      await goOn(page, id);
      await expect(tid(page, "sheet").getByTestId("lines"), where).toBeInViewport({ ratio: 1 });
      all.push(await measure(page, `${id}-submit`));
      const details = tid(page, "sheet").getByTestId("details-open");
      if ((await details.count()) > 0) {
        await details.click();
        all.push(await measure(page, `${id}-submit`));
      }
      for (const { top, button, end, close, window } of all) {
        expect(top, where).toBeGreaterThanOrEqual(0);
        expect(button, where).toBeGreaterThan(top);
        expect(end, where).toBeLessThanOrEqual(window);
        expect(close, where).toBeGreaterThanOrEqual(top);
      }
      await tid(page, "sheet-close").click();
    }
  }
});
