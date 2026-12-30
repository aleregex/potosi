/**
 * Which of the things README.md describes the published site has. The site is
 * updated apart from this repository, so the page must not present as working
 * what only the repository has. `pnpm readme:figures --site` records it and the
 * README shows the record, with its date.
 */
import { parseClaims } from "./claims.ts";
import { longDate } from "./readme.ts";

export interface SiteState {
  /** The home page or `/login` has the button that opens a test account. */
  oneTap: boolean;
  /** `/proof` and `/accounts` answer. */
  proof: boolean;
  accounts: boolean;
  /** How many attacks Break It offers, in the page's own word, like "six". */
  attacks: string;
}

export interface SiteRecord {
  checkedAt: string;
  url: string;
  state: SiteState;
}

interface Page {
  status: number;
  text: string;
}

/** The published site, as the claim `live-site` of docs/claims.json names it. POTOSI_SITE_URL replaces it. */
export function siteUrl(claimsFile: string): string {
  const claim = parseClaims(claimsFile).claims.find(({ id }) => id === "live-site");
  const url = process.env.POTOSI_SITE_URL ?? (claim?.kind === "command" ? claim.command.find((word) => word.startsWith("https://")) : undefined);
  if (url === undefined) throw new Error("docs/claims.json does not name the live site");
  return url.replace(/\/+$/, "");
}

/** The button that opens a test account, by its two names: with a key of Pollar's, and without. */
const TEST_ACCOUNT = /Start with a test account|Enter without signing in/;

/** What the five pages say. `get` fetches one path in English. */
export async function siteState(get: (path: string) => Promise<Page>): Promise<SiteState> {
  const [home, login, proof, accounts, breakIt] = [await get("/"), await get("/login"), await get("/proof"), await get("/accounts"), await get("/break-it")];
  return {
    oneTap: [home, login].some(({ status, text }) => status === 200 && TEST_ACCOUNT.test(text)),
    proof: proof.status === 200,
    accounts: accounts.status === 200,
    attacks: (breakIt.status === 200 && /\bTry (\w+) attacks\b/.exec(breakIt.text)?.[1]) || "no",
  };
}

/** How many attacks the code of this repository offers, from the same sentence of its screen. */
export function attacksInSource(screen: string): string {
  const found = /lead="Try (\w+) attacks\b/.exec(screen)?.[1];
  if (!found) throw new Error("the Break It screen no longer says how many attacks it has");
  return found;
}

/** What of the README the site does not have, in words. Empty when it has everything. */
export function missingOnSite(state: SiteState, attacks: string): string[] {
  return [
    ...(state.oneTap ? [] : ["the button for a test account"]),
    ...(state.proof ? [] : ["`/proof`"]),
    ...(state.accounts ? [] : ["`/accounts`"]),
    ...(state.attacks === attacks ? [] : [`${attacks} attacks in Break It (it had ${state.attacks})`]),
  ];
}

export function siteFigures({ checkedAt, state }: SiteRecord, attacks: string): Record<string, string> {
  const day = longDate(checkedAt);
  const missing = missingOnSite(state, attacks);
  return {
    "site-state":
      missing.length === 0
        ? `When last checked, on ${day}, it had the button for a test account, \`/proof\`, \`/accounts\` and ${attacks} attacks in Break It, as this repository has.`
        : `**The site is behind this repository.** When last checked, on ${day}, it did not have: ${missing.join(", ")}.`,
    "site-proof": state.proof ? `it answered on ${day}` : `it is not there yet: the address answered 404 on ${day}`,
    "break-it-attacks": attacks,
    "site-attacks": state.attacks === attacks ? `the published site had the same ${attacks} on ${day}` : `the published site had ${state.attacks} on ${day}`,
  };
}
