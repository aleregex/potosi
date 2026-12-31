/** The mutation and coverage records as text for the pages. Used by `readme-pages.ts`. */
import { COVERED_CRATES, percent, type CoverageRecord, type Measure, type PartCoverage } from "./coverage.ts";
import { SUITES, viable, type MutationRecord, type Suite } from "./mutation.ts";
import { grouped, longDate } from "./readme.ts";

const WHAT: Record<Suite, string> = { price: "`price` contract", vault: "`vault` contract", pricing: "`lib/potosi/pricing.ts`", world: "`lib/potosi/mock/world.ts`" };
const minutes = (seconds: number) => (seconds < 90 ? `${seconds} s` : `${Math.round(seconds / 60)} min`);
const table = (head: string[], align: string, rows: string[][]) =>
  `\n\n| ${head.join(" | ")} |\n|${align}|\n${rows.map((row) => `| ${row.join(" | ")} |`).join("\n")}\n\n`;
const cell = (text: string) => text.replaceAll("|", "\\|");

function mutationTable(record: MutationRecord): string {
  const rows = SUITES.map((suite) => {
    const run = record[suite];
    return [
      WHAT[suite],
      `${run.tool.replace(/^.*\//, "")} ${run.version}`,
      ...[run.mutants, run.unviable, run.caught, run.missed, run.timeout].map(grouped),
      `${minutes(run.seconds)}${run.parts ? `, the longest of ${run.parts} parts` : ""}`,
      run.date.slice(0, 10),
    ];
  });
  return table(["Changed", "With", "Mutants", "Do not compile", "Caught", "Missed", "Timed out", "Took", "Run on"], "---|---|---:|---:|---:|---:|---:|---:|---", rows);
}

function survivorTable(record: MutationRecord): string {
  const rows = SUITES.flatMap((suite) =>
    record[suite].survivors.map(({ file, line, mutation, reason, outcome }) => [`\`${file}:${line}\``, `\`\` ${cell(mutation)} \`\`${outcome === "timeout" ? " (timed out)" : ""}`, cell(reason)]),
  );
  return rows.length === 0 ? "\n\nNone.\n\n" : table(["Place", "Change", "Why no test can see it, or why none does"], "---|---|---", rows);
}

function coverageTable({ contracts, app }: CoverageRecord): string {
  const parts: [string, PartCoverage][] = [...COVERED_CRATES.map((crate): [string, PartCoverage] => [`\`${crate}\` contract`, contracts[crate]]), ["`lib/potosi`", app]];
  const share = ({ totals }: PartCoverage, name: Measure) => (totals[name] ? `${percent(totals[name])} (${grouped(totals[name].covered)} of ${grouped(totals[name].total)})` : "not measured");
  return table(
    ["Measured", "Lines", "Functions", "Regions", "Branches", "Run on"],
    "---|---:|---:|---:|---:|---",
    parts.map(([name, part]) => [name, share(part, "lines"), share(part, "functions"), share(part, "regions"), share(part, "branches"), part.date.slice(0, 10)]),
  );
}

export function qualityFigures(mutation: MutationRecord, coverage: CoverageRecord): Record<string, string> {
  const both = [mutation.price, mutation.vault];
  const total = (count: (run: (typeof both)[number]) => number) => grouped(both.reduce((sum, run) => sum + count(run), 0));
  const lines = [coverage.contracts.price, coverage.contracts.vault].map(({ totals }) => totals.lines!);
  return {
    "mutants-caught": total(({ caught }) => caught),
    "mutants-viable": total(viable),
    "mutants-left": total(({ missed, timeout }) => missed + timeout),
    "mutants-pricing-caught": grouped(mutation.pricing.caught),
    "mutants-pricing-viable": grouped(viable(mutation.pricing)),
    "mutants-date": longDate(both.map(({ date }) => date).sort()[0]),
    "mutants-table": mutationTable(mutation),
    "mutants-survivors": survivorTable(mutation),
    "coverage-lines": percent({ total: lines[0].total + lines[1].total, covered: lines[0].covered + lines[1].covered }),
    "coverage-table": coverageTable(coverage),
  };
}
