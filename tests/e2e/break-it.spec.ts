import { expect, test, type Page } from "@playwright/test";
import deployment from "../../deployments/testnet.json";
import { ATTACK_IDS } from "../../lib/potosi/break-it-record";
import { LIVE, failedOnTestnet, sourceOf, succeededOnTestnet } from "./mode";
import { fits } from "./nav";

const CODES = {
  "over-mint": "AboveLimit (4)",
  "lying-oracle": "AboveLimit (4)",
  "frozen-collateral": "PositionFrozen (8)",
  "thieving-agent": "NotAuthorized (1)",
  weekend: "StalePrice (5)",
  february: "NotEnoughOracles (7)",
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

/**
 * Opens the page where the simulated attacks are. In mock mode that is the
 * page itself. On testnet they are only the way out when the live setup fails,
 * so the network is cut while it starts and given back afterwards.
 */
async function openSimulation(page: Page): Promise<string[]> {
  if (!LIVE) {
    const errors = collectErrors(page);
    await page.goto("/break-it");
    return errors;
  }
  const outside = /friendbot|horizon-testnet|soroban-testnet/;
  await page.goto("/break-it");
  await expect(page.getByTestId("scenario-setup")).toBeEnabled();
  await page.route(outside, (route) => route.abort());
  await page.getByTestId("scenario-setup").click();
  await expect(page.getByTestId("scenario-problem")).toBeVisible();
  await page.unroute(outside);
  // Requests that were cut may still be reported: errors count from here on.
  await page.waitForLoadState("networkidle").catch(() => {});
  return collectErrors(page);
}

async function attack(page: Page, id: AttackId) {
  await page.getByTestId(`attack-${id}`).click();
  await expect(page.getByTestId(`attack-${id}-code`)).toHaveText(CODES[id]);
}

async function expectCounters(page: Page, tried: number) {
  await expect(page.getByTestId("attacks-tried")).toHaveText(String(tried));
  await expect(page.getByTestId("attacks-through")).toHaveText("0");
}

test("all six attacks are rejected, in any order and repeated", async ({ page }) => {
  const errors = await openSimulation(page);
  // On testnet the page has to say that these are not real.
  await expect(page.getByTestId("break-it-simulated")).toHaveCount(LIVE ? 1 : 0);

  const order: AttackId[] = ["weekend", "over-mint", "thieving-agent", "february", "lying-oracle", "frozen-collateral"];
  for (const id of order) await attack(page, id);
  await expectCounters(page, 6);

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
  await expectCounters(page, 8);

  await page.goto("/evidence");
  await expect(page.getByText(LIVE ? "testnet data" : "simulated data", { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

for (const [locale, lent, nothing, refused, notThePool] of [
  ["es", "$10.871.337,05", "$0,00", "Rechazado", "No es el fondo donde ocurrió."],
  ["en", "$10,871,337.05", "$0.00", "Refused", "It is not the pool where it happened."],
]) {
  test(`the February attack shows both outcomes side by side in ${locale}`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: "potosi.lang", value: locale, url: baseURL! }]);
    const errors = await openSimulation(page);
    await attack(page, "february");
    await expect(page.getByTestId("february")).toHaveAttribute("lang", locale);
    await expect(page.getByTestId("february-naive")).toHaveText(lent);
    await expect(page.getByTestId("february-potosi")).toHaveText(nothing);
    await expect(page.getByTestId("february-loan").filter({ hasText: refused })).toHaveCount(3);
    await expect(page.getByTestId("february-reason")).toContainText("NotEnoughOracles (7)");
    await expect(page.getByTestId("february-replay")).toContainText(notThePool);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await page.getByTestId("february").screenshot({ path: test.info().outputPath("february.png") });
    expect(errors).toEqual([]);
  });
}

test("two visitors at once do not affect each other", async ({ browser }) => {
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  const [first, second] = await Promise.all(contexts.map((context) => context.newPage()));
  const errors = await Promise.all([openSimulation(first), openSimulation(second)]);

  await Promise.all([attack(first, "over-mint"), attack(second, "frozen-collateral")]);
  await attack(first, "lying-oracle");
  await attack(first, "weekend");
  await attack(second, "thieving-agent");

  await expectCounters(first, 3);
  await expectCounters(second, 2);
  expect(errors.flat()).toEqual([]);
  await Promise.all(contexts.map((context) => context.close()));
});

test("on testnet the recorded run is shown when the setup fails, with a link to every transaction", async ({ page }) => {
  test.skip(!LIVE, "the record is shown in testnet mode alone");
  const errors = await openSimulation(page);

  const shown = page.getByTestId("recorded-run").filter({ visible: true });
  await expect(shown.getByRole("heading", { level: 2 })).toHaveText(/^Recorded run from \d{4}-\d{2}-\d{2}, not live$/);
  await expect(shown).toContainText("These are transactions from a recorded run of pnpm break-it on Stellar testnet.");
  for (const id of ATTACK_IDS) {
    const card = shown.getByTestId(`recorded-${id}`);
    await expect(card.getByTestId(`recorded-${id}-verdict`)).toHaveText("Rejected as expected");
    const links = card.locator('a[href^="https://stellar.expert/explorer/testnet/tx/"]');
    await expect(links.first()).toBeVisible();
    for (const href of await links.evaluateAll((all) => all.map((link) => link.getAttribute("href")))) {
      expect(href).toMatch(/\/tx\/[0-9a-f]{64}$/);
    }
  }

  await expect(shown.getByTestId("recorded-oracle-row").filter({ hasText: "Dropped" })).toHaveCount(1);
  // The release refuses a price while one source lies, so the record has a price before and none during.
  await expect(shown.getByTestId("recorded-price")).toHaveText(
    /^Price used for getting dollars: \$\d+\.\d{7} before\. During the lie the contract gave no price, so nobody could get dollars\.$/,
  );
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

/** The rejections each live attack has to show, in order, and how many allowed calls must work. */
const LIVE_REJECTIONS: Record<AttackId, string[]> = {
  "over-mint": ["AboveLimit (4)"],
  "lying-oracle": ["PriceDeviation (6)"],
  "frozen-collateral": ["PositionFrozen (8)", "PositionFrozen (8)"],
  "thieving-agent": [...Array<string>(3).fill("Error(Auth, InvalidAction)"), "AgentLimitExceeded (15)", "NotAuthorized (1)"],
  weekend: ["AboveLimit (4)"],
  february: Array<string>(3).fill("NotEnoughOracles (7)"),
};
const CONTRACTS = ["vault", "ptsi", "bond", "price", "reflector", "redstone", "chainlink"];

const addressOf = (page: Page, id: string) => page.getByTestId(`scenario-${id}`).getAttribute("title");

/** Creates the visitor's contracts from the page and returns every address of the scenario. */
async function setUpScenario(page: Page): Promise<string[]> {
  await page.goto("/break-it");
  await expect(page.getByTestId("attack-over-mint")).toBeDisabled();
  await page.getByTestId("scenario-setup").click();
  await expect(page.getByTestId("scenario-progress")).toContainText(/Step \d+ of 14/);
  await expect(page.getByTestId("scenario-ready")).toBeVisible({ timeout: 240_000 });
  const addresses = await Promise.all(["owner", "attacker", ...CONTRACTS].map((id) => addressOf(page, id)));
  for (const address of addresses) expect(address).toMatch(/^[GC][A-Z2-7]{55}$/);
  expect(new Set(addresses).size).toBe(addresses.length);
  return addresses as string[];
}

const hashesIn = (page: Page, testId: string) =>
  page
    .getByTestId(testId)
    .locator('a[href^="https://stellar.expert/explorer/testnet/tx/"]')
    .evaluateAll((links) => links.map((link) => link.getAttribute("title") ?? ""));

/** Runs one attack and checks each rejection, what must still work, and both against Horizon. */
async function liveAttack(page: Page, id: AttackId) {
  await page.getByTestId(`attack-${id}`).click();
  await expect(page.getByTestId(`attack-${id}-verdict`)).toHaveText("Rejected as expected", { timeout: 180_000 });
  await expect(page.getByTestId(`attack-${id}-code`)).toHaveText(LIVE_REJECTIONS[id].at(-1)!);
  const attempts = page.getByTestId(`attack-${id}-attack`);
  await expect(attempts.getByTestId(`attack-${id}-error`)).toHaveText(LIVE_REJECTIONS[id]);
  await expect(attempts.getByTestId(`attack-${id}-expected`)).toHaveText(LIVE_REJECTIONS[id].map((text) => `Expected: ${text}`));

  const worked = await hashesIn(page, `attack-${id}-control`);
  expect(worked).toHaveLength(1);
  expect(await succeededOnTestnet(worked[0])).toBe(true);
  // Only the calls without a signature are sent, and the network recorded them as failed.
  const failed = await hashesIn(page, `attack-${id}-attack`);
  expect(failed).toHaveLength(id === "thieving-agent" ? 3 : 0);
  for (const hash of failed) expect(await failedOnTestnet(hash)).toBe(true);
}

async function allLiveAttacks(page: Page) {
  for (const id of Object.keys(LIVE_REJECTIONS) as AttackId[]) await liveAttack(page, id);
  await expectCounters(page, 6);
  await expect(page.getByTestId("february-naive")).toHaveText("$10,871,337.05");
  await expect(page.getByTestId("february-potosi")).toHaveText("$0.00");

  // Three sources before the lie and three during it: only the liar is dropped, and the contract gives no price meanwhile.
  const rows = page.getByTestId("attack-lying-oracle-oracle");
  await expect(rows).toHaveCount(6);
  await expect(rows.filter({ hasText: "Dropped" })).toHaveCount(1);
  await expect(rows.nth(3)).toContainText(/Reflector.*Dropped/);
  await expect(page.getByTestId("attack-lying-oracle-price")).toHaveText(
    /^Price used for getting dollars: \$\d+\.\d{7} before\. During the lie the contract gave no price, so nobody could get dollars\.$/,
  );
  await expect(page.getByTestId("attack-weekend-notes")).toContainText("Not live: the 42-hour weekend itself");
}

test("on testnet a visitor creates the contracts and all six attacks run on them", async ({ page }) => {
  test.skip(!LIVE, "real transactions need testnet");
  test.setTimeout(900_000);
  const errors = collectErrors(page);
  const [owner, , vault] = await setUpScenario(page);
  expect(await sourceOf((await hashesIn(page, "scenario-step-deploy-vault"))[0])).toBe(owner);
  expect(vault).not.toBe(deployment.vault.contractId);
  await allLiveAttacks(page);
  // Nothing of the record or of the simulation is on a page that runs for real.
  await expect(page.getByTestId("recorded-run")).toHaveCount(0);
  await expect(page.getByTestId("break-it-simulated")).toHaveCount(0);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  await page.screenshot({ path: test.info().outputPath("break-it-live.png"), fullPage: true });

  // The scenario and its results survive a reload.
  await page.reload();
  await expect(page.getByTestId("scenario-vault")).toHaveAttribute("title", vault);
  await expect(page.getByTestId("attack-weekend-verdict")).toHaveText("Rejected as expected");
  await page.getByTestId("scenario-reset").click();
  await expect(page.getByTestId("scenario-setup")).toHaveText("Set up my contracts");
  expect(errors).toEqual([]);
});

test("on testnet two visitors at once have separate contracts", async ({ browser }) => {
  test.skip(!LIVE, "real transactions need testnet");
  test.setTimeout(900_000);
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  const pages = await Promise.all(contexts.map((context) => context.newPage()));
  const [first, second] = await Promise.all(pages.map(setUpScenario));
  expect(first.filter((address) => second.includes(address))).toEqual([]);
  // One visitor's source lies and one's account is frozen while the other goes on.
  await Promise.all(pages.map(allLiveAttacks));
  await Promise.all(contexts.map((context) => context.close()));
});

test("a loan over the line is closed, and the page says who paid and who got the bonds", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/break-it");
  await expect(page.getByTestId("closing-live")).toHaveCount(LIVE ? 1 : 0);
  await page.getByTestId("closing-run").click();
  await expect(page.getByTestId("closing-reported")).toContainText("NotClosable (306)");
  // The largest loan on 1,000 bonds at 1.0850000, paid by somebody else.
  await expect(page.getByTestId("closing-closer")).toContainText("$976.50");
  await expect(page.getByTestId("closing-borrower")).toContainText("$976.50");
  await expect(page.getByTestId("closing-kept")).toBeVisible();
  expect(await fits(page)).toBe(true);
  expect(errors).toEqual([]);
});
