import { expect, test, type Page } from "@playwright/test";
import { SCALE, formatAge, formatAmount, formatBps, minCollateral, storyStep, weekdayName } from "../../lib/potosi";
import { LIVE, STRIP, chainTerms, type Terms } from "./mode";

/** Next.js keeps visited screens mounted but hidden; only the visible one counts. */
function tid(page: Page, id: string) {
  return page.getByTestId(id).filter({ visible: true });
}

interface Step {
  sentence: string;
  button: string;
  changes: string[];
}

const STEPS: Step[] = [
  {
    sentence: "You hold 1,000 in Treasury bonds. They earn yield, but you cannot spend them.",
    button: "Lock them as collateral",
    changes: ["Locked as collateral: 0.00 → 1,000.00"],
  },
  {
    sentence: "Get dollars without selling your bonds.",
    button: "Get 500 PTSI",
    changes: ["Dollars you owe: 0.00 → 500.00"],
  },
  {
    sentence: "It is Sunday. The bond issuer is closed.",
    button: "Jump to Sunday",
    changes: ["Day: Friday → Sunday", "Borrowing limit: 90% → 85%, because the official price is 42 hours old"],
  },
  {
    sentence: "Pay an invoice anyway.",
    button: "Pay 100 PTSI",
    changes: ["Dollars you owe: 500.00 → 600.00"],
  },
  {
    sentence: "Give the dollars back and get your bonds back.",
    button: "Repay and withdraw",
    changes: [
      "Dollars you owe: 600.00 → 100.00",
      "Locked as collateral: 1,000.00 → 108.43, because the 100.00 PTSI you paid out is still owed",
    ],
  },
];

if (LIVE) {
  // Step 3 cannot jump to Sunday on a real network. Its text is the app's own.
  const { sentence, button } = storyStep(2, true);
  STEPS[2] = { sentence, button, changes: [] };
}

/**
 * What a step must show. Steps 3 and 5 depend on the price and its age, so on
 * testnet every value the chain allowed while the step ran is accepted.
 */
function expectedChanges(index: number, before: Terms, after: Terms): string[][] {
  if (index === 2) {
    const ages = [before.stalenessSecs - 60, before.stalenessSecs, after.stalenessSecs, after.stalenessSecs + 60];
    return [before, after].flatMap(({ maxLtvBps }) =>
      ages.filter((age) => age >= 0).map((age) => [
        `Today: ${weekdayName(Date.now() / 1000)}`,
        `Borrowing limit: ${formatBps(maxLtvBps)}, because the official price is ${formatAge(age)} old`,
      ]),
    );
  }
  return [before, after].map((terms) => [
    "Dollars you owe: 600.00 → 100.00",
    `Locked as collateral: 1,000.00 → ${formatAmount(lockedFor(terms))}, because the 100.00 PTSI you paid out is still owed`,
  ]);
}

/** Bonds that stay locked for the 100 PTSI paid out: the story leaves 0.01% of room on a real network. */
const lockedFor = ({ mintPrice, maxLtvBps }: Terms) => minCollateral(100n * SCALE, mintPrice, maxLtvBps - 1);

/**
 * What the money picture reads after a step. Step 3 moves nothing, and what
 * stays locked at the end depends on the price, so it is stated in mock mode only.
 */
const PICTURE: Record<number, Record<string, string>> = {
  0: { "money-locked": "1,000.00", "money-bonds": "0.00" },
  1: { "money-dollars": "500.00", "money-owed": "500.00" },
  3: { "money-dollars": "500.00", "money-owed": "600.00", "money-paid": "100.00" },
  4: {
    "money-owed": "100.00",
    "money-dollars": "0.00",
    "money-paid": "100.00",
    ...(LIVE ? {} : { "money-locked": "108.43", "money-bonds": "891.56" }),
  },
};

async function expectPicture(page: Page, index: number) {
  for (const [id, value] of Object.entries(PICTURE[index] ?? {})) await expect(tid(page, id)).toHaveText(value);
}

/** Nothing is wider than the screen, which matters on the phone project. */
async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

/** On a step that is not done yet: one sentence, one button, a Back link and nothing else to click. */
async function expectStep(page: Page, index: number) {
  await expect(tid(page, "story-progress")).toHaveText(`Step ${index + 1} of 5`);
  await expect(tid(page, "story-sentence")).toHaveText(STEPS[index].sentence);
  await expect(tid(page, "story-action")).toHaveText(STEPS[index].button);
  await expect(tid(page, "story-change")).toHaveCount(0);
  await expect(page.locator("main").locator("a, button").filter({ visible: true })).toHaveCount(2);
  // The page's frame has links of its own; the story itself has none, and no day selector.
  await expect(page.locator("main").getByRole("navigation")).toHaveCount(0);
  await expect(tid(page, "demo-clock")).toHaveCount(0);
  await expect(tid(page, "mode-strip")).toContainText(STRIP);
  await expect(tid(page, "money-picture")).toBeVisible();
  await expectNoOverflow(page);
}

async function runStep(page: Page, index: number) {
  await expectStep(page, index);
  const live = LIVE && (index === 2 || index === 4);
  const before = live ? await chainTerms() : null;
  await tid(page, "story-action").click();
  if (before !== null) {
    await expect(tid(page, "story-change")).toHaveCount(2);
    const shown = await tid(page, "story-change").allTextContents();
    expect(expectedChanges(index, before, await chainTerms())).toContainEqual(shown);
    // Kept for the tests that come back to this step later.
    STEPS[index] = { ...STEPS[index], changes: shown };
  }
  await expect(tid(page, "story-change")).toHaveText(STEPS[index].changes);
  await expect(tid(page, "story-progress")).toHaveText(`Step ${index + 1} of 5`);
  await expectPicture(page, index);
  await expectNoOverflow(page);
}

test("the guided demo: five steps, each with its before and after", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/how-it-works");
  await tid(page, "start-story").click();
  await expect(page).toHaveURL(/\/demo$/);

  for (let index = 0; index < STEPS.length; index += 1) {
    await runStep(page, index);
    await tid(page, "story-next").click();
  }

  await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText("That is Potosí. Now try to break it.");
  await expect(tid(page, "story-break-it")).toHaveText("Try to break it");
  await expect(tid(page, "story-dashboard")).toHaveText("Open the full dashboard");

  await expect(tid(page, "story-recap").getByRole("listitem")).toHaveCount(3);
  await expectPicture(page, 4);
  await expectNoOverflow(page);

  // The dashboard shows the same account, with the plain labels and 2 decimals.
  await tid(page, "story-dashboard").click();
  await expect(page).toHaveURL(/\/vault$/);
  if (LIVE) {
    // The same amount the story said stays locked, and the rest of the 1,000 back in the wallet.
    const locked = STEPS[4].changes[1].match(/→ ([\d.,]+), because/)![1];
    await expect(tid(page, "stat-collateral")).toHaveText(locked);
    const free = 1_000 - Number(locked);
    // Both are cut to 2 decimals, so together they can miss one hundredth.
    const wallet = Number(await tid(page, "stat-bond-balance").textContent());
    expect([free.toFixed(2), (free - 0.01).toFixed(2)]).toContain(wallet.toFixed(2));
  } else {
    await expect(tid(page, "stat-bond-balance")).toHaveText("891.56");
    await expect(tid(page, "stat-collateral")).toHaveText("108.43");
  }
  await expect(tid(page, "stat-debt")).toHaveText("100.00");
  await expect(tid(page, "stat-ptsi-balance")).toHaveText("0.00");
  for (const label of ["Your bonds", "Locked as collateral", "Dollars you owe", "Dollars you have"]) {
    await expect(page.getByText(label, { exact: true }).filter({ visible: true }).first()).toBeVisible();
  }

  expect(errors).toEqual([]);
});

test("Back shows the earlier step's result and repeats nothing", async ({ page }) => {
  await page.goto("/demo");
  await runStep(page, 0);
  await tid(page, "story-next").click();
  await runStep(page, 1);
  await tid(page, "story-next").click();
  await expectStep(page, 2);

  await tid(page, "story-back").click();
  await expect(tid(page, "story-progress")).toHaveText("Step 2 of 5");
  await expect(tid(page, "story-change")).toHaveText(STEPS[1].changes);
  await expect(tid(page, "story-action")).toHaveCount(0);
  await tid(page, "story-back").click();
  await expect(tid(page, "story-change")).toHaveText(STEPS[0].changes);

  // Forward again lands on the pending step, and the debt was minted only once.
  await tid(page, "story-next").click();
  await tid(page, "story-next").click();
  await runStep(page, 2);
  await tid(page, "story-next").click();
  await runStep(page, 3);
});

test("reloading mid-story stays on the same step with the same numbers", async ({ page }) => {
  await page.goto("/demo");
  for (const index of [0, 1, 2]) {
    await runStep(page, index);
    if (index < 2) await tid(page, "story-next").click();
  }

  await page.reload();
  await expect(tid(page, "story-progress")).toHaveText("Step 3 of 5");
  await expect(tid(page, "story-change")).toHaveText(STEPS[2].changes);
  // The picture is back too: replayed in the simulation, read from the chain on testnet.
  await expect(tid(page, "money-owed")).toHaveText("500.00");
  await expect(tid(page, "money-locked")).toHaveText("1,000.00");

  await tid(page, "story-next").click();
  await runStep(page, 3);
  await tid(page, "story-next").click();
  await runStep(page, 4);

  // Back on step 1 leaves the story for the home page.
  for (let count = 0; count < 4; count += 1) await tid(page, "story-back").click();
  await expect(tid(page, "story-progress")).toHaveText("Step 1 of 5");
  await tid(page, "story-back").click();
  await expect(page).toHaveURL(/\/$/);
});
