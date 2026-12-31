import { expect, type Page } from "@playwright/test";

/** Next.js keeps visited screens mounted but hidden, so only the visible one counts. */
export const tid = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });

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

/**
 * A thousand free test bonds in the wallet, for a test that is about what comes
 * after the first steps. The first screens give test USDC and sell bonds for
 * it; only the settings give bonds for nothing. From one of the three places,
 * and back to it.
 */
export async function takeBonds(page: Page, options?: { timeout?: number }): Promise<void> {
  const place = /\/(bonds|loan|account)$/.exec(new URL(page.url()).pathname)?.[1] as "bonds" | "loan" | "account" | undefined;
  await tid(page, "go-settings").click();
  const held = tid(page, "settings-bonds");
  const before = (await held.textContent())!;
  await tid(page, "get-bonds").click();
  await expect(held).not.toHaveText(before, options);
  await tid(page, "back").click();
  if (place !== undefined) await goPlace(page, place);
}

/** On Home: the dollars in the wallet, which are in the sheet behind the figure. */
export async function expectDollars(page: Page, text: string, options?: { timeout?: number }): Promise<void> {
  await tid(page, "held-open").click();
  await expect(tid(page, "have-dollars").getByRole("definition")).toHaveText(text, options);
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

/** The buttons in copper that can be reached: those of the sheet when one is open, those of the page otherwise. One that is on its way out is not open. */
export async function solidOnes(page: Page) {
  const sheet = page.locator("dialog[open][data-testid=sheet]");
  return ((await sheet.count()) > 0 ? sheet : page.locator("main")).locator(":is(a, button).bg-primary").filter({ visible: true });
}

/** Whether nothing is wider than the window. */
export const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
