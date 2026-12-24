import { expect, test } from "@playwright/test";

test("home shows the mode strip and enters the demo with nothing to install", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/");
  await expect(page.getByTestId("mode-strip")).toContainText("simulated");
  await expect(page.getByTestId("figure-on-stellar")).toHaveText("$11M");
  await expect(page.getByTestId("figure-in-defi")).toHaveText("$0");

  await page.getByTestId("enter-demo").click();
  await expect(page).toHaveURL(/\/vault$/);
  await expect(page.getByTestId("stat-bond-balance")).toHaveText("10,000.00");
  await expect(page.getByTestId("mode-strip")).toBeVisible();

  await page.getByTestId("deposit-amount").fill("1000");
  await page.getByTestId("deposit-review").click();
  await page.getByTestId("deposit-confirm").click();
  await expect(page.getByTestId("deposit-result")).toContainText("sim-");
  await expect(page.getByTestId("stat-collateral")).toHaveText("1,000.00");

  expect(errors).toEqual([]);
});
