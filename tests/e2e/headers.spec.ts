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

test("a page that frames the app shows nothing of it", async ({ page }) => {
  // A page of the same address: another one could not frame localhost with or without the header. 'none' refuses both.
  await page.route("**/frames-the-app", (route) => route.fulfill({ contentType: "text/html", body: '<iframe src="/account"></iframe>' }));
  await page.goto("/frames-the-app");
  // Chromium puts its own error page where the app would be.
  await expect.poll(() => page.frames()[1]?.url()).toBe("chrome-error://chromewebdata/");
});
