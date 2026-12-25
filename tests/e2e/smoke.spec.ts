import { expect, test } from "@playwright/test";
import { STRIP } from "./mode";

test("How it works shows the mode strip and opens the guided demo with nothing to install", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/how-it-works");
  await expect(page.getByTestId("mode-strip")).toContainText(STRIP);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("$12 million of a tokenized Treasury bond");
  await expect(page.getByTestId("home-step")).toHaveCount(3);
  // It has no day selector: the guided story moves through the days.
  await expect(page.getByTestId("demo-clock")).toHaveCount(0);

  // The first button opens the guided story, the second goes to the attacks.
  await expect(page.getByTestId("home-break-it")).toHaveAttribute("href", "/break-it");
  await page.getByTestId("start-story").click();
  await expect(page).toHaveURL(/\/demo$/);
  await expect(page.getByTestId("story-progress")).toHaveText("Step 1 of 5");
  await expect(page.getByTestId("mode-strip")).toBeVisible();

  expect(errors).toEqual([]);
});
