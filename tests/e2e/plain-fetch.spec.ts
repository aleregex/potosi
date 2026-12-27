/** What a plain request gets, without a browser and without running any script. */
import { expect, test, type APIRequestContext } from "@playwright/test";
import deployment from "../../deployments/testnet.json";
import breakIt from "../../docs/evidence/break-it.json";
import lastLoan from "../../docs/evidence/last-loan.json";
import accounts from "../../docs/evidence/accounts.json";
import { COPY } from "../../lib/i18n/load";
import { LIVE, failedOnTestnet, succeededOnTestnet } from "./mode";

const EXPLORER = "https://stellar.expert/explorer/testnet";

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
  return { text, links: [...body.matchAll(/<a [^>]*href="(https:[^"]+)"/g)].map(([, href]) => href) };
}

for (const locale of ["es", "en"] as const) {
  test(`the first screen says what this is in ${locale}`, async ({ request, isMobile }) => {
    test.skip(isMobile, "there is no window to be narrow");
    const { text } = await fetched(request, "/", locale);
    const t = COPY[locale].enter;
    for (const said of [t.title, ...t.steps, t.test, t.wallet, t.passkey, t.proof]) expect(text).toContain(said);
  });

  test(`the proof page has the loan, the refusal, the contracts and the code in ${locale}`, async ({ request, isMobile }) => {
    test.skip(isMobile, "there is no window to be narrow");
    const { text, links } = await fetched(request, "/proof", locale);
    const t = COPY[locale].proof;
    for (const said of [t.title, t.lead, ...Object.values(t.steps), t.refusedText, ...Object.values(t.contract)]) expect(text).toContain(said);

    const transactions = links.filter((href) => href.startsWith(`${EXPLORER}/tx/`)).map((href) => href.slice(`${EXPLORER}/tx/`.length));
    expect(transactions).toHaveLength(5);
    for (const hash of transactions) {
      expect(hash).toMatch(/^[0-9a-f]{64}$/);
      expect(text).toContain(hash);
    }
    const [steps, refused] = [transactions.slice(0, 4), transactions[4]];
    expect(JSON.stringify(breakIt)).toContain(refused);
    const { vault, ptsi, price, bond } = deployment;
    for (const { contractId } of [vault, ptsi, price, bond]) expect(links).toContain(`${EXPLORER}/contract/${contractId}`);
    expect(links).toContain("https://github.com/aleregex/potosi");
    // Five transactions, the account of the loan, four contracts and the code: nothing else leads away.
    expect(links).toHaveLength(11);

    if (LIVE) {
      expect(text).toContain(t.live.split("{when}")[0]);
      for (const hash of steps) expect(await succeededOnTestnet(hash)).toBe(true);
      expect(await failedOnTestnet(refused)).toBe(true);
    } else {
      expect(text).toContain(t.recorded.simulated.split("{when}")[0]);
      expect(steps).toEqual(lastLoan.steps.map(({ hash }) => hash));
    }
  });

  test(`the accounts page has its numbers and no tester in ${locale}`, async ({ request, isMobile }) => {
    test.skip(isMobile, "there is no window to be narrow");
    const { text, links } = await fetched(request, "/accounts", locale);
    const t = COPY[locale].accounts;
    for (const said of [t.title, t.lead, t.total, t.ours, t.cannotTell, t.notOurs, ...Object.values(t.how), ...Object.values(t.metrics), t.noTesters, ...t.limitsText]) expect(text).toContain(said);
    expect(links).toEqual(["our-accounts.json", "accounts.json"].map((name) => `https://github.com/aleregex/potosi/blob/main/docs/evidence/${name}`));

    if (LIVE) {
      expect(text).toContain(t.live.split("{when}")[0]);
    } else {
      expect(text).toContain(t.recorded.simulated.split("{when}")[0]);
      const { accounts: total, ours, cannotTell, notOurs } = accounts.totals;
      for (const [label, value] of [[t.total, total], [t.ours, ours], [t.cannotTell, cannotTell], [t.notOurs, notOurs]]) expect(text).toContain(`${label} ${value}`);
    }
  });
}
