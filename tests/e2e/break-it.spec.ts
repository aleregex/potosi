import { expect, test, type Page } from "@playwright/test";
import { LIVE } from "./mode";

const CODES = {
  "over-mint": "AboveLimit (4)",
  "lying-oracle": "AboveLimit (4)",
  "frozen-collateral": "PositionFrozen (8)",
  "thieving-agent": "NotAuthorized (1)",
  weekend: "StalePrice (5)",
} as const;

type AttackId = keyof typeof CODES;

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

async function attack(page: Page, id: AttackId) {
  await page.getByTestId(`attack-${id}`).click();
  await expect(page.getByTestId(`attack-${id}-code`)).toHaveText(CODES[id]);
}

async function expectCounters(page: Page, tried: number) {
  await expect(page.getByTestId("attacks-tried")).toHaveText(String(tried));
  await expect(page.getByTestId("attacks-through")).toHaveText("0");
}

test("all five attacks are rejected, in any order and repeated", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/break-it");
  // The attacks are simulated in both modes; on testnet the page has to say so.
  await expect(page.getByTestId("break-it-simulated")).toHaveCount(LIVE ? 1 : 0);

  const order: AttackId[] = ["weekend", "over-mint", "thieving-agent", "lying-oracle", "frozen-collateral"];
  for (const id of order) await attack(page, id);
  await expectCounters(page, 5);

  // The lying oracle shows what each source said, the liar dropped and the price unchanged.
  const visible = (id: string) => page.getByTestId(id).filter({ visible: true });
  await expect(visible("attack-lying-oracle-verdict")).toHaveText("The lying source was dropped. The price did not move.");
  const rows = visible("attack-lying-oracle-oracle");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("Reflector");
  await expect(rows.nth(0)).toContainText("$2.1700000");
  await expect(rows.nth(0)).toContainText("Dropped");
  await expect(rows.nth(1)).toContainText("Counted");
  await expect(rows.nth(2)).toContainText("Counted");
  await expect(visible("attack-lying-oracle-price")).toHaveText(
    "Price used for getting dollars: $1.0850000 before, $1.0850000 after (unchanged).",
  );

  await attack(page, "over-mint");
  await attack(page, "weekend");
  await expectCounters(page, 7);

  await page.goto("/evidence");
  await expect(page.getByText(LIVE ? "testnet data" : "simulated data", { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test("two visitors at once do not affect each other", async ({ browser }) => {
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  const [first, second] = await Promise.all(contexts.map((context) => context.newPage()));
  const errors = [collectErrors(first), collectErrors(second)];
  await Promise.all([first.goto("/break-it"), second.goto("/break-it")]);

  await Promise.all([attack(first, "over-mint"), attack(second, "frozen-collateral")]);
  await attack(first, "lying-oracle");
  await attack(first, "weekend");
  await attack(second, "thieving-agent");

  await expectCounters(first, 3);
  await expectCounters(second, 2);
  expect(errors.flat()).toEqual([]);
  await Promise.all(contexts.map((context) => context.close()));
});
