/** What a plain request gets, without a browser and without running any script. */
import { expect, test, type APIRequestContext } from "@playwright/test";
import deployment from "../../deployments/testnet.json";
import breakIt from "../../docs/evidence/break-it.json";
import lastLoan from "../../docs/evidence/last-loan.json";
import judgeLoan from "../../docs/evidence/judge-loan.json";
import mainnetDeployment from "../../deployments/mainnet.json";
import mainnetRun from "../../docs/evidence/mainnet-one-wallet.json";
import market from "../../docs/evidence/market-figure.json";
import accounts from "../../docs/evidence/accounts.json";
import testers from "../../docs/evidence/testers.json";
import { fill } from "../../lib/i18n";
import { COPY } from "../../lib/i18n/load";
import { LIVE_PARAMS, formatShare } from "../../lib/potosi";
import { LIVE, failedOnTestnet, succeededOnTestnet } from "./mode";

const EXPLORER = "https://stellar.expert/explorer/testnet";
const MAINNET_EXPLORER = "https://stellar.expert/explorer/public";
const HORIZON = "https://horizon-testnet.stellar.org/transactions/";
const REPOSITORY = "https://github.com/aleregex/potosi";

/** The page's own text and its links to elsewhere. What is in a script is not text. */
async function fetched(request: APIRequestContext, path: string, language: string) {
  const response = await request.get(path, { headers: { "accept-language": language } });
  expect(response.status()).toBe(200);
  const body = (await response.text()).replace(/<(script|style|template)\b[\s\S]*?<\/\1>/g, " ");
  // Next.js keeps what arrives late in a hidden element that a script moves into place. Nothing here may need one.
  expect(body).not.toMatch(/<div hidden(="")? id="S:/);
  const text = body
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");
  const hrefs = [...body.matchAll(/<a [^>]*href="([^"]+)"/g)].map(([, href]) => href);
  return { headers: response.headers(), body, text, links: hrefs.filter((href) => href.startsWith("https:")), inside: hrefs.filter((href) => href.startsWith("/")) };
}

for (const locale of ["es", "en"] as const) {
  test(`the first screen says what this is in ${locale}`, async ({ request, isMobile }) => {
    test.skip(isMobile, "there is no window to be narrow");
    const { text, inside, links } = await fetched(request, "/", locale);
    const t = COPY[locale].enter;
    expect(inside).toContain("/login");
    // The whole of each answer, with the figures of the contracts in place.
    const share = (bps: number) => formatShare(bps, locale);
    const { sellFeeBps, redeemFeeBps, redeemFromMinLtvBps, closeLtvBps } = LIVE_PARAMS;
    const figures = { sell: share(sellFeeBps), line: share(closeLtvBps), delay: COPY[locale].common.wholeDays.one };
    const full = Object.entries(t.questions).flatMap(([id, answer]) => [answer.text, ...("also" in answer ? answer.also : [])].map((words) => fill(words, { ...figures, swap: share(id === "risk" ? redeemFromMinLtvBps : redeemFeeBps) })));
    for (const said of [t.title, t.lead, ...Object.values(t.questions).map(({ title }) => title), ...full, t.begin, t.proof]) expect(text).toContain(said.replace(/\s/g, " "));
    // What was done with real money, each step with its transaction, and what it does not show.
    const run = COPY[locale].run;
    for (const said of [run.title, run.limits, run.steps.cashIn.name, run.steps.buy.name, run.steps.lock.name, run.steps.mint.name, run.steps.cashOut.name, run.steps.buyBack.name, run.steps.repay.name, run.steps.unlock.name]) expect(text).toContain(said);
    const walked = links.filter((href) => href.startsWith(`${MAINNET_EXPLORER}/tx/`)).map((href) => href.slice(`${MAINNET_EXPLORER}/tx/`.length));
    expect(walked).toHaveLength(8);
    expect(mainnetRun.steps.map(({ tx }) => tx)).toEqual(expect.arrayContaining(walked));
    expect(links).toContain(`${REPOSITORY}/blob/main/docs/mainnet-run.md`);
    // Here mainnet is off, and nothing offers it.
    expect(text).not.toContain(run.enter);
    // What the bonds earn, from the price that the server read.
    expect(text).toMatch(locale === "es" ? /Tus bonos rinden \d+,\d\d% al año\./ : /Your bonds earn \d+\.\d\d% a year\./);
  });

  test(`the page where one enters has every way in in ${locale}`, async ({ request, isMobile }) => {
    test.skip(isMobile, "there is no window to be narrow");
    const { text } = await fetched(request, "/login", locale);
    const { login, enter: t } = COPY[locale];
    for (const said of [login.title, t.start, t.own, t.wallet, t.passkey]) expect(text).toContain(said);
  });

  test(`the proof page has the loan, the refusal, the contracts and the code in ${locale}`, async ({ request, isMobile }) => {
    test.skip(isMobile, "there is no window to be narrow");
    const { headers, text, links } = await fetched(request, "/proof", locale);
    // Made when it is asked for: a copy kept by a host would state an old reading to whoever came first.
    expect(headers["cache-control"]).toContain("no-store");
    const t = COPY[locale].proof;
    for (const said of [t.title, t.lead, ...Object.values(t.steps), t.refusedText, t.overLimitText, ...Object.values(t.contract)]) expect(text).toContain(said);

    const transactions = links.filter((href) => href.startsWith(`${EXPLORER}/tx/`)).map((href) => href.slice(`${EXPLORER}/tx/`.length));
    expect(transactions).toHaveLength(6);
    for (const hash of transactions) {
      expect(hash).toMatch(/^[0-9a-f]{64}$/);
      expect(text).toContain(hash);
    }
    // Each of them once more, as data.
    expect(links.filter((href) => href.startsWith(HORIZON))).toEqual(transactions.map((hash) => `${HORIZON}${hash}`));
    const [steps, refused, overLimit] = [transactions.slice(0, 4), transactions[4], transactions[5]];
    expect(JSON.stringify(breakIt)).toContain(refused);
    expect(overLimit).toBe(judgeLoan.transactions.find(({ name }) => name === "refused")!.hash);
    const { vault, ptsi, price, bond } = deployment;
    for (const { contractId } of [vault, ptsi, price, bond]) expect(links).toContain(`${EXPLORER}/contract/${contractId}`);
    expect(links).toContain("https://github.com/aleregex/potosi");
    // The run on mainnet: nine steps and the transfer that failed, each twice, its wallet, its contracts and the whole run.
    const real = links.filter((href) => href.startsWith(`${MAINNET_EXPLORER}/tx/`)).map((href) => href.slice(`${MAINNET_EXPLORER}/tx/`.length));
    expect(real).toHaveLength(10);
    expect(links.filter((href) => href.startsWith("https://horizon.stellar.org/transactions/"))).toEqual(real.map((hash) => `https://horizon.stellar.org/transactions/${hash}`));
    for (const contract of [mainnetDeployment.vault, mainnetDeployment.ptsi, mainnetDeployment.price, mainnetDeployment.bond]) expect(links).toContain(`${MAINNET_EXPLORER}/contract/${contract.contractId}`);
    expect(links).toContain(`${MAINNET_EXPLORER}/account/${mainnetRun.account}`);
    for (const said of [COPY[locale].run.title, COPY[locale].run.limits, COPY[locale].run.open]) expect(text).toContain(said);
    // On testnet six transactions, each twice, the account of the loan, four contracts and the code: nothing else leads away.
    expect(links).toHaveLength(18 + 26);

    if (LIVE) {
      expect(text).toContain(t.live.split("{when}")[0]);
      for (const hash of steps) expect(await succeededOnTestnet(hash)).toBe(true);
      for (const hash of [refused, overLimit]) expect(await failedOnTestnet(hash)).toBe(true);
    } else {
      expect(text).toContain(t.recorded.simulated.split("{when}")[0]);
      expect(steps).toEqual(lastLoan.steps.map(({ hash }) => hash));
    }
  });

  test(`the accounts page has its numbers and whoever is named in ${locale}`, async ({ request, isMobile }) => {
    test.skip(isMobile, "there is no window to be narrow");
    const { headers, text, links } = await fetched(request, "/accounts", locale);
    expect(headers["cache-control"]).toContain("no-store");
    const t = COPY[locale].accounts;
    for (const said of [t.title, t.lead, t.total, t.ours, t.cannotTell, t.notOurs, ...Object.values(t.how), ...Object.values(t.metrics), ...t.limitsText]) expect(text).toContain(said);
    // Whoever docs/evidence/testers.json names is there with their account, and when nobody is the page says so.
    for (const said of testers.length === 0 ? [t.noTesters] : testers.flatMap(({ name, account }) => [name, account])) expect(text).toContain(said);
    if (testers.length > 0) expect(text).not.toContain(t.noTesters);
    // The two records, and for each tester the issue where they agreed and their account on the explorer.
    // Where somebody agreed is a link only when it is an address: an agreement told to the author is plain text.
    const ofTesters = testers.flatMap(({ agreedIn, account }) => [...(agreedIn.startsWith("https://") ? [agreedIn] : []), `https://stellar.expert/explorer/testnet/${account.startsWith("C") ? "contract" : "account"}/${account}`]);
    expect([...links].sort()).toEqual([...["our-accounts.json", "accounts.json"].map((name) => `https://github.com/aleregex/potosi/blob/main/docs/evidence/${name}`), ...ofTesters].sort());

    if (LIVE) {
      expect(text).toContain(t.live.split("{when}")[0]);
    } else {
      expect(text).toContain(t.recorded.simulated.split("{when}")[0]);
      const { accounts: total, ours, cannotTell, notOurs } = accounts.totals;
      for (const [label, value] of [[t.total, total], [t.ours, ours], [t.cannotTell, cannotTell], [t.notOurs, notOurs]]) expect(text).toContain(`${label} ${value}`);
    }
  });
}

const PAGES = ["/", "/proof", "/accounts", "/bonds", "/loan", "/account", "/about", "/builders", "/break-it", "/how-it-works", "/price", "/evidence", "/usage", "/demo"];

test("every page has a link to itself in the other language, which needs no cookie", async ({ playwright, baseURL, isMobile }) => {
  test.skip(isMobile, "there is no window to be narrow");
  for (const path of PAGES) {
    for (const [locale, other] of [["en", "es"], ["es", "en"]] as const) {
      // A new context each time: nothing kept from an earlier answer.
      const request = await playwright.request.newContext({ baseURL });
      const { body, inside } = await fetched(request, path, locale);
      expect(body).toContain(`<html lang="${locale}"`);
      const link = path === "/" ? `/${other}` : `/${other}${path}`;
      expect(inside, path).toContain(link);
      await request.dispose();

      const without = await playwright.request.newContext({ baseURL });
      const answer = await without.get(link, { headers: { "accept-language": locale }, maxRedirects: 0 });
      expect(answer.status(), link).toBe(200);
      expect(await answer.text()).toContain(`<html lang="${other}"`);
      await without.dispose();
    }
  }
});

test("the pages in English only say so in Spanish", async ({ request, isMobile }) => {
  test.skip(isMobile, "there is no window to be narrow");
  for (const path of ["/break-it", "/how-it-works", "/price", "/evidence", "/usage", "/demo"]) {
    const { body, text } = await fetched(request, path, "es");
    expect(text).toContain(COPY.es.advanced.languageHere);
    expect(body).toMatch(/<div lang="en"[^>]*>(?=[\s\S]*<main)/);
    expect((await fetched(request, path, "en")).text).not.toContain(COPY.en.advanced.languageHere);
  }
});

test("Break It has the last recorded run, with its date and a link to each transaction", async ({ request, isMobile }) => {
  test.skip(isMobile, "there is no window to be narrow");
  const { text, links } = await fetched(request, "/break-it", "en");
  expect(text).toContain(`Recorded on ${breakIt.recordedAt.slice(0, 10)}`);
  expect(text).toContain("It is not live.");
  expect(text.indexOf("Recorded on")).toBeLessThan(text.indexOf("Attacks tried"));
  const sent = breakIt.attacks.flatMap(({ steps }) => steps).filter((step) => step.kind !== "simulation") as Array<{ hash: string }>;
  expect(sent.length).toBeGreaterThan(0);
  for (const { hash } of sent) {
    expect(links).toContain(`${EXPLORER}/tx/${hash}`);
    expect(links).toContain(`${HORIZON}${hash}`);
  }
  expect(links).toContain(`${REPOSITORY}/actions/workflows/attack-run.yml`);
  for (const file of ["docs/february.md", "docs/evidence/february-2026.json"]) expect(links).toContain(`${REPOSITORY}/blob/main/${file}`);
});

test("How it works says where the size of the market comes from", async ({ request, isMobile }) => {
  test.skip(isMobile, "there is no window to be narrow");
  const { text, links } = await fetched(request, "/how-it-works", "en");
  for (const amount of [market.dollars.total, market.dollars.lending]) expect(text).toContain(`$${amount.toLocaleString("en-US")}`);
  expect(text).toContain(new Date(market.readAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }));
  expect(links).toContain(`${REPOSITORY}/blob/main/docs/market.md`);
});

test("the pages that need a browser say what they are and where the facts are", async ({ request, isMobile }) => {
  test.skip(isMobile, "there is no window to be narrow");
  const price = await fetched(request, "/price", "en");
  expect(price.text).toMatch(/Official value: \$1\.\d{7}, reported at .* UTC/);
  expect(price.inside).toContain("/proof");
  const demo = await fetched(request, "/demo", "en");
  expect(demo.text).toContain("guided tour that runs in your browser");
  expect(demo.inside).toContain("/proof");
  const usage = await fetched(request, "/usage", "en");
  expect(usage.text).toContain("The figures are read by your browser.");
  expect(usage.inside).toContain("/accounts");
  const evidence = await fetched(request, "/evidence", "en");
  expect(evidence.text).toContain("it is empty until you do something");
  expect(evidence.text).not.toContain("Every line below");
  for (const path of ["/proof", "/accounts"]) expect(evidence.inside).toContain(path);
  for (const place of ["/bonds", "/loan", "/account"]) {
    const { text, inside } = await fetched(request, place, "en");
    expect(text, place).toContain(COPY.en.account.about);
    for (const path of ["/proof", "/accounts"]) expect(inside, place).toContain(path);
  }
});

test("the Advanced pages say that their account is not the first screen's", async ({ request, isMobile }) => {
  test.skip(isMobile, "there is no window to be narrow");
  for (const path of ["/vault", "/pay", "/sell", "/redeem", "/lend", "/agent"]) {
    const { text } = await fetched(request, path, "en");
    expect(text, path).toContain("10,000 TBOND test bonds");
    expect(text, path).toContain("It is not the account that the first screen makes: that one starts with no bonds.");
  }
});

test("robots.txt and llms.txt answer, and what the index lists answers too", async ({ request, isMobile }) => {
  test.skip(isMobile, "there is no window to be narrow");
  const robots = await request.get("/robots.txt");
  expect(robots.status()).toBe(200);
  expect(await robots.text()).toContain("Allow: /");
  const index = await request.get("/llms.txt");
  expect(index.headers()["content-type"]).toContain("text/plain");
  const paths = [...(await index.text()).matchAll(/\]\((\/[^)]*)\)/g)].map(([, path]) => path);
  expect(paths).toEqual(expect.arrayContaining(["/", "/proof", "/accounts", "/break-it", "/how-it-works", "/price"]));
  for (const path of paths) expect((await request.get(path)).status(), path).toBe(200);
});
