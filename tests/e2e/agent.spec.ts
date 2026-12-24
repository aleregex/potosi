import { expect, test, type Page } from "@playwright/test";
import {
  MockClient,
  MockWorld,
  SCALE,
  TARGET_BPS,
  allowanceFor,
  decide,
  formatAmount,
  keeperInput,
  type Decision,
} from "../../lib/potosi";
import { LIVE, sourceOf, succeededOnTestnet } from "./mode";

/** Screens already visited stay mounted but hidden: only the visible test id counts. */
function tid(page: Page, id: string) {
  return page.getByTestId(id).filter({ visible: true });
}

async function goTo(page: Page, name: string) {
  const nav = page.getByRole("navigation", { name: "Screens" });
  const link = nav.getByRole("link", { name, exact: true });
  // On a phone most screens sit under "More".
  if (!(await link.isVisible())) await nav.getByRole("button", { name: "More" }).click();
  await link.click();
}

async function act(page: Page, id: string, amount: string | "max") {
  if (amount === "max") await tid(page, `${id}-max`).click();
  else await tid(page, `${id}-amount`).fill(amount);
  await tid(page, `${id}-review`).click();
  await tid(page, `${id}-confirm`).click();
  await expect(tid(page, `${id}-result`)).toContainText("sim-");
}

async function turnOn(page: Page, perAction: bigint, perDay: bigint) {
  await tid(page, "helper-per-action").fill(String(perAction / SCALE));
  await tid(page, "helper-per-day").fill(String(perDay / SCALE));
  await tid(page, "helper-on").click();
  await expect(tid(page, "helper-status")).toBeVisible();
}

const noOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

/**
 * The same operations on a second simulated world, so that every expected
 * number comes out of the library and none is typed in here.
 */
async function shadow() {
  const world = new MockWorld();
  world.faucet("user");
  const user = new MockClient(world, "user");

  const check = async (): Promise<Decision> => {
    const [status, position, balances, price, health] = await Promise.all([
      user.agentOf("user"),
      user.position("user"),
      user.balances("user"),
      user.price(),
      user.health(),
    ]);
    const decision = decide(keeperInput({ status: status!, position, balances, price, health }));
    if (decision.action !== null) {
      const { kind, amount } = decision.action;
      const helper = user.as("helper");
      if (kind === "topup") await helper.agentTopup("helper", "user", amount);
      else await helper.agentRepay("helper", "user", amount);
    }
    return decision;
  };
  const on = async (maxPerOp: bigint, maxPerDay: bigint) => {
    const expiresAt = world.now() + 7 * 86_400;
    await user.setAgent("user", "helper", { maxPerOp, maxPerDay, expiresAt });
    await user.approveTopups("user", allowanceFor({ maxPerDay, expiresAt }, world.now()), expiresAt);
  };
  const getMost = async () => user.mint("user", (await user.limit("user")).available);
  return { world, user, check, on, getMost };
}

test("the helper protects a position after the limit falls, within its limits", async ({ page }) => {
  test.skip(LIVE, "on testnet the helper is a separate program and the clock cannot be moved");
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  const twin = await shadow();
  const generous = 500n * SCALE;
  const tiny = 1n * SCALE;

  await page.goto("/vault");
  await tid(page, "enter-demo").click();
  await act(page, "deposit", "1000");
  await twin.user.deposit("user", 1_000n * SCALE);
  await tid(page, "tab-mint").click();
  await act(page, "mint", "max");
  await twin.getMost();
  await tid(page, "clock-sunday").click();
  twin.world.advanceToWeekday(0);

  // Above Sunday's limit, under the close line: an old price closes nothing.
  await expect(tid(page, "above-limit-text")).toContainText("that alone never closes an account");
  await expect(tid(page, "over-close-line-text")).toHaveCount(0);
  expect(await noOverflow(page)).toBe(true);

  // On Sunday the same debt is too close to the lower limit.
  await goTo(page, "Helper");
  await expect(tid(page, "helper-powers")).toBeVisible();
  expect(await noOverflow(page)).toBe(true);
  await twin.on(generous, generous);
  await turnOn(page, generous, generous);

  const first = await twin.check();
  expect(first.action?.kind).toBe("topup");
  await tid(page, "helper-check").click();
  await expect(tid(page, "helper-reason")).toHaveText(first.reason);
  await expect(tid(page, "helper-result")).toContainText("sim-");
  const after = await twin.user.position("user");
  const { maxDebt } = await twin.user.limit("user");
  expect(after.debt * 10_000n <= maxDebt * TARGET_BPS).toBe(true);
  await expect(tid(page, "stat-collateral")).toHaveText(formatAmount(after.collateral));
  await expect(tid(page, "stat-debt")).toHaveText(formatAmount(after.debt));
  await expect(tid(page, "stat-limit")).toHaveText(formatAmount(maxDebt));

  // Nothing more to do, and it says why.
  const second = await twin.check();
  expect(second.action).toBeNull();
  await tid(page, "helper-check").click();
  await expect(tid(page, "helper-reason")).toHaveText(second.reason);
  await expect(tid(page, "helper-result")).toHaveText("Nothing sent");
  expect(await noOverflow(page)).toBe(true);

  // Close to the limit again, with a helper that may only move very little.
  await tid(page, "helper-off").click();
  await expect(tid(page, "helper-on")).toBeVisible();
  await twin.user.revokeAgent("user");
  await goTo(page, "Overview");
  await tid(page, "tab-mint").click();
  // The panel may still show the result of the first time.
  if (await tid(page, "mint-again").isVisible()) await tid(page, "mint-again").click();
  await act(page, "mint", "max");
  await twin.getMost();
  await goTo(page, "Helper");
  await twin.on(tiny, generous);
  await turnOn(page, tiny, generous);

  const capped = await twin.check();
  expect(capped.action).toEqual({ kind: "topup", amount: tiny });
  await tid(page, "helper-check").click();
  await expect(tid(page, "helper-reason")).toHaveText(capped.reason);
  await expect(tid(page, "helper-reason")).toContainText("the most per action");
  await expect(tid(page, "stat-collateral")).toHaveText(formatAmount((await twin.user.position("user")).collateral));

  await tid(page, "helper-off").click();
  await expect(tid(page, "helper-on")).toBeVisible();
  await expect(tid(page, "helper-check")).toHaveCount(0);

  expect(errors).toEqual([]);
});

test("on testnet the tab's helper is granted, acts with its own key and is removed", async ({ page }) => {
  test.skip(!LIVE, "needs testnet");
  const done = async (id: string) => {
    await tid(page, `${id}-review`).click();
    await tid(page, `${id}-confirm`).click();
    await expect(tid(page, `${id}-result`)).toContainText(/[0-9a-f]{64}/);
  };
  await page.goto("/vault");
  await tid(page, "enter-demo").click();
  await tid(page, "deposit-amount").fill("100");
  await done("deposit");
  // All the dollars there are to get, which is above what the rule lets be.
  await tid(page, "tab-mint").click();
  await tid(page, "mint-max").click();
  await done("mint");

  await goTo(page, "Helper");
  await tid(page, "helper-on").click();
  await expect(tid(page, "helper-status")).toBeVisible();
  // The allowance is the second transaction.
  await expect(tid(page, "helper-no-allowance")).toHaveCount(0);
  await expect(tid(page, "helper-limit-action")).toHaveText("100.00");
  await expect(tid(page, "helper-limit-day")).toHaveText("300.00");
  const helper = (await tid(page, "helper-address").getAttribute("title"))!;
  expect(await noOverflow(page)).toBe(true);

  await tid(page, "helper-check").click();
  await expect(tid(page, "helper-result")).toContainText(/Done, [0-9a-f]{64}/);
  const hash = (await tid(page, "helper-result").textContent())!.match(/[0-9a-f]{64}/)![0];
  await expect(tid(page, "helper-log-row")).toContainText("to the locked bonds");
  await expect(tid(page, "helper-log-link")).toHaveAttribute("href", `https://stellar.expert/explorer/testnet/tx/${hash}`);
  expect(await succeededOnTestnet(hash)).toBe(true);
  // Sent and paid for by the helper's own key, not by the visitor's account.
  expect(await sourceOf(hash)).toBe(helper);
  expect(await noOverflow(page)).toBe(true);

  await tid(page, "helper-off").click();
  await expect(tid(page, "helper-on")).toBeVisible();
  await expect(tid(page, "helper-check")).toHaveCount(0);
});
