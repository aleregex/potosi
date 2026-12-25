import type { Page } from "@playwright/test";

/** Next.js keeps visited screens mounted but hidden, so only the visible one counts. */
export const tid = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });

/** Opens a page from the Advanced index, which every page links to at its foot. */
export async function goTo(page: Page, name: string): Promise<void> {
  const link = tid(page, "advanced-index").getByRole("link", { name, exact: true });
  await tid(page, "footer-advanced").click();
  await link.click();
}

/** Whether nothing is wider than the window. */
export const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
