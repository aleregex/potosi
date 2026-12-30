/** The open findings of docs/security.md, for README.md: its table is the only place where they are kept. Used by `readme-pages.ts`. */

export interface Finding {
  id: string;
  severity: string;
  finding: string;
  state: State;
}

/** "next" is closed in the source and still open on testnet; "never" was closed before any contract had it. */
export type State = "open" | "next" | "never" | "fixed";

/** What a status in that table starts with, its asterisks aside. The first that matches counts. */
const STATUS: [RegExp, State][] = [
  [/^(open on testnet, )?closed in the source\b/, "next"],
  [/^open\b/, "open"],
  [/^closed before it was deployed\b/, "never"],
  [/^fixed\b/, "fixed"],
];

/** What goes before the links to the findings in each state. The open ones come first and need no words. */
const SHOWN: Record<Exclude<State, "fixed">, string> = {
  open: "",
  next: "closed in the source and open on testnet, ",
  never: "closed before it was deployed, ",
};

const ROW = /^\| \[(S-\d+)\]\(#s-\d+\) \| ([^|]+) \| ([^|]+) \| ([^|]+) \|$/gm;

export function findings(security: string): Finding[] {
  return [...security.matchAll(ROW)].map(([, id, severity, finding, status]) => {
    const state = STATUS.find(([start]) => start.test(status.replaceAll("*", "")))?.[1];
    if (state === undefined) throw new Error(`${id} is neither open nor fixed: "${status}"`);
    return { id, severity, finding, state };
  });
}

/** From the worst. */
const LEVELS = ["high", "medium", "low", "informational"];

/** The levels a severity names, as places in LEVELS. "Medium to high" names two; what follows a semicolon is a condition. */
function levels({ id, severity }: Finding): number[] {
  const named = severity.split(";")[0].toLowerCase().match(/[a-z]+/g) ?? [];
  const found = LEVELS.flatMap((word, at) => (named.some((one) => one === word) ? [at] : []));
  if (found.length === 0) throw new Error(`${id} has no severity: "${severity}"`);
  return found;
}

/** The worse of the two, when a severity names two. */
const level = (one: Finding) => levels(one)[0];

export function findingFigures(security: string): Record<string, string> {
  const all = findings(security);
  if (all.length === 0) throw new Error("docs/security.md has no table of findings");
  // The sort is stable, so equals stay in the order of the page.
  const listed = all.filter((one) => one.state !== "fixed").sort((a, b) => level(a) - level(b) || levels(a).length - levels(b).length);
  /** Open on testnet, which is what a visitor uses. */
  const open = listed.filter((one) => one.state !== "never");
  const counts = LEVELS.map((word, at) => ({ word, count: open.filter((one) => level(one) === at).length }))
    .filter(({ count }) => count > 0)
    .map(({ word, count }) => `${count} ${word}`);
  const links = (state: keyof typeof SHOWN) => {
    const found = listed.filter((one) => one.state === state).map(({ id }) => `[${id}](docs/security.md#${id.toLowerCase()})`);
    return found.length === 0 ? [] : [`${SHOWN[state]}${found.join(", ")}`];
  };
  return {
    "findings-open": String(open.length),
    "findings-next": String(open.filter((one) => one.state === "next").length),
    "findings-levels": counts.join(", ").replace(/, ([^,]*)$/, " and $1"),
    "findings-links": [...links("open"), ...links("next"), ...links("never")].join("; "),
  };
}
