import { expect, type Page } from "@playwright/test";
import { MockWorld } from "../../lib/potosi";

/**
 * Next.js keeps visited screens mounted but hidden, so only the visible one counts.
 * Nor does what a sheet that has closed still draws on its way out, for an instant.
 */
export const tid = (page: Page, id: string) => page.locator(`[data-testid="${id}"]:not(dialog:not([open])):not(dialog:not([open]) *)`).filter({ visible: true });

/** From the landing's one button to the page with the ways in. */
export async function openLogin(page: Page): Promise<void> {
  await page.goto("/");
  await tid(page, "enter-start").click();
  await expect(page).toHaveURL(/\/login$/);
}

/** Enters as a visitor with nothing does: the landing's button, and the test account. */
export async function enterTest(page: Page): Promise<void> {
  await openLogin(page);
  await tid(page, "enter-test").click();
}

/** The same, and on to Earn, where the bonds are. */
export async function enterEarn(page: Page): Promise<void> {
  await enterTest(page);
  await goPlace(page, "bonds");
}

const WORLD = "potosi.mock.world";
const ACCOUNT = "potosi.mock.account";

/**
 * Lets a test change the account in the simulated world, and loads the page
 * again with it. For a test that is about what comes after: no screen gives
 * that state in one press. Simulated only.
 */
export async function changeWorld(page: Page, change: (world: MockWorld, me: string) => void): Promise<void> {
  // The world is saved with the account's first change, and the account when it enters.
  await expect.poll(() => page.evaluate((key) => sessionStorage.getItem(key), ACCOUNT)).not.toBeNull();
  const [saved, me] = await page.evaluate(([world, account]) => [sessionStorage.getItem(world), sessionStorage.getItem(account)!], [WORLD, ACCOUNT]);
  const world = (saved === null ? null : MockWorld.restore(saved)) ?? new MockWorld();
  change(world, me);
  await page.evaluate(([key, text]) => sessionStorage.setItem(key, text), [WORLD, world.save()]);
  await page.reload();
}

/**
 * A thousand free test bonds in the wallet, not locked, for a test that is
 * about what comes after the first steps. The three places give test USDC and
 * sell bonds for it, which locks them (`buyBonds`); the free ones are only in
 * the first of the three steps, at its own address. From one of the three
 * places, and back to it. In both modes.
 */
export async function takeBonds(page: Page, options?: { timeout?: number }): Promise<void> {
  const place = /\/(bonds|loan|account)$/.exec(new URL(page.url()).pathname)?.[1] as "bonds" | "loan" | "account" | undefined;
  await page.goto("/start");
  await tid(page, "get-bonds").click(options);
  // The second step is there once the bonds are.
  await expect(tid(page, "deposit-submit")).toBeVisible(options);
  await tid(page, "start-skip").click();
  await expect(page).toHaveURL(/\/bonds$/);
  if (place !== undefined && place !== "bonds") await goPlace(page, place);
}

/**
 * The first steps as the screens offer them, from Home: a thousand test USDC,
 * and then all of it for bonds, which the same press locks. Ends on Earn with
 * the receipt of the purchase closed. In both modes.
 */
export async function buyBonds(page: Page, options?: { timeout?: number }): Promise<void> {
  await goPlace(page, "account");
  await tid(page, "get-usdc").click(options);
  // The card of Earn is then the next thing to do: it leads there and opens the purchase.
  await expect(tid(page, "home-earn")).toHaveAttribute("data-next", "true", options);
  await tid(page, "home-earn-link").click();
  await expect(page).toHaveURL(/\/bonds$/);
  await pressConfirm(page, "buy", options);
  await expect(tid(page, "receipt-deposited")).toBeVisible(options);
  await tid(page, "back-to-account").click();
  await expect(tid(page, "sheet")).toBeHidden();
}

/** On Home: the dollars in the wallet, which are in the sheet behind the figure. With none, the sheet has no line for them. */
export async function expectDollars(page: Page, text: string, options?: { timeout?: number }): Promise<void> {
  await tid(page, "held-open").click();
  await expect(tid(page, "have-total")).toBeVisible();
  if (/^\D*0[.,]00\D*$/.test(text)) await expect(tid(page, "have-dollars")).toHaveCount(0, options);
  else await expect(tid(page, "have-dollars").getByRole("definition")).toHaveText(text, options);
  await tid(page, "sheet-close").click();
}

/** Goes to one of the three places with the bar of the app, which is there on them. */
export async function goPlace(page: Page, place: "bonds" | "loan" | "account"): Promise<void> {
  await tid(page, `place-${place}`).click();
  await expect(page).toHaveURL(new RegExp(`/${place}$`));
}

/** Presses the way out of the account, which is in the profile and settings. A test account asks once more. */
export async function pressLeave(page: Page): Promise<void> {
  // The way there is in the three places. The other pages have a way back instead.
  if ((await tid(page, "go-settings").count()) === 0) await page.goto("/account");
  await tid(page, "go-settings").click();
  await expect(page).toHaveURL(/\/settings$/);
  await tid(page, "leave").click();
}

/** Opens a page from the Advanced index, which every page for everybody links to at its foot. */
export async function goTo(page: Page, name: string): Promise<void> {
  const link = tid(page, "advanced-index").getByRole("link", { name, exact: true });
  await tid(page, "footer-advanced").click();
  await link.click();
}

/** Opens the form that locks bonds or unlocks them by hand: from its row of the loan while something is owed, and else at its own address. */
export async function pressAdjust(page: Page, id: "go-deposit" | "go-withdraw"): Promise<void> {
  await goPlace(page, "loan");
  await tid(page, "main-buttons").waitFor();
  if ((await tid(page, "go-give-back").count()) === 0) {
    await page.goto(id === "go-deposit" ? "/deposit" : "/withdraw");
    return;
  }
  await tid(page, "go-adjust").click();
  await tid(page, "sheet").getByTestId(id).click();
}

/** From the amount to the summary of a form (`name` as in its test ids). Nothing is sent. */
export async function goOn(page: Page, name: string, options?: { timeout?: number }): Promise<void> {
  await tid(page, `${name}-continue`).click(options);
}

/** Goes on to the summary and confirms it, which is the press that sends. */
export async function pressConfirm(page: Page, name: string, options?: { timeout?: number }): Promise<void> {
  await goOn(page, name, options);
  await tid(page, `${name}-submit`).click();
}

/** The transaction of the receipt in view, which the account shows without an address of its own. */
export async function receiptHash(page: Page): Promise<string> {
  await tid(page, "receipt").waitFor();
  return (await tid(page, "receipt").getAttribute("data-hash"))!;
}

/** What is in copper and can be reached: the solid buttons, and at Home the card of the next thing to do. Those of the sheet when one is open, those of the page otherwise. One that is on its way out is not open. */
export async function solidOnes(page: Page) {
  const sheet = page.locator("dialog[open][data-testid=sheet]");
  return ((await sheet.count()) > 0 ? sheet : page.locator("main")).locator(":is(a, button).bg-primary, [data-next]").filter({ visible: true });
}

/** Whether nothing is wider than the window. */
export const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
