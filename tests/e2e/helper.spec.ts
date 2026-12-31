/**
 * The helper in the loan's place: off, turned on with the key in the tab, seen
 * acting, and turned off. The simulation has no hosted helper, so that choice
 * is not offered here; the component tests cover it (app/first/helper-sheet.test.tsx).
 */
import { expect, test } from "@playwright/test";
import { LIVE } from "./mode";
import { enterEarn, fits, goPlace, pressConfirm, takeBonds, tid } from "./nav";

test.skip(LIVE, "says nothing about the network");

test("a helper is turned on from the loan, gives dollars back, and is turned off", async ({ page }) => {
  await enterEarn(page);
  await takeBonds(page);
  await expect(tid(page, "go-sell")).toBeVisible();
  await goPlace(page, "loan");
  // Everything there is to borrow, which is above what the helper lets be.
  await tid(page, "go-get").click();
  await tid(page, "get-amount").fill("976.50");
  await pressConfirm(page, "get");
  await tid(page, "back-to-account").click();

  await expect(tid(page, "helper-row-state")).toHaveText("Off");
  await expect(tid(page, "go-helper")).toContainText("Auto-protect");
  await tid(page, "go-helper").click();
  // The simple view says what it does and has the one button. Who runs it and its rule are behind "Advanced".
  await expect(tid(page, "helper-powers")).toBeVisible();
  await expect(tid(page, "helper-only-tab")).toBeHidden();
  await tid(page, "helper-advanced").locator("summary").click();
  await expect(tid(page, "helper-only-tab")).toContainText("A key in this tab");
  await expect(tid(page, "helper-choice")).toHaveCount(0);
  await expect(tid(page, "helper-rule")).toContainText("95%");
  expect(await fits(page)).toBe(true);
  await tid(page, "helper-on").click();
  await expect(tid(page, "helper-status")).toBeVisible();
  // What it did, and the button that makes the key in the tab act, are behind "Advanced" too.
  await tid(page, "helper-advanced").locator("summary").click();
  await expect(tid(page, "helper-done-none")).toBeVisible();

  await tid(page, "helper-check").click();
  await expect(tid(page, "helper-result")).toHaveText("It paid back $100.00");
  await expect(tid(page, "helper-deed")).toHaveCount(1);
  expect(await fits(page)).toBe(true);

  await tid(page, "helper-off").click();
  await expect(tid(page, "helper-turned-off")).toHaveText("Auto-protect is off.");
  await tid(page, "sheet-close").click();
  await expect(tid(page, "helper-row-state")).toHaveText("Off");
});
