/**
 * Takes the pictures of README.md from the simulated app, in docs/img/: single
 * screens at phone and desktop widths, and one animation of the whole walk.
 * Nothing is drawn or edited: each picture is what the browser showed, with
 * fewer colours so that the file is small.
 *
 * Usage: pnpm readme:shots [--url <address of a running simulated app>]
 *
 *   (nothing)  build the app in simulated mode, serve it, take the pictures, stop it
 *   --url      use an app that is already running; it must be the simulated one
 *
 * Needs Playwright's Chromium (pnpm exec playwright install chromium) and
 * ffmpeg. No network and no key. Exit status: 0 when every picture was taken
 * and is small enough, 2 on an error.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium, type Browser, type Locator, type Page } from "@playwright/test";
import { requireMode } from "./lib/built-mode.ts";
import { reasonOf } from "./lib/reason.ts";
import { ANIMATION, IMAGES, MAX_ANIMATION_BYTES, MAX_PICTURE_BYTES, PICTURES } from "./lib/readme-images.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PORT = 3130;
const ENV = { ...process.env, NEXT_PUBLIC_POTOSI_MODE: "mock" };
const DESKTOP = { width: 1280, height: 800 };
/** The animation is less tall: most steps fill no more than this. */
const WALK = { width: 1280, height: 740 };
const PHONE = { width: 390, height: 844 };
const SECONDS_PER_FRAME = 2.4;
/** Around the panel of February, in the page's own pixels: less above and below, where other text is close. */
const MARGIN = { x: 14, y: 2 };

const raw = mkdtempSync(join(tmpdir(), "potosi-shots-"));

function run(program: string, args: string[]): void {
  const { error, status, stderr } = spawnSync(program, args, { cwd: ROOT, env: ENV, encoding: "utf8", maxBuffer: 1 << 28 });
  if (error) throw new Error(`${program}: ${error.message}`);
  if (status !== 0) throw new Error(`${program} failed: ${stderr.slice(-1500)}`);
}

async function serve(): Promise<{ url: string; stop: () => void }> {
  console.log("building the simulated app");
  run("pnpm", ["build"]);
  const child: ChildProcess = spawn(process.execPath, [join(ROOT, "node_modules/next/dist/bin/next"), "start", "-p", String(PORT)], { cwd: ROOT, env: ENV, stdio: "ignore" });
  const url = `http://localhost:${PORT}`;
  const stop = () => void child.kill();
  for (let attempt = 0; attempt < 60; attempt++) {
    if (child.exitCode !== null) throw new Error(`the app did not start: is port ${PORT} in use?`);
    if (await fetch(url).then(({ ok }) => ok, () => false)) return { url, stop };
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  stop();
  throw new Error("the app did not answer in 30 seconds");
}

const tid = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true }).first();

/** Waits for `sign`, then until nothing moves, and saves what the browser shows, or only `sign` with a margin around it. */
async function shoot(page: Page, name: string, sign: Locator, margin?: typeof MARGIN): Promise<void> {
  await sign.waitFor();
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
  const path = join(raw, `${name}.png`);
  if (margin === undefined) return void (await page.screenshot({ path, animations: "disabled" }));
  // The coordinates of a full-page picture start at the top of the page.
  await page.evaluate(() => window.scrollTo(0, 0));
  const { x, y, width, height } = (await sign.boundingBox())!;
  await page.screenshot({ path, animations: "disabled", fullPage: true, clip: { x: x - margin.x, y: y - margin.y, width: width + 2 * margin.x, height: height + 2 * margin.y } });
}

/** The simulated clock goes on for some days, so that the bonds have a history of their own. From Earn, and back to it. */
async function letDaysPass(page: Page): Promise<void> {
  // Until its address is there, going back would lead to the place before it.
  await page.waitForURL("**/bonds");
  await page.goto(new URL("/price", page.url()).href);
  for (const day of ["monday", "friday", "monday"]) {
    await tid(page, `clock-${day}`).click();
    await page.waitForTimeout(300);
  }
  await page.goBack();
  await tid(page, "growth-bars").waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
}

/** The whole walk, from the way in to the refused request, with a picture of each step. */
async function walk(page: Page, url: string, prefix: string): Promise<void> {
  const step = (name: string, sign: string) => shoot(page, `${prefix}-${name}`, tid(page, sign));
  await page.goto(url);
  await step("01-enter", "enter-start");
  await tid(page, "enter-start").click();
  await tid(page, "enter-test").click();
  // Entering leads to Home. The first bonds are photographed on Earn.
  await tid(page, "place-bonds").click();
  await page.waitForURL("**/bonds");
  await step("02-bonds", "buy-bonds");
  // The first steps as the screens offer them: test USDC at Home, and then all of it for bonds, which the same press locks.
  await tid(page, "place-account").click();
  await tid(page, "get-usdc").click();
  await tid(page, "home-earn-link").click();
  await page.waitForURL("**/bonds");
  await tid(page, "buy-continue").click();
  await tid(page, "buy-submit").click();
  await tid(page, "back-to-account").click();
  await tid(page, "go-sell").waitFor();
  // Every action opens over its place.
  await tid(page, "place-loan").click();
  await step("03-loan", "go-get");
  await tid(page, "go-get").click();
  await tid(page, "get-continue").click();
  await step("04-amount", "get-submit");
  await tid(page, "get-submit").click();
  await step("05-receipt", "receipt-amount");
  await tid(page, "back-to-account").click();
  await tid(page, "place-bonds").click();
  await letDaysPass(page);
  await step("06-bonds", "growth-bars");
  await tid(page, "place-account").click();
  await step("07-account", "operations-day");
  await tid(page, "place-loan").click();
  await tid(page, "go-give-back").click();
  await tid(page, "give-back-continue").click();
  await step("08-give-back", "give-back-submit");
  await tid(page, "give-back-submit").click();
  await tid(page, "receipt-withdraw").click();
  await tid(page, "withdraw-continue").click();
  await tid(page, "withdraw-submit").click();
  await tid(page, "go-free").click();
  await step("09-free", "ask-too-much");
  await tid(page, "ask-too-much").click();
  await step("10-refused", "refused-received");
}

async function open(browser: Browser, viewport: typeof DESKTOP, scale: number): Promise<Page> {
  const context = await browser.newContext({ viewport, deviceScaleFactor: scale, locale: "en-US", reducedMotion: "reduce" });
  return context.newPage();
}

async function photograph(url: string): Promise<void> {
  const browser = await chromium.launch();
  try {
    await walk(await open(browser, WALK, 1), url, "walk");
    await walk(await open(browser, PHONE, 2), url, "phone");
    const desk = await open(browser, DESKTOP, 1.5);
    await desk.goto(`${url}/proof`);
    await shoot(desk, "desktop-proof", desk.getByRole("heading", { level: 1 }).filter({ visible: true }));
    await desk.goto(`${url}/break-it`);
    await desk.getByTestId("attack-february").click();
    await shoot(desk, "desktop-february", desk.getByTestId("february"), MARGIN);
  } finally {
    await browser.close();
  }
}

/** Few colours, no dithering: the screens are flat, so the text stays as sharp as it was. One with a large drawing takes fewer until it is light enough. */
function reduce(from: string, to: string): void {
  for (const colors of [64, 56, 48]) {
    quantize(from, to, colors);
    if (statSync(join(ROOT, IMAGES, to)).size <= MAX_PICTURE_BYTES) return;
  }
}

function quantize(from: string, to: string, colors: number): void {
  run("ffmpeg", ["-v", "error", "-y", "-i", join(raw, `${from}.png`), "-vf", `split[a][b];[a]palettegen=max_colors=${colors}:reserve_transparent=0[p];[b][p]paletteuse=dither=none`, "-frames:v", "1", "-update", "1", "-compression_level", "100", "-pred", "mixed", join(ROOT, IMAGES, to)]);
}

function animate(): void {
  run("ffmpeg", ["-v", "error", "-y", "-framerate", String(1 / SECONDS_PER_FRAME), "-pattern_type", "glob", "-i", join(raw, "walk-*.png"), "-vf", "split[a][b];[a]palettegen=max_colors=96:reserve_transparent=0[p];[b][p]paletteuse=dither=none", "-loop", "0", join(ROOT, IMAGES, ANIMATION)]);
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { url: { type: "string" } } });
  run("ffmpeg", ["-version"]);
  const app = values.url ? { url: values.url.replace(/\/+$/, ""), stop: () => {} } : await serve();
  try {
    await requireMode(app.url, "mock");
    await photograph(app.url);
  } finally {
    app.stop();
  }
  mkdirSync(join(ROOT, IMAGES), { recursive: true });
  for (const [to, from] of Object.entries(PICTURES)) reduce(from, to);
  animate();
  const heavy: string[] = [];
  for (const [name, limit] of [...Object.keys(PICTURES).map((one): [string, number] => [one, MAX_PICTURE_BYTES]), [ANIMATION, MAX_ANIMATION_BYTES] as [string, number]]) {
    const { size } = statSync(join(ROOT, IMAGES, name));
    console.log(`${`${IMAGES}/${name}`.padEnd(36)} ${Math.ceil(size / 1024)} KB`);
    if (size > limit) heavy.push(name);
  }
  if (heavy.length > 0) throw new Error(`too heavy: ${heavy.join(", ")}`);
}

try {
  await main();
} catch (error) {
  console.error(`readme shots: ${reasonOf(error)}`);
  process.exitCode = 2;
} finally {
  rmSync(raw, { recursive: true, force: true });
}
