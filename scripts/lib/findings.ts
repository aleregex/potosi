/** The open findings of docs/security.md, for README.md: its table is the only place where they are kept. Used by `readme-pages.ts`. */

export interface Finding {
  id: string;
  severity: string;
  finding: string;
  open: boolean;
}

const ROW = /^\| \[(S-\d+)\]\(#s-\d+\) \| ([^|]+) \| ([^|]+) \| ([^|]+) \|$/gm;

export function findings(security: string): Finding[] {
  return [...security.matchAll(ROW)].map(([, id, severity, finding, status]) => {
    if (!/^(open|fixed)\b/.test(status)) throw new Error(`${id} is neither open nor fixed: "${status}"`);
    return { id, severity, finding, open: status.startsWith("open") };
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
  const open = all.filter((one) => one.open).sort((a, b) => level(a) - level(b) || levels(a).length - levels(b).length);
  const counts = LEVELS.map((word, at) => ({ word, count: open.filter((one) => level(one) === at).length }))
    .filter(({ count }) => count > 0)
    .map(({ word, count }) => `${count} ${word}`);
  const rows = open.map(({ id, severity, finding }) => `| [${id}](docs/security.md#${id.toLowerCase()}) | ${severity} | ${finding} |`);
  return {
    "findings-open": String(open.length),
    "findings-levels": counts.join(", ").replace(/, ([^,]*)$/, " and $1"),
    "findings-table": `\n\n| | Severity | What can happen |\n|---|---|---|\n${rows.join("\n")}\n\n`,
  };
}
