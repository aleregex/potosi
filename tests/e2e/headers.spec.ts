import { expect, test } from "@playwright/test";

// Asked for without a browser, so once is enough and not at both widths.
test.skip(({ isMobile }) => isMobile, "there is no window to be narrow");

/** Finding 8 of the outside review by dexalien (issue 1). */
for (const path of ["/", "/account", "/es/proof", "/llms.txt"]) {
  test(`${path} cannot be put in a frame of another site`, async ({ request }) => {
    const response = await request.get(path);
    expect(response.status()).toBe(200);
    expect(response.headers()).toMatchObject({
      "content-security-policy": "frame-ancestors 'none'",
      "x-frame-options": "DENY",
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
    });
  });
}

test("a page that frames the app shows nothing of it", async ({ page, baseURL }) => {
  await page.route("https://attacker.test/", (route) => route.fulfill({ contentType: "text/html", body: `<iframe src="${baseURL}/account"></iframe>` }));
  const refused = page.waitForEvent("console", (message) => /frame/i.test(message.text()) && message.type() === "error");
  await page.goto("https://attacker.test/");
  expect((await refused).text()).toContain("frame-ancestors 'none'");
  await expect(page.frameLocator("iframe").locator("[data-testid]")).toHaveCount(0);
});
