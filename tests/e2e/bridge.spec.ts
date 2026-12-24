import { expect, test, type Page } from "@playwright/test";
import { RECORDED_TRANSFER } from "../../lib/potosi";
import { LIVE, succeededOnTestnet } from "./mode";

/** Screens already visited stay mounted but hidden: only the visible one counts. */
function tid(page: Page, id: string) {
  return page.getByTestId(id).filter({ visible: true });
}

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test("dollars from another chain: the balances and the recorded transfer", async ({ page }) => {
  await page.goto("/bridge");
  await expect(tid(page, "bridge-headline")).toContainText("1.00 USDC came from Ethereum");
  await expect(tid(page, "bridge-burn")).toHaveAttribute("href", RECORDED_TRANSFER.burnUrl);
  await expect(tid(page, "bridge-mint")).toHaveAttribute("href", RECORDED_TRANSFER.mintUrl);
  expect(await fits(page)).toBe(true);

  await tid(page, "enter-demo").click();
  await expect(tid(page, "bridge-circle")).toHaveText("0.00");
  await expect(tid(page, "bridge-swap-usdc")).toHaveText("0.00");
  await expect(tid(page, "bridge-lending-usdc")).toHaveText("0.00");
  if (LIVE) {
    await expect(tid(page, "bridge-recipient")).toContainText("read now");
    expect(await succeededOnTestnet(RECORDED_TRANSFER.mintTx)).toBe(true);
  } else {
    await expect(tid(page, "bridge-recipient")).toHaveText("Not read in the simulation");
  }
  expect(await fits(page)).toBe(true);
});
